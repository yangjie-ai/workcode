// Read-only source sweep: counts files per topic/area, excluding dependency and output dirs.
// Usage: node sweep.mjs <repoRoot> [--list <topicKey>] [--max N]
import fs from "node:fs";
import path from "node:path";

const [repoRoot, ...rest] = process.argv.slice(2);
let listTopic = null;
let max = 40;
for (let i = 0; i < rest.length; i += 1) {
  if (rest[i] === "--list") listTopic = rest[i + 1];
  if (rest[i] === "--max") max = Number(rest[i + 1]);
}

const roots = ["packages", "apps/zcode-cli/packages"];
const skipDir = /^(node_modules|dist|out|coverage|bundled.*|mock-cdn|\.e2e.*)$/;
const skipFile = /(^|[\\/])(test|tests|__tests__|locales)([\\/]|$)|\.test\.|\.spec\.|\.d\.ts$|fixture|wdio\.conf/;

const topics = {
  T1familyDomain: /providerFamilyDomain|providerFamilyConnectionSelections/,
  T2offPeak: /off-peak|offPeak|OffPeak/,
  T3ultra: /ultra-zai|\/api\/v1\/ultra|"ultra"|ultraModel|UltraModel/,
  T4oauth: /[oO][aA]uth/,
  T5codingPlan: /codingPlan|coding-plan|CodingPlan|entitlement|Entitlement/,
  T6quota: /usageQuota|usage-quota|quotaBanner|QuotaReminder|UsageRemaining|usage-stats|usageStats/,
  T7sites: /\/api\/v1\/sites|zcode-site|ZCodeSite|sites\/plans/,
  T8bots: /\/api\/bots|createBot|BotConfig|bot-config|feishu|lark/i,
  T9share: /conversationShare|ConversationShare|share-manage|web-share/,
  T10voice: /\/api\/v1\/asr|asr\/tickets|voice-input|VoiceInput|useComposerVoiceInput/,
  T11remote: /web-remote|webRemote|remote\/ws2|remote\/token|remote\/device/,
  T12purchase: /purchase|Purchase|paypal|checkout|billing\/claim|zcode-plan/,
  T13mcpUsage: /\/api\/v1\/mcp|official-mcp|officialMcp/,
  T14productConfigs: /client\/configs|client\/scenes|server-info|rpc-host-capability/,
};

const files = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (skipDir.test(entry.name)) continue;
      walk(full);
    } else if (/\.(ts|tsx|mjs|cjs|js)$/.test(entry.name) && !skipFile.test(full)) {
      files.push(full);
    }
  }
}
for (const root of roots) {
  if (fs.existsSync(path.join(repoRoot, root))) walk(path.join(repoRoot, root));
}

const hits = Object.fromEntries(Object.keys(topics).map((key) => [key, []]));
for (const file of files) {
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    continue;
  }
  for (const [key, re] of Object.entries(topics)) {
    if (re.test(text)) hits[key].push(path.relative(repoRoot, file).split(path.sep).join("/"));
  }
}

const areaOf = (rel) => {
  const seg = rel.split("/");
  if (seg[0] === "apps") return [seg[0], seg[2], seg[3], seg[4]].join("/");
  return seg.slice(0, seg[3] === "src" || seg[2] === "src" ? 4 : 3).join("/");
};

for (const [key, re] of Object.entries(topics)) {
  const list = hits[key];
  const byArea = {};
  for (const rel of list) {
    const area = areaOf(rel);
    byArea[area] = (byArea[area] ?? 0) + 1;
  }
  console.log(`=== ${key} (${String(re).slice(1, 60)}) total=${list.length} ===`);
  Object.entries(byArea)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .forEach(([area, n]) => console.log(String(n).padStart(4), area));
  if (listTopic === key) {
    for (const rel of list.slice(0, max)) console.log("      ", rel);
    if (list.length > max) console.log(`       ... +${list.length - max} more`);
  }
}
console.log("scanned:", files.length);
