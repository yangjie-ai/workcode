// Read-only brand inventory scan. Reports where vendor/brand terms appear and whether the
// occurrence sits inside a string literal / JSX text (display candidate) or in plain text files.
// Usage: node brand-inventory.mjs <repoRoot> <outFile>
import fs from "node:fs";
import path from "node:path";

const [repoRoot, outFile = "brand-inventory.md"] = process.argv.slice(2);

const explicitDirs = [
  "packages/desktop/build",
  "packages/desktop/scripts",
  "config",
  ".agents/skills",
  "apps/zcode-cli/packages/i18n",
];
const explicitFiles = [
  "README.md",
  "README.en.md",
  "package.json",
  "CONTEXT.md",
  "LICENSE",
  "NOTICE.md",
  "UI_PLUGIN.md",
];
const packageDirs = fs
  .readdirSync(path.join(repoRoot, "packages"), { withFileTypes: true })
  .filter((e) => e.isDirectory())
  .map((e) => `packages/${e.name}`);
const cliPackageDirs = fs
  .readdirSync(path.join(repoRoot, "apps/zcode-cli/packages"), { withFileTypes: true })
  .filter((e) => e.isDirectory())
  .map((e) => `apps/zcode-cli/packages/${e.name}`);

const roots = [
  ...packageDirs.flatMap((d) => [`${d}/src`, `${d}/package.json`]),
  ...cliPackageDirs.flatMap((d) => [`${d}/src`, `${d}/skills`, `${d}/package.json`]),
  ...explicitDirs,
  ...explicitFiles,
];

const skipDir = /^(node_modules|dist|out|coverage|bundled.*|mock-cdn|\.e2e.*|generated)$/;
const skipFile =
  /(^|[\\/])(test|tests|__tests__|\.e2e[^\\/]*|fixtures?|__fixtures__)([\\/]|$)|\.test\.|\.spec\.|\.d\.ts$|fixture|wdio\.conf|snapshots?/;
const codeExt = /\.(ts|tsx|mjs|cjs|js|jsx)$/;
const textExt = /\.(md|json|html|txt|yml|yaml|css|nsh|plist|svg)$/;

const files = [];
function walk(target) {
  const full = path.join(repoRoot, target);
  let stat;
  try {
    stat = fs.statSync(full);
  } catch {
    return;
  }
  if (stat.isDirectory()) {
    for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (skipDir.test(entry.name)) continue;
        walk(`${target}/${entry.name}`);
      } else {
        addFile(`${target}/${entry.name}`);
      }
    }
  } else {
    addFile(target);
  }
}
function addFile(target) {
  if (skipFile.test(target)) return;
  if (!codeExt.test(target) && !textExt.test(target)) return;
  files.push(target);
}
for (const root of roots) walk(root);

const terms = {
  ZCode: /\bZCode\b(?![A-Za-z0-9_$])/g,
  "zcode(小写)": /(?<![A-Za-z0-9_$@/.-])zcode(?![A-Za-z0-9_$-])/g,
  "zhipu/Zhipu": /\b[Zz]hipu[A-Za-z]*|\bZHIPU[A-Z_]*\b/g,
  "智谱": /智谱/g,
  "Z.ai": /\bZ\.ai\b/g,
  "zai(小写)": /(?<![A-Za-z0-9_$@/.-])zai(?![A-Za-z0-9_$-])/g,
  "GLM/glm": /\bGLM-[A-Za-z0-9.\-]+|\bGLM\b/g,
  BigModel: /\bBigModel\b|\bbigmodel\b|\bBIGMODEL\b/g,
  ChatGLM: /\bChatGLM\b|\bchatglm\b/gi,
  CodeGeeX: /\bCodeGeeX\b|\bcodegeex\b/gi,
};

// string literal / template literal (single line) / JSX text containers
const containers = [
  /"[^"\n]*"/g,
  /'[^'\n]*'/g,
  /`[^`\n]*`/g,
  />[^<>{}\n]*</g,
];
const commentRe = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)/g;

function areaOf(rel) {
  const seg = rel.split("/");
  if (seg.length === 1) return "root";
  if (seg[0] === "apps") return seg[2] === "i18n" ? "cli/i18n" : `cli/${seg[2]}/${seg[3] ?? ""}`;
  if (seg[0] === ".agents") return ".agents/skills";
  if (seg[0] === "config") return "config";
  if (seg[1] === "desktop" && (seg[2] === "build" || seg[2] === "scripts")) return `desktop/${seg[2]}`;
  if (rel.includes("/i18n/locales/")) return `ui/locales/${path.basename(rel, ".ts")}`;
  if (seg[2] === "package.json") return `${seg[1]}/package.json`;
  if (seg[2] === "skills") return `${seg[1]}/skills`;
  return `${seg[1]}/${seg[3] ?? ""}`;
}

const stats = {};
const samples = {};
const fileHits = {};
for (const rel of files) {
  let text;
  try {
    text = fs.readFileSync(path.join(repoRoot, rel), "utf8");
  } catch {
    continue;
  }
  const isCode = codeExt.test(rel);
  const isLocale = rel.includes("/i18n/locales/") || rel.includes("/i18n/messages");
  // Split comment ranges so comment hits can be reported separately from real strings.
  const commentRanges = [];
  if (isCode) {
    for (const m of text.matchAll(commentRe)) commentRanges.push([m.index, m.index + m[0].length]);
  }
  const inComment = (idx) => commentRanges.some(([s, e]) => idx >= s && idx < e);
  const targets = [];
  if (isCode) {
    for (const re of containers) {
      for (const m of text.matchAll(re)) targets.push({ s: m[0], idx: m.index, raw: m[0] });
    }
  } else {
    for (const line of text.split("\n")) targets.push({ s: line, idx: 0, raw: line });
  }
  for (const [name, re] of Object.entries(terms)) {
    for (const t of targets) {
      re.lastIndex = 0;
      const found = [...t.s.matchAll(re)];
      if (!found.length) continue;
      const kind = !isCode ? "text" : inComment(t.idx) ? "comment" : isLocale ? "locale" : "string";
      const area = areaOf(rel);
      stats[name] ??= {};
      stats[name][area] ??= { text: 0, locale: 0, string: 0, comment: 0, files: new Set() };
      const bucket = stats[name][area];
      bucket[kind] += found.length;
      bucket.files.add(rel);
      if (kind !== "comment") {
        samples[name] ??= new Map();
        const key = t.raw.trim().slice(0, 160);
        if (!samples[name].has(key)) samples[name].set(key, { n: 0, area, kind, rel, text: key });
        samples[name].get(key).n += found.length;
      }
      fileHits[name] ??= {};
      fileHits[name][rel] = (fileHits[name][rel] ?? 0) + found.length;
    }
  }
}

const lines = [];
lines.push(`# 品牌字样原始扫描结果`, "", `- 仓库：${repoRoot}`, `- 扫描文件数：${files.length}`, "");
for (const name of Object.keys(terms)) {
  const areas = stats[name] ??= {};
  const total = Object.values(areas).reduce(
    (a, b) => ({ text: a.text + b.text, locale: a.locale + b.locale, string: a.string + b.string, comment: a.comment + b.comment, files: a.files + b.files.size }),
    { text: 0, locale: 0, string: 0, comment: 0, files: 0 },
  );
  lines.push(`## ${name}`, "");
  lines.push(`总计：文本文件 ${total.text}｜语言包 ${total.locale}｜代码字符串 ${total.string}｜注释 ${total.comment}｜涉及文件 ${total.files}`, "");
  lines.push("| 区域 | 文本文件 | 语言包 | 代码字符串 | 注释 | 文件数 |", "| --- | --- | --- | --- | --- | --- |");
  Object.entries(areas)
    .sort((a, b) => b[1].locale + b[1].string + b[1].text - (a[1].locale + a[1].string + a[1].text))
    .slice(0, 18)
    .forEach(([area, s]) =>
      lines.push(`| ${area} | ${s.text} | ${s.locale} | ${s.string} | ${s.comment} | ${s.files.size} |`),
    );
  lines.push("");
  const list = [...(samples[name] ?? new Map()).values()]
    .filter((s) => s.kind !== "comment")
    .sort((a, b) => b.n - a.n);
  lines.push(`不同字符串条数：${list.length}`, "");
  lines.push("```");
  for (const s of list.slice(0, 220)) lines.push(`${String(s.n).padStart(4)}  [${s.kind}] ${s.area}  ${s.rel}\n      ${s.text ?? s.key}`);
  if (list.length > 220) lines.push(`... 另有 ${list.length - 220} 条`);
  lines.push("```", "");
}
fs.writeFileSync(outFile, lines.join("\n"));
console.log("scanned files:", files.length, "->", outFile);
for (const name of Object.keys(terms)) {
  const areas = stats[name] ?? {};
  const total = Object.values(areas).reduce(
    (a, b) => ({ text: a.text + b.text, locale: a.locale + b.locale, string: a.string + b.string, comment: a.comment + b.comment, files: a.files + b.files.size }),
    { text: 0, locale: 0, string: 0, comment: 0, files: 0 },
  );
  console.log(
    name.padEnd(16),
    `text=${String(total.text).padStart(6)} locale=${String(total.locale).padStart(5)} string=${String(total.string).padStart(6)} comment=${String(total.comment).padStart(5)} files=${total.files}`,
  );
}
