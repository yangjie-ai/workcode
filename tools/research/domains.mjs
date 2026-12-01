// Read-only: list vendor-related hostnames and where they appear (count of files).
// Usage: node domains.mjs <repoRoot>
import fs from "node:fs";
import path from "node:path";

const repoRoot = process.argv[2];
const roots = ["packages", "apps/zcode-cli/packages", "config"];
const skipDir = /^(node_modules|dist|out|coverage|bundled.*|mock-cdn|\.e2e.*)$/;
const skipFile = /(^|[\\/])(test|tests|__tests__|\.e2e[^\\/]*|fixtures?)([\\/]|$)|\.test\.|\.spec\.|\.d\.ts$|fixture|wdio\.conf/;
const files = [];
function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (skipDir.test(e.name)) continue;
      if (e.name === "src" || dir.includes(`${path.sep}src`) || dir.includes("config") || e.name === "skills") walk(full);
      else if (fs.existsSync(path.join(full, "src")) || fs.existsSync(path.join(full, "skills"))) walk(full);
    } else if (/\.(ts|tsx|mjs|cjs|js|json|md|html|nsh)$/.test(full) && !skipFile.test(full)) files.push(full);
  }
}
for (const r of roots) if (fs.existsSync(path.join(repoRoot, r))) walk(path.join(repoRoot, r));

const hostRe = /(?:https?:\/\/|wss?:\/\/)([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g;
const vendorRe = /z\.ai|bigmodel|zhipu|chatglm|codegeex|zcode\./i;
const hosts = new Map();
for (const f of files) {
  let text;
  try {
    text = fs.readFileSync(f, "utf8");
  } catch {
    continue;
  }
  const seen = new Set();
  for (const m of text.matchAll(hostRe)) {
    const host = m[1].toLowerCase();
    if (!vendorRe.test(host) || seen.has(host)) continue;
    seen.add(host);
    hosts.set(host, (hosts.get(host) ?? 0) + 1);
  }
}
console.log("vendor-related hostnames (file count):");
[...hosts.entries()]
  .sort((a, b) => b[1] - a[1])
  .forEach(([h, n]) => console.log(String(n).padStart(5), h));
