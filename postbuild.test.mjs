// postbuild 处理函数的回归用例：node --test postbuild.test.mjs
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import {
  collectJsonRanges,
  collectRanges,
  compileRules,
  equivalentApartFromBrand,
  processHtml,
  processJavascript,
  processJson,
  processText,
} from "./postbuild.mjs";
import { upstreamRoot } from "./patch-kit.mjs";

// 解析器来自官方代码目录里已安装的依赖
const { parseSync } = createRequire(path.join(upstreamRoot, "package.json"))("oxc-parser");

const rules = compileRules({
  replace: [{ from: "ZCode", to: "SGCode" }],
  removeExact: ["© 2026 ZCode All rights reserved."],
  keepExact: ["X-ZCode-App-Version"],
  keepPatterns: ["^ZCode/"],
});

test("JS：只改字符串里的独立品牌词，标识符和字母数字粘连的写法不动", () => {
  const source = [
    'const ZCodeEnv = "ZCode";',
    'const a = "ZCode-button";',
    'const b = "xZCode";',
    'const c = "ZCodeX";',
    "const d = 'ZCode\\'s';",
    'const e = "\\u005ACode";',
    'const f = "ZCode_1";',
  ].join("\n");
  const result = processJavascript("a.js", source, rules);
  assert.equal(result.status, "changed");
  // 连字符两侧不是标识符字符，所以 ZCode-button 算品牌词（文件名、样式名会跟着换）
  assert.equal(result.text, [
    'const ZCodeEnv = "SGCode";',
    'const a = "SGCode-button";',
    'const b = "xZCode";',
    'const c = "ZCodeX";',
    "const d = 'SGCode\\'s';",
    'const e = "\\u005ACode";',
    'const f = "ZCode_1";',
  ].join("\n"));
  assert.equal(result.counts["string:replaced"], 3);
});

test("JS：正则字面量里的引号和品牌词不会被当成字符串", () => {
  const source = [
    "const re = /[\"']ZCode[\"']/g;",
    'const after = "ZCode";',
    "const div = a / b / c;",
    "const t = `tick ${x} ZCode tail`;",
  ].join("\n");
  const result = processJavascript("b.js", source, rules);
  assert.equal(result.status, "changed");
  assert.equal(result.text, [
    "const re = /[\"']ZCode[\"']/g;",
    'const after = "SGCode";',
    "const div = a / b / c;",
    "const t = `tick ${x} SGCode tail`;",
  ].join("\n"));
  // 正则里那一处属于代码位置，只统计不修改
  assert.equal(result.residual.count, 1);
});

test("JS：模块路径和导出名不碰", () => {
  const source = [
    'import x from "./ZCode.js";',
    'export { a } from "../ZCode/mod.js";',
    'const y = require("./ZCode.js");',
    'const z = await import("./ZCode.js");',
    'export { a as "ZCode" };',
  ].join("\n");
  const result = processJavascript("c.js", source, rules);
  assert.equal(result.status, "clean");
  assert.equal(result.text, undefined);
  assert.equal(result.counts["string:kept"], 5);
  // require 的第二个参数不是模块路径，但本用例里它是 clean 状态；单独验证它会别被当成路径
  const only = processJavascript("c2.js", 'require("./ok.js", "ZCode")', rules);
  assert.equal(only.status, "changed");
  assert.equal(only.text, 'require("./ok.js", "SGCode")');
});

test("JS：白名单整条不动", () => {
  const source = 'const h = "X-ZCode-App-Version";\nconst ua = `ZCode/${v}`;\nconst ua2 = "ZCode/unknown";\nconst n = "ZCode v4";';
  const result = processJavascript("d.js", source, rules);
  assert.equal(result.status, "changed");
  assert.equal(
    result.text,
    'const h = "X-ZCode-App-Version";\nconst ua = `ZCode/${v}`;\nconst ua2 = "ZCode/unknown";\nconst n = "SGCode v4";',
  );
  // 整条保留的：请求头名（精确匹配）、User-Agent 的前半段（模式匹配）、User-Agent 的完整写法
  assert.equal(result.counts["string:kept"], 2);
  assert.equal(result.counts["template:kept"], 1);
});

test("JS：指定文案整条清空，引号保留", () => {
  const source = 't("login.copyright", "© 2026 ZCode All rights reserved.");\nconst keep = "ZCode stays";';
  const result = processJavascript("e.js", source, rules);
  assert.equal(result.status, "changed");
  assert.equal(result.text, 't("login.copyright", "");\nconst keep = "SGCode stays";');
  assert.equal(result.removed, 1);
});

test("JS：上游原本就有的 SGCode 不会让校验误判", () => {
  const result = processJavascript("f.js", 'const s = "ZCode SGCode";', rules);
  assert.equal(result.status, "changed");
  assert.equal(result.text, 'const s = "SGCode SGCode";');
});

test("JS：注释也替换，代码骨架不变", () => {
  const source = '// ZCode note\n/* ZCode block */ const s = "ZCode";';
  const result = processJavascript("g.js", source, rules);
  assert.equal(result.status, "changed");
  assert.equal(result.text, '// SGCode note\n/* SGCode block */ const s = "SGCode";');
  assert.equal(result.counts["line-comment:replaced"], 1);
  assert.equal(result.counts["block-comment:replaced"], 1);
});

test("JS：中文、emoji 之后的位置偏移仍然准确", () => {
  const source = 'const s = "你好 😀 ZCode 结束";\r\nconst t = `中${x}文 ZCode`;';
  const result = processJavascript("h.js", source, rules);
  assert.equal(result.status, "changed");
  assert.equal(result.text, 'const s = "你好 😀 SGCode 结束";\r\nconst t = `中${x}文 SGCode`;');
});

test("JS：带非法转义的标签模板也能处理", () => {
  const result = processJavascript("i.js", "String.raw`a\\u{ ZCode`;", rules);
  assert.equal(result.status, "changed");
  assert.equal(result.text, "String.raw`a\\u{ SGCode`;");
});

test("JS：语法错误的文件不处理并如实报告", () => {
  const result = processJavascript("j.js", 'const = "ZCode"', rules);
  assert.equal(result.status, "parse-error");
  assert.equal(result.text, undefined);
  assert.equal(result.residual, 1);
});

test("JS：带 shebang 的脚本文件", () => {
  const result = processJavascript("k.cjs", '#!/usr/bin/env node\nconst s = "ZCode";', rules);
  assert.equal(result.status, "changed");
  assert.equal(result.text, '#!/usr/bin/env node\nconst s = "SGCode";');
});

test("JS：没有品牌词时是 clean", () => {
  const result = processJavascript("l.js", 'const s = "hello";', rules);
  assert.equal(result.status, "clean");
  assert.equal(result.text, undefined);
});

test("collectRanges：给出的范围切出来正好是原文", () => {
  const source = 'const a = "x";\n// c\nconst t = `q ${a} r`;';
  const parsed = parseSync("m.js", source, { sourceType: "module" });
  const ranges = collectRanges(source, parsed);
  assert.deepEqual(
    ranges.map((range) => source.slice(range.start, range.end)),
    ['"x"', "// c", "q ", " r"],
  );
});

test("equivalentApartFromBrand：只允许品牌词一一对应", () => {
  assert.equal(equivalentApartFromBrand(rules, "ZCode", "SGCode"), true);
  assert.equal(equivalentApartFromBrand(rules, "ZCode SGCode", "SGCode SGCode"), true);
  assert.equal(equivalentApartFromBrand(rules, "abc", "abd"), false);
  assert.equal(equivalentApartFromBrand(rules, "ZCode", "SGCodeX"), false);
  assert.equal(equivalentApartFromBrand(rules, "ZCode ZCode", "SGCode"), false);
});

test("HTML：改文本节点和属性值，脚本、注释、字母粘连的写法不动", () => {
  const source = '<title>ZCode</title><script>var a = "ZCode"; if (a < b) {}</script>'
    + '<style>a::after{content:"ZCode"}</style>'
    + '<p class="ZCodex" alt="ZCode">Hello ZCode</p><img src="a.png?x=1>2"><!-- ZCode -->'
    + '<style media="screen">b{}</style><p>tail ZCode</p>';
  const result = processHtml(source, rules);
  assert.equal(result.status, "changed");
  assert.equal(
    result.text,
    '<title>SGCode</title><script>var a = "ZCode"; if (a < b) {}</script>'
      + '<style>a::after{content:"ZCode"}</style>'
      + '<p class="ZCodex" alt="SGCode">Hello SGCode</p><img src="a.png?x=1>2"><!-- ZCode -->'
      + '<style media="screen">b{}</style><p>tail SGCode</p>',
  );
  // 文本节点：title、Hello、tail；属性值：alt
  assert.equal(result.counts["text-node:replaced"], 3);
  assert.equal(result.counts["attribute:replaced"], 1);
});

test("JSON：只改字符串值，键和其它写法原样保留", () => {
  const source = '{\r\n    "ZCode": "ZCode Desktop",\r\n    "n": 1.50,\r\n    "p": "a/b"\r\n}\r\n';
  const result = processJson(source, rules);
  assert.equal(result.status, "changed");
  // 换行符、缩进、数字写法（1.50 不是 1.5）都保持原样
  assert.equal(result.text, '{\r\n    "ZCode": "SGCode Desktop",\r\n    "n": 1.50,\r\n    "p": "a/b"\r\n}\r\n');
});

test("JSON：只有键里有品牌词时不动", () => {
  const result = processJson('{"ZCode": "x"}', rules);
  assert.equal(result.status, "clean");
  assert.equal(result.counts["key:kept"], 1);
});

test("JSON：品牌词被写成转义形式时不动并如实报告", () => {
  const result = processJson('{"s": "\\u005ACode"}', rules);
  assert.equal(result.status, "clean");
  assert.equal(result.counts["value:escaped-skipped"], 1);
});

test("JSON：没有需要改的值时不动", () => {
  const result = processJson('{"n": 1.50, "s": "ZCodex"}', rules);
  assert.equal(result.status, "clean");
});

test("collectJsonRanges：区分键和值，转义引号不会截断", () => {
  const source = '{\n  "a": "x\\"y",\n  "ZCode": [ "ZCode" ]\n}';
  const ranges = collectJsonRanges(source, rules);
  assert.deepEqual(
    ranges.map((range) => `${range.kind}:${source.slice(range.innerStart, range.innerEnd)}`),
    ["key:a", 'value:x\\"y', "key:ZCode", "value:ZCode"],
  );
});

test("纯文本：替换并做反向校验", () => {
  const result = processText("# ZCode guide\n\nzcode:// ZCodeDev\n", rules);
  assert.equal(result.status, "changed");
  assert.equal(result.text, "# SGCode guide\n\nzcode:// ZCodeDev\n");
});
