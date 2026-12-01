#!/usr/bin/env node
/**
 * 构建后处理：把构建产物里的品牌字样换成 SGCode。
 *
 * 处理的是官方代码目录（product.json 的 upstreamRoot）里的构建产物，源码一个字节不动。
 * 规则在 product.json 的 postbuild 段。
 *
 * 安全约束：
 * - JS 只改字符串内容、模板字符串的静态片段、注释。范围由语法解析器给出，并逐个校验
 *   「切出来的原文 == 解析器记录的原文」，对不上就放弃整个文件。
 * - 模块路径（import / export ... from / require 的第一个参数）和导出名不碰。
 * - 改完重新解析，并复核：语法无错；字符串范围的数量和种类不变；范围之外的代码逐字节相同；
 *   每个改动过的范围去掉品牌词后必须和原文相同，且品牌词一一对应。任何一项不通过就不写这个文件。
 * - HTML 只改文本节点和属性值，<script>、<style>、注释原样保留，标记结构前后相同。
 * - JSON 只改字符串值，不改键。原位替换，不重排文件。
 * - 纯文本文件只做品牌词替换，并做反向校验。
 * - 写入前确认目标目录在官方仓库里被 git 忽略，也就是不是被跟踪的源码。
 *
 * 用法（在本仓库目录执行）：
 *   node postbuild.mjs --audit            只统计，不写任何文件
 *   node postbuild.mjs --dry-run          模拟替换并跑完整校验，不写文件
 *   node postbuild.mjs                    替换并写入
 *   可选：--report <文件>   --root <目录>（相对官方代码目录，可重复）   --examples <条数>
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { assertUpstreamRoot, product, upstreamRoot } from "./patch-kit.mjs";

// 解析器来自官方仓库已安装的依赖，本仓库不单独安装任何东西。
assertUpstreamRoot();
const { parseSync } = createRequire(path.join(upstreamRoot, "package.json"))("oxc-parser");

const USAGE = `用法：
  node postbuild.mjs [--audit | --dry-run] [--report <文件>] [--root <目录>] [--examples <条数>]

  --audit     只统计，不写任何文件
  --dry-run   模拟替换并跑完整校验，不写文件
  （都不带）   替换并写入构建产物
`;

// ---------------------------------------------------------------------------
// 规则
// ---------------------------------------------------------------------------

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const occurrences = (text, re) => (text.match(re) ?? []).length;

/** 独立单词：前后不能紧挨字母、数字、下划线、美元符。所以 ZCodeEnv、zcode、ZCODE 都不会命中。 */
const tokenRegExp = (token) =>
  new RegExp(`(?<![A-Za-z0-9_$])${escapeRegExp(token)}(?![A-Za-z0-9_$])`, "g");

export function compileRules(brand) {
  const tokens = brand.replace.flatMap(({ from, to }) => [from, to]);
  return {
    replace: brand.replace.map(({ from, to }) => ({ from, to, re: tokenRegExp(from), inverse: tokenRegExp(to) })),
    // 任意一种品牌拼写，用于「去掉品牌词后比较」
    anyBrand: new RegExp(`(?<![A-Za-z0-9_$])(?:${tokens.map(escapeRegExp).join("|")})(?![A-Za-z0-9_$])`, "g"),
    removeExact: new Set(brand.removeExact ?? []),
    keepExact: new Set(brand.keepExact ?? []),
    keepPatterns: (brand.keepPatterns ?? []).map((pattern) => new RegExp(pattern)),
  };
}

function replaceBrand(rules, text) {
  let out = text;
  let count = 0;
  for (const rule of rules.replace) {
    out = out.replace(rule.re, () => {
      count += 1;
      return rule.to;
    });
  }
  return { text: out, count };
}

const hasBrand = (rules, text) => rules.replace.some((rule) => occurrences(text, rule.re) > 0);

/** remove：整条清空；keep：整条不动；replace：只换品牌词。 */
function classify(rules, cooked) {
  if (cooked === null || cooked === undefined) return "replace";
  if (rules.removeExact.has(cooked)) return "remove";
  if (rules.keepExact.has(cooked)) return "keep";
  if (rules.keepPatterns.some((re) => re.test(cooked))) return "keep";
  return "replace";
}

/**
 * new 相对 old 是否「只换了品牌词」：两边去掉品牌词后逐字相同，
 * 且 old 里每个旧品牌词恰好对应 new 里多出来的一个新品牌词。上游原本就有的 SGCode 不受影响。
 */
export function equivalentApartFromBrand(rules, oldText, newText) {
  if (oldText.replace(rules.anyBrand, "") !== newText.replace(rules.anyBrand, "")) return false;
  return rules.replace.every(
    (rule) =>
      occurrences(oldText, rule.re) === occurrences(newText, rule.inverse) - occurrences(oldText, rule.inverse) &&
      occurrences(newText, rule.re) === 0,
  );
}

// ---------------------------------------------------------------------------
// JS
// ---------------------------------------------------------------------------

const SPECIFIER_PARENTS = new Set([
  "ImportDeclaration",
  "ExportNamedDeclaration",
  "ExportAllDeclaration",
  "ImportExpression",
]);

function childRole(node, key) {
  if (SPECIFIER_PARENTS.has(node.type) && key === "source") return "module-specifier";
  if (
    node.type === "CallExpression" &&
    key === "arguments" &&
    node.callee?.type === "Identifier" &&
    (node.callee.name === "require" || node.callee.name === "import")
  ) {
    return "call-first-arg";
  }
  if (
    (node.type === "ImportSpecifier" && key === "imported") ||
    (node.type === "ExportSpecifier" && key === "exported") ||
    (node.type === "ExportAllDeclaration" && key === "exported")
  ) {
    return "export-name";
  }
  return "value";
}

function parseJavascript(filename, source) {
  let sourceType = "module";
  let parsed = parseSync(filename, source, { sourceType });
  if (parsed.errors.length > 0) {
    const asScript = parseSync(filename, source, { sourceType: "script" });
    if (asScript.errors.length < parsed.errors.length) {
      sourceType = "script";
      parsed = asScript;
    }
  }
  return { sourceType, parsed };
}

/** 收集字符串、模板片段、注释的精确范围。任何一处对不上就抛错，调用方放弃这个文件。 */
export function collectRanges(source, parsed) {
  const ranges = [];
  for (const comment of parsed.comments) {
    const line = comment.type === "Line";
    ranges.push({
      start: comment.start,
      end: comment.end,
      innerStart: comment.start + 2,
      innerEnd: comment.end - (line ? 0 : 2),
      kind: line ? "line-comment" : "block-comment",
      role: "comment",
      cooked: null,
      quote: "",
    });
  }
  const stack = [{ node: parsed.program, role: "value", index: -1 }];
  while (stack.length > 0) {
    const item = stack.pop();
    const node = item.node;
    if (node === null || typeof node !== "object") continue;
    if (Array.isArray(node)) {
      for (let index = node.length - 1; index >= 0; index -= 1) {
        const role = item.role === "call-first-arg" ? (index === 0 ? "module-specifier" : "value") : item.role;
        stack.push({ node: node[index], role, index });
      }
      continue;
    }
    if (typeof node.type !== "string") continue;
    if (node.type === "Literal" && typeof node.value === "string") {
      const raw = source.slice(node.start, node.end);
      if (raw !== node.raw) throw new Error("字符串范围与解析器记录不一致");
      const quote = raw[0];
      if ((quote !== '"' && quote !== "'" && quote !== "`") || raw[raw.length - 1] !== quote) {
        throw new Error("字符串范围的起止引号不匹配");
      }
      ranges.push({
        start: node.start,
        end: node.end,
        innerStart: node.start + 1,
        innerEnd: node.end - 1,
        kind: "string",
        role: item.role,
        cooked: node.value,
        quote,
      });
    } else if (node.type === "TemplateElement") {
      const raw = source.slice(node.start, node.end);
      if (raw !== node.value.raw) throw new Error("模板片段范围与解析器记录不一致");
      ranges.push({
        start: node.start,
        end: node.end,
        innerStart: node.start,
        innerEnd: node.end,
        kind: "template",
        role: item.role,
        cooked: node.value.cooked,
        quote: "`",
      });
    }
    for (const key of Object.keys(node)) {
      if (key === "start" || key === "end" || key === "type") continue;
      stack.push({ node: node[key], role: childRole(node, key), index: -1 });
    }
  }
  ranges.sort((left, right) => left.start - right.start);
  for (let index = 1; index < ranges.length; index += 1) {
    if (ranges[index].start < ranges[index - 1].end) throw new Error("字符串范围相互重叠");
  }
  return ranges;
}

/** 字符串、模板、注释之外的全部代码。 */
function codeSkeleton(source, ranges) {
  let out = "";
  let position = 0;
  for (const range of ranges) {
    out += source.slice(position, range.start);
    position = range.end;
  }
  return out + source.slice(position);
}

/** 品牌词出现在代码位置（标识符、正则等）的次数，附样例。这部分不碰。 */
function residualInCode(source, ranges, rules) {
  const mask = new Uint8Array(source.length);
  for (const range of ranges) mask.fill(1, range.start, range.end);
  let count = 0;
  const samples = [];
  for (const rule of rules.replace) {
    for (const match of source.matchAll(rule.re)) {
      if (mask[match.index] === 1) continue;
      count += 1;
      if (samples.length < 3) {
        samples.push(source.slice(Math.max(0, match.index - 30), match.index + 50).replace(/\s+/g, " "));
      }
    }
  }
  return { count, samples };
}

/** 返回 null 表示通过，否则返回原因。rangesAfter 供调用方复用，避免再解析一次。 */
function verifyJavascript(filename, before, after, rangesBefore, sourceType, rules) {
  const { parsed } = parseJavascript(filename, after);
  if (parsed.errors.length > 0) return { failure: `替换后语法错误 ${parsed.errors.length} 处` };
  const rangesAfter = collectRanges(after, parsed);
  if (rangesAfter.length !== rangesBefore.length) return { failure: "字符串范围数量变了" };
  if (codeSkeleton(before, rangesBefore) !== codeSkeleton(after, rangesAfter)) {
    return { failure: "字符串之外的代码变了" };
  }
  for (let index = 0; index < rangesBefore.length; index += 1) {
    const oldRange = rangesBefore[index];
    const newRange = rangesAfter[index];
    if (oldRange.kind !== newRange.kind) return { failure: `第 ${index} 个范围种类变了` };
    if (oldRange.kind === "string") {
      if (after[newRange.innerStart - 1] !== oldRange.quote || after[newRange.innerEnd] !== oldRange.quote) {
        return { failure: `第 ${index} 个字符串的引号变了` };
      }
    }
    const oldInner = before.slice(oldRange.innerStart, oldRange.innerEnd);
    const newInner = after.slice(newRange.innerStart, newRange.innerEnd);
    if (oldInner === newInner) continue;
    const isRemoval = newInner === "" && oldRange.cooked !== null && rules.removeExact.has(oldRange.cooked);
    if (isRemoval) continue;
    if (!equivalentApartFromBrand(rules, oldInner, newInner)) {
      return { failure: `第 ${index} 个范围的改动超出了品牌词` };
    }
  }
  return { failure: null, rangesAfter };
}

const ROLE_LABEL = { "module-specifier": "模块路径", "export-name": "导出名" };
const bump = (counts, key, n = 1) => {
  counts[key] = (counts[key] ?? 0) + n;
};
const record = (map, key, n = 1) => map.set(key, (map.get(key) ?? 0) + n);

export function processJavascript(filename, source, rules) {
  const { sourceType, parsed } = parseJavascript(filename, source);
  if (parsed.errors.length > 0) return { status: "parse-error", residual: countOf(rules, source) };
  const ranges = collectRanges(source, parsed);
  const counts = {};
  const samples = new Map();
  const removedSamples = new Map();
  const kept = new Map();
  const pathLike = new Map();
  let out = "";
  let position = 0;
  let removed = 0;
  for (const range of ranges) {
    const raw = source.slice(range.innerStart, range.innerEnd);
    out += source.slice(position, range.innerStart);
    position = range.innerEnd;
    const removable = range.cooked !== null && rules.removeExact.has(range.cooked);
    if (!hasBrand(rules, raw) && !removable) {
      out += raw;
      continue;
    }
    if (range.role !== "value" && range.role !== "comment") {
      bump(counts, `${range.kind}:kept`);
      record(kept, `${range.cooked ?? raw}   〔${ROLE_LABEL[range.role]}〕`);
      out += raw;
      continue;
    }
    const action = classify(rules, range.cooked ?? raw);
    if (action === "keep") {
      bump(counts, `${range.kind}:kept`);
      record(kept, range.cooked ?? raw);
      out += raw;
      continue;
    }
    if (action === "remove") {
      bump(counts, `${range.kind}:removed`);
      record(removedSamples, range.cooked);
      removed += 1;
      continue;
    }
    const result = replaceBrand(rules, raw);
    bump(counts, `${range.kind}:replaced`, result.count);
    if (range.kind !== "comment") {
      const key = range.cooked ?? raw;
      const entry = samples.get(key) ?? { next: result.text, n: 0 };
      entry.n += 1;
      samples.set(key, entry);
      if (/[\\/]/.test(key) || /\.[A-Za-z0-9]{1,6}$/.test(key)) record(pathLike, key);
    }
    out += result.text;
  }
  out += source.slice(position);
  if (out === source) {
    return { status: "clean", counts, kept, residual: residualInCode(source, ranges, rules) };
  }
  const verdict = verifyJavascript(filename, source, out, ranges, sourceType, rules);
  if (verdict.failure) return { status: "verify-failed", failure: verdict.failure };
  return {
    status: "changed",
    text: out,
    counts,
    samples,
    removedSamples,
    kept,
    pathLike,
    removed,
    residual: residualInCode(out, verdict.rangesAfter, rules),
  };
}

function countOf(rules, text) {
  let total = 0;
  for (const rule of rules.replace) total += occurrences(text, rule.re);
  return total;
}

// ---------------------------------------------------------------------------
// HTML
// ---------------------------------------------------------------------------

/** 逐段拆出文本节点和标签；transform 决定文本节点、属性值各自变成什么。 */
function transformHtml(source, transform) {
  const out = [];
  let textHits = 0;
  let attrHits = 0;
  const length = source.length;
  let index = 0;
  while (index < length) {
    const tagStart = source.indexOf("<", index);
    const textEnd = tagStart < 0 ? length : tagStart;
    const text = transform(source.slice(index, textEnd));
    textHits += text.count;
    out.push(text.text);
    if (tagStart < 0) break;
    if (source.startsWith("<!--", tagStart)) {
      const close = source.indexOf("-->", tagStart + 4);
      const stop = close < 0 ? length : close + 3;
      out.push(source.slice(tagStart, stop));
      index = stop;
      continue;
    }
    let cursor = tagStart + 1;
    let quote = null;
    for (; cursor < length; cursor += 1) {
      const char = source[cursor];
      if (quote !== null) {
        if (char === quote) quote = null;
      } else if (char === '"' || char === "'") {
        quote = char;
      } else if (char === ">") {
        break;
      }
    }
    if (cursor >= length) {
      out.push(source.slice(tagStart));
      break;
    }
    const tag = source.slice(tagStart, cursor + 1);
    const nameMatch = /^<\s*(\/?)\s*([A-Za-z][^\s/>]*)/.exec(tag);
    const isClose = nameMatch ? nameMatch[1] === "/" : false;
    const name = nameMatch ? nameMatch[2].toLowerCase() : "";
    out.push(
      tag.replace(/"[^"]*"|'[^']*'/g, (value) => {
        const result = transform(value);
        attrHits += result.count;
        return result.text;
      }),
    );
    index = cursor + 1;
    if (!isClose && (name === "script" || name === "style") && !/\/\s*>$/.test(tag)) {
      const close = new RegExp(`<\\/\\s*${name}\\s*>`, "i").exec(source.slice(index));
      const stop = close ? index + close.index : length;
      out.push(source.slice(index, stop));
      index = stop;
    }
  }
  return { text: out.join(""), textHits, attrHits };
}

export function processHtml(source, rules) {
  const result = transformHtml(source, (text) => replaceBrand(rules, text));
  if (result.text === source) return { status: "clean", counts: {} };
  const skeleton = (value) => transformHtml(value, () => ({ text: "", count: 0 })).text;
  if (skeleton(source) !== skeleton(result.text)) return { status: "verify-failed", failure: "HTML 标记结构变了" };
  const counts = {};
  if (result.textHits > 0) bump(counts, "text-node:replaced", result.textHits);
  if (result.attrHits > 0) bump(counts, "attribute:replaced", result.attrHits);
  return { status: "changed", text: result.text, counts };
}

// ---------------------------------------------------------------------------
// JSON
// ---------------------------------------------------------------------------

/**
 * 列出 JSON 文本里每个字符串的精确范围，并区分它是键还是值。
 * 调用前必须已经 JSON.parse 成功，所以文本里每个双引号都是字符串的边界。
 */
export function collectJsonRanges(text) {
  const ranges = [];
  const length = text.length;
  let index = 0;
  while (index < length) {
    if (text[index] !== '"') {
      index += 1;
      continue;
    }
    const start = index;
    let cursor = index + 1;
    while (cursor < length && text[cursor] !== '"') cursor += text[cursor] === "\\" ? 2 : 1;
    const end = cursor + 1;
    let next = end;
    while (next < length && /\s/.test(text[next])) next += 1;
    ranges.push({ start, end, innerStart: start + 1, innerEnd: end - 1, kind: text[next] === ":" ? "key" : "value" });
    index = end;
  }
  return ranges;
}

/** 和 JS 一样：定位后原位替换，不重排文件。键不碰，只改值。 */
export function processJson(source, rules) {
  try {
    JSON.parse(source);
  } catch {
    return { status: "parse-error", residual: countOf(rules, source) };
  }
  const ranges = collectJsonRanges(source);
  const counts = {};
  const samples = new Map();
  const removedSamples = new Map();
  const kept = new Map();
  const pathLike = new Map();
  let out = "";
  let position = 0;
  let removed = 0;
  for (const range of ranges) {
    const raw = source.slice(range.innerStart, range.innerEnd);
    out += source.slice(position, range.innerStart);
    position = range.innerEnd;
    if (range.kind === "key") {
      if (hasBrand(rules, raw)) {
        bump(counts, "key:kept");
        record(kept, `${raw}   〔JSON 键名〕`);
      }
      out += raw;
      continue;
    }
    const cooked = JSON.parse(`"${raw}"`);
    const removable = rules.removeExact.has(cooked);
    if (!hasBrand(rules, cooked) && !removable) {
      out += raw;
      continue;
    }
    const action = classify(rules, cooked);
    if (action === "keep") {
      bump(counts, "value:kept");
      record(kept, cooked);
      out += raw;
      continue;
    }
    if (action === "remove") {
      bump(counts, "value:removed");
      record(removedSamples, cooked);
      removed += 1;
      continue;
    }
    // 品牌词如果被写成 \u005A 这种转义形式，原文里匹配不到，这种情况不处理并如实报告
    const result = replaceBrand(rules, raw);
    if (result.count !== countOf(rules, cooked)) {
      bump(counts, "value:escaped-skipped");
      out += raw;
      continue;
    }
    bump(counts, "value:replaced", result.count);
    const entry = samples.get(cooked) ?? { next: result.text, n: 0 };
    entry.n += 1;
    samples.set(cooked, entry);
    if (/[\\/]/.test(cooked) || /\.[A-Za-z0-9]{1,6}$/.test(cooked)) record(pathLike, cooked);
    out += result.text;
  }
  out += source.slice(position);
  if (out === source) return { status: "clean", counts, kept };

  try {
    JSON.parse(out);
  } catch {
    return { status: "verify-failed", failure: "替换后不是合法 JSON" };
  }
  const rangesAfter = collectJsonRanges(out);
  if (rangesAfter.length !== ranges.length) return { status: "verify-failed", failure: "JSON 字符串范围数量变了" };
  if (codeSkeleton(source, ranges) !== codeSkeleton(out, rangesAfter)) {
    return { status: "verify-failed", failure: "JSON 字符串之外的内容变了" };
  }
  for (let index = 0; index < ranges.length; index += 1) {
    const oldRange = ranges[index];
    const newRange = rangesAfter[index];
    if (oldRange.kind !== newRange.kind) return { status: "verify-failed", failure: "JSON 范围种类变了" };
    const oldInner = source.slice(oldRange.innerStart, oldRange.innerEnd);
    const newInner = out.slice(newRange.innerStart, newRange.innerEnd);
    if (oldInner === newInner) continue;
    const isRemoval = newInner === "" && rules.removeExact.has(JSON.parse(`"${oldInner}"`));
    if (isRemoval) continue;
    if (!equivalentApartFromBrand(rules, oldInner, newInner)) {
      return { status: "verify-failed", failure: `JSON 第 ${index} 个值的改动超出了品牌词` };
    }
  }
  return { status: "changed", text: out, counts, samples, removedSamples, kept, pathLike, removed };
}

// ---------------------------------------------------------------------------
// 纯文本
// ---------------------------------------------------------------------------

export function processText(source, rules) {
  const result = replaceBrand(rules, source);
  if (result.count === 0) return { status: "clean", counts: {} };
  if (!equivalentApartFromBrand(rules, source, result.text)) {
    return { status: "verify-failed", failure: "纯文本反向校验不通过" };
  }
  return { status: "changed", text: result.text, counts: { "text:replaced": result.count } };
}

// ---------------------------------------------------------------------------
// 命令行
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const args = { audit: false, dryRun: false, roots: [], report: null, examples: 12 };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--audit") args.audit = true;
    else if (arg === "--dry-run") args.dryRun = true;
    else if (arg === "--report") args.report = argv[++index];
    else if (arg === "--root") args.roots.push(argv[++index]);
    else if (arg === "--examples") args.examples = Number(argv[++index]);
    else if (arg === "--help" || arg === "-h") {
      console.log(USAGE);
      process.exit(0);
    } else throw new Error(`未知参数：${arg}。用 --help 查看用法`);
  }
  return args;
}

const sorted = (map) => [...map.entries()].sort((left, right) => right[1] - left[1]);
const cell = (text, max) => String(text).replace(/\|/g, "\\|").replace(/\r?\n/g, "⏎").slice(0, max);

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const settings = product.postbuild;
  const rules = compileRules(settings.brand);
  const writing = !args.audit && !args.dryRun;

  const roots = (args.roots.length > 0 ? args.roots : settings.roots).map((root) => path.resolve(upstreamRoot, root));
  const allowed = settings.allowedRoots.map((root) => path.resolve(upstreamRoot, root));
  for (const root of roots) {
    const inside = allowed.some((dir) => root === dir || root.startsWith(dir + path.sep));
    if (!inside) {
      throw new Error(`拒绝处理：${root} 不在允许的构建产物目录内（${settings.allowedRoots.join("、")}）`);
    }
    if (writing) {
      try {
        execFileSync("git", ["check-ignore", "-q", "--", path.relative(upstreamRoot, root)], { cwd: upstreamRoot });
      } catch {
        throw new Error(`拒绝写入：${root} 没有被 git 忽略，可能是被跟踪的源码`);
      }
    }
  }

  const kinds = {
    javascript: new Set(settings.javascript),
    html: new Set(settings.html),
    json: new Set(settings.json),
    text: new Set(settings.text),
  };
  const processors = {
    javascript: (file, source) => processJavascript(file, source, rules),
    html: (file, source) => processHtml(source, rules),
    json: (file, source) => processJson(source, rules),
    text: (file, source) => processText(source, rules),
  };
  const excluded = settings.excludePathPatterns.map((pattern) => new RegExp(pattern, "i"));
  const files = [];
  const walk = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) files.push(full);
    }
  };
  for (const root of roots) {
    if (!fs.existsSync(root)) throw new Error(`目录不存在：${root}`);
    walk(root);
  }

  const totals = {
    files: { scanned: 0, excluded: 0, clean: 0, changed: 0, unprocessed: 0, parseError: 0, blocked: 0 },
    counts: {},
    removed: 0,
    residualCode: 0,
    unprocessedHits: new Map(),
    samples: new Map(),
    removedSamples: new Map(),
    kept: new Map(),
    pathLike: new Map(),
    failures: [],
    parseErrors: [],
    residualSamples: [],
    topFiles: [],
    changedByKind: new Map(),
  };

  for (const file of files) {
    const relative = path.relative(upstreamRoot, file).split(path.sep).join("/");
    if (excluded.some((re) => re.test(relative))) {
      totals.files.excluded += 1;
      continue;
    }
    totals.files.scanned += 1;
    const extension = path.extname(file).toLowerCase();
    const kind = Object.keys(kinds).find((name) => kinds[name].has(extension));
    let buffer;
    try {
      buffer = fs.readFileSync(file);
    } catch (error) {
      totals.files.blocked += 1;
      totals.failures.push(`${relative}：读取失败 ${error.message}`);
      continue;
    }
    if (kind === undefined) {
      totals.files.unprocessed += 1;
      const hits = countOf(rules, buffer.toString("latin1"));
      if (hits > 0) record(totals.unprocessedHits, extension || "(无扩展名)", hits);
      continue;
    }
    let result;
    try {
      result = processors[kind](relative, buffer.toString("utf8"));
    } catch (error) {
      result = { status: "verify-failed", failure: error.message };
    }

    if (result.status === "parse-error") {
      totals.files.parseError += 1;
      totals.parseErrors.push(`${relative}（含品牌词 ${result.residual} 处）`);
      if ((result.residual ?? 0) > 0) totals.failures.push(`${relative}：解析失败，未处理（含品牌词 ${result.residual} 处）`);
      continue;
    }
    if (result.status === "verify-failed") {
      totals.files.blocked += 1;
      totals.failures.push(`${relative}：${result.failure}`);
      continue;
    }
    for (const [key, n] of Object.entries(result.counts ?? {})) bump(totals.counts, key, n);
    for (const [key, n] of result.kept ?? []) record(totals.kept, key, n);
    if (result.residual) {
      totals.residualCode += result.residual.count;
      for (const sample of result.residual.samples) {
        if (totals.residualSamples.length < 6) totals.residualSamples.push(`${relative}：…${sample}…`);
      }
    }
    if (result.status === "clean") {
      totals.files.clean += 1;
      continue;
    }
    totals.files.changed += 1;
    record(totals.changedByKind, kind);
    totals.topFiles.push([Object.values(result.counts).reduce((sum, n) => sum + n, 0), relative]);
    for (const [key, entry] of result.samples ?? []) {
      const current = totals.samples.get(key) ?? { next: entry.next, n: 0 };
      current.n += entry.n;
      totals.samples.set(key, current);
    }
    for (const [key, n] of result.removedSamples ?? []) record(totals.removedSamples, key, n);
    for (const [key, n] of result.pathLike ?? []) record(totals.pathLike, key, n);
    totals.removed += result.removed ?? 0;
    if (writing) fs.writeFileSync(file, result.text);
  }

  printReport(totals, { ...args, writing });
}

function printReport(totals, context) {
  const replaced = Object.entries(totals.counts)
    .filter(([key]) => key.endsWith(":replaced"))
    .reduce((sum, [, n]) => sum + n, 0);
  const kept = Object.entries(totals.counts)
    .filter(([key]) => key.endsWith(":kept"))
    .reduce((sum, [, n]) => sum + n, 0);
  const lines = [];
  const say = (line = "") => {
    lines.push(line);
    console.log(line);
  };
  const mode = context.writing ? "替换并写入" : context.audit ? "只统计" : "模拟，不写入";

  say(`模式：${mode}`);
  say(
    `文件：扫描 ${totals.files.scanned}｜已改 ${totals.files.changed}｜无品牌词 ${totals.files.clean}｜未处理类型 ${totals.files.unprocessed}｜跳过 ${totals.files.excluded}｜解析失败 ${totals.files.parseError}｜校验不通过 ${totals.files.blocked}`,
  );
  say(`替换品牌词 ${replaced} 处｜清空整条文案 ${totals.removed} 处｜保留不动 ${kept} 处｜代码位置的品牌词（不碰）${totals.residualCode} 处`);
  if (totals.changedByKind.size > 0) {
    say(`改动的文件按类型：${sorted(totals.changedByKind).map(([kind, n]) => `${kind} ${n}`).join("｜")}`);
  }

  say();
  say("按位置统计");
  for (const [key, n] of sorted(new Map(Object.entries(totals.counts)))) say(`  ${String(n).padStart(7)}  ${key}`);
  if (totals.unprocessedHits.size > 0) {
    say();
    say("未处理类型的文件里出现的品牌词（这些类型脚本不解析）");
    for (const [extension, n] of sorted(totals.unprocessedHits)) say(`  ${String(n).padStart(7)}  ${extension}`);
  }

  const show = (title, entries, format) => {
    if (entries.length === 0) return;
    const limit = context.examples;
    say();
    say(`${title}（共 ${entries.length} 种${entries.length > limit ? `，列出前 ${limit}` : ""}）`);
    for (const entry of entries.slice(0, limit)) say(`  ${format(entry)}`);
  };
  show("替换样例", sorted(totals.samples), ([old, entry]) => `${String(entry.n).padStart(5)}×  ${old.slice(0, 84)}  →  ${entry.next.slice(0, 84)}`);
  show("清空的文案", sorted(totals.removedSamples), ([text, n]) => `${String(n).padStart(5)}×  ${text}`);
  show("保留不动的字符串", sorted(totals.kept), ([text, n]) => `${String(n).padStart(5)}×  ${text.slice(0, 150)}`);
  show("替换的字符串里带路径或扩展名的（需人工过目）", sorted(totals.pathLike), ([text, n]) => `${String(n).padStart(5)}×  ${text.slice(0, 150)}`);
  show("改动最多的文件", totals.topFiles.sort((left, right) => right[0] - left[0]), ([n, file]) => `${String(n).padStart(7)}  ${file}`);

  if (totals.residualSamples.length > 0) {
    say();
    say("品牌词出现在代码位置的样例（不碰）");
    for (const sample of totals.residualSamples) say(`  ${sample.slice(0, 220)}`);
  }
  if (totals.failures.length > 0) {
    say();
    say(`有问题的文件（${totals.failures.length} 个，均未写入）`);
    for (const failure of totals.failures.slice(0, 40)) say(`  ${failure}`);
    if (totals.failures.length > 40) say(`  …另有 ${totals.failures.length - 40} 个`);
  }

  if (context.report) {
    const report = [
      `# postbuild 报告`,
      "",
      `- 模式：${mode}`,
      `- 时间：${new Date().toISOString()}`,
      "",
      "## 替换的字符串里带路径或扩展名的",
      "",
      "| 次数 | 原文 |",
      "| --- | --- |",
      ...sorted(totals.pathLike).map(([text, n]) => `| ${n} | \`${cell(text, 300)}\` |`),
      "",
      "## 短的替换字符串（36 字以内，可能被程序当标识用）",
      "",
      "| 次数 | 原文 | 替换后 |",
      "| --- | --- | --- |",
      ...sorted(totals.samples)
        .filter(([old]) => old.length <= 36)
        .map(([old, entry]) => `| ${entry.n} | \`${cell(old, 200)}\` | \`${cell(entry.next, 200)}\` |`),
      "",
      "## 全部替换样例",
      "",
      "| 次数 | 原文 | 替换后 |",
      "| --- | --- | --- |",
      ...sorted(totals.samples).map(([old, entry]) => `| ${entry.n} | \`${cell(old, 240)}\` | \`${cell(entry.next, 240)}\` |`),
      "",
      "## 清空的文案",
      "",
      "| 次数 | 原文 |",
      "| --- | --- |",
      ...sorted(totals.removedSamples).map(([text, n]) => `| ${n} | \`${cell(text, 240)}\` |`),
      "",
      "## 保留不动的字符串",
      "",
      "| 次数 | 字符串 |",
      "| --- | --- |",
      ...sorted(totals.kept).map(([text, n]) => `| ${n} | \`${cell(text, 300)}\` |`),
      "",
      "## 解析失败的文件",
      "",
      ...totals.parseErrors.map((item) => `- ${item}`),
      "",
      "## 有问题的文件",
      "",
      ...totals.failures.map((failure) => `- ${failure}`),
      "",
    ];
    const target = path.resolve(context.report);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, lines.concat(report).join("\n"));
    say();
    say(`完整报告：${target}`);
  }

  // 有品牌词却没能处理的文件才算失败；解析失败但本来就没有品牌词的文件不算。
  if (!context.audit && totals.failures.length > 0) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main().catch((error) => {
    console.error(`[postbuild] ${error.message}`);
    console.error(error.stack);
    process.exit(2);
  });
}
