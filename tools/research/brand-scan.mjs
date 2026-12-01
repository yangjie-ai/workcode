// Read-only scan: where does the "ZCode" brand text appear in user-reachable places?
// Usage: node brand-scan.mjs <repoRoot>
import fs from "node:fs";
import path from "node:path";

const repoRoot = process.argv[2];
const roots = ["packages", "apps/zcode-cli/packages"];
const skipDir = /^(node_modules|dist|out|coverage|bundled.*|mock-cdn|\.e2e.*)$/;
const skipFile = /(^|[\\/])(test|tests|__tests__|\.e2e[^\\/]*)([\\/]|$)|\.test\.|\.spec\.|\.d\.ts$|fixture|wdio\.conf/;

const files = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (skipDir.test(entry.name)) continue;
      walk(full);
    } else if (/\.(ts|tsx|mjs|cjs|js|md)$/.test(entry.name) && !skipFile.test(full)) {
      files.push(path.relative(repoRoot, full).split(path.sep).join("/"));
    }
  }
}
for (const root of roots) {
  if (fs.existsSync(path.join(repoRoot, root))) walk(path.join(repoRoot, root));
}

const brandInString = /"[^"\n]*\bZCode\b(?![A-Za-z0-9_])[^"\n]*"|'[^'\n]*\bZCode\b(?![A-Za-z0-9_])[^'\n]*'|`[^`\n]*\bZCode\b(?![A-Za-z0-9_])[^`\n]*`/g;
const brandJsxText = />[^<>{}\n]*\bZCode\b(?![A-Za-z0-9_])[^<>{}\n]*</g;
const lowerInString = /"[^"\n]*\bzcode\b(?![A-Za-z0-9_@./-])[^"\n]*"/g;

const areaOf = (rel) => {
  const seg = rel.split("/");
  if (seg[0] === "apps") return `cli/${seg[2]}`;
  if (rel.includes("/i18n/locales/")) return `ui-locales/${path.basename(rel, ".ts")}`;
  if (seg[1] === "ui") return `ui/${seg[3] ?? ""}`;
  return `${seg[1]}/${seg[3] ?? ""}`;
};

const stats = {};
const fileHits = [];
const lowerSamples = new Map();
for (const rel of files) {
  let text;
  try {
    text = fs.readFileSync(path.join(repoRoot, rel), "utf8");
  } catch {
    continue;
  }
  const isLocale = rel.includes("/i18n/locales/") || rel.includes("/i18n/messages");
  const strings = (text.match(brandInString) ?? []).length + (text.match(brandJsxText) ?? []).length;
  const lower = text.match(lowerInString) ?? [];
  if (!strings && !lower.length) continue;
  const area = areaOf(rel);
  stats[area] ??= { files: 0, strings: 0, lower: 0 };
  stats[area].files += 1;
  stats[area].strings += strings;
  stats[area].lower += lower.length;
  if (strings) fileHits.push([strings, rel]);
  if (isLocale) {
    for (const m of lower) {
      const key = m.slice(0, 110);
      if (!lowerSamples.has(key)) lowerSamples.set(key, rel);
    }
  }
}

console.log("=== brand-cased \"ZCode\" inside string literals / JSX text, by area ===");
Object.entries(stats)
  .sort((a, b) => b[1].strings - a[1].strings)
  .forEach(([area, s]) =>
    console.log(String(s.files).padStart(5), "files", String(s.strings).padStart(6), "strings", String(s.lower).padStart(5), "lower", " ", area),
  );
const total = Object.values(stats).reduce((acc, s) => ({ files: acc.files + s.files, strings: acc.strings + s.strings }), { files: 0, strings: 0 });
console.log("TOTAL", total.files, "files", total.strings, "strings");

console.log("\n=== non-locale files with most brand strings ===");
fileHits
  .filter(([, rel]) => !rel.includes("/locales/"))
  .sort((a, b) => b[0] - a[0])
  .slice(0, 30)
  .forEach(([n, rel]) => console.log(String(n).padStart(5), rel));

console.log("\n=== sample of lowercase \"zcode\" inside locale strings (technical-token exposure) ===");
[...lowerSamples.entries()].slice(0, 28).forEach(([s, rel]) => console.log("  ", rel.split("/").pop(), "|", s));
console.log("distinct lowercase sample size:", lowerSamples.size);
