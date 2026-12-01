// Read-only: group locale strings whose VALUE contains a brand term, by key prefix.
// Usage: node locale-brand-groups.mjs <localeFile> <termRegex>
import fs from "node:fs";

const [file, termSource] = process.argv.slice(2);
const term = new RegExp(termSource);
const text = fs.readFileSync(file, "utf8");
const re = /^\s*"([a-zA-Z0-9_.\-]+)":\s*"((?:[^"\\]|\\.)*)"/gm;
const byArea = {};
const samples = {};
let total = 0;
let m;
while ((m = re.exec(text))) {
  const key = m[1];
  const value = m[2];
  if (!term.test(value)) continue;
  total += 1;
  const area = key.split(".").slice(0, 2).join(".");
  byArea[area] = (byArea[area] ?? 0) + 1;
  samples[area] ??= [];
  if (samples[area].length < 2) samples[area].push(`${key} = ${value.slice(0, 90)}`);
}
console.log("matched entries:", total);
for (const [area, n] of Object.entries(byArea).sort((a, b) => b[1] - a[1])) {
  console.log(String(n).padStart(4), area.padEnd(44), "|", samples[area].join("  ||  "));
}
