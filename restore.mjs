#!/usr/bin/env node
/**
 * 还原：把官方目录里的改动收回我们的仓库，然后让官方目录恢复原样。
 *
 * 做两件事：
 * 1. 补丁涉及的官方文件：对比「官方原文件」和「磁盘上的文件」，把差异写回 patches/ 里
 *    对应的补丁文件，然后恢复这些文件。套用状态下继续手改官方文件也不会丢。
 * 2. 我们自己的源码文件：如果官方目录里那份被改过，先把改动收回 overlay/，再从官方目录移除。
 *
 * 还原之后官方目录和纯官方代码完全一致，git 状态是干净的。
 *
 * 用法（在本仓库目录执行）：
 *   node restore.mjs
 *
 * 规则：
 * - 有改动的官方文件不在补丁清单里时，还原会中止并列出这些文件，避免把没登记的改动弄丢。
 *   处理办法：把它们登记进 patches/manifest.json，再运行一次。
 * - 退出码：有未登记的改动，或者官方目录没能完全恢复时为 1。
 */

import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import {
  assertUpstreamRoot,
  git,
  isTrackedInUpstream,
  listOverlayFiles,
  loadManifest,
  modifiedTrackedFiles,
  normalizePatchText,
  overlayDir,
  patchLabel,
  patchPath,
  restoreFiles,
  upstreamRoot,
} from "./patch-kit.mjs";

try {
  assertUpstreamRoot();
} catch (error) {
  console.error(error.message);
  process.exit(2);
}

const { patches } = loadManifest();
const modified = modifiedTrackedFiles();
const managed = new Set(patches.flatMap((entry) => entry.files));
const unmanaged = [...modified].filter((file) => !managed.has(file));

if (unmanaged.length > 0) {
  console.log("官方目录里有改动的文件没有登记在 patches/manifest.json 里，还原已中止，磁盘上的改动原样保留：");
  for (const file of unmanaged) console.log(`  ${file}`);
  console.log("");
  console.log("把它们登记进清单后再运行一次。新增补丁的写法：");
  console.log('  { "id": "P-14", "name": "主题名", "purpose": "改了什么", "files": ["路径"] }');
  process.exit(1);
}

const rows = [];
for (const entry of patches) {
  const changed = entry.files.filter((file) => modified.has(file));
  if (changed.length === 0) {
    rows.push(["本来就是原样", patchLabel(entry), ""]);
    continue;
  }
  // --binary 让图标这类二进制文件的替换也能存进补丁
  const diff = git(["diff", "--binary", "HEAD", "--", ...entry.files]);
  const file = patchPath(entry);
  if (diff.trim().length === 0) {
    if (fs.existsSync(file)) fs.rmSync(file);
    rows.push(["无改动", patchLabel(entry), "补丁文件已移除"]);
    continue;
  }
  fs.writeFileSync(file, normalizePatchText(diff));
  restoreFiles(entry.files);
  rows.push(["已收回并还原", patchLabel(entry), `${changed.length} 个文件 → ${path.basename(file)}`]);
}

const overlayFiles = listOverlayFiles();
for (const relative of overlayFiles) {
  const label = `源码 ${relative}`;
  const target = path.join(upstreamRoot, relative);
  if (!fs.existsSync(target)) {
    rows.push(["本来就不在", label, ""]);
    continue;
  }
  if (isTrackedInUpstream(relative)) {
    rows.push(["未处理", label, "官方代码里出现了同名文件，没有动它"]);
    continue;
  }
  const captured = !fs.readFileSync(target).equals(fs.readFileSync(path.join(overlayDir, relative)));
  if (captured) fs.copyFileSync(target, path.join(overlayDir, relative));
  fs.rmSync(target);
  try {
    fs.rmdirSync(path.dirname(target));
  } catch {
    // 目录里还有别的文件时留着，这是正常的
  }
  rows.push([captured ? "已收回并移除" : "已移除", label, captured ? "改动已收回本仓库" : ""]);
}

const width = Math.max(...rows.map((row) => row[0].length));
for (const [status, label, detail] of rows) {
  console.log(`  ${status.padEnd(width + 2)} ${label.padEnd(38)} ${detail}`);
}

const leftoverTracked = modifiedTrackedFiles().size;
const leftoverOverlay = overlayFiles.filter((relative) => fs.existsSync(path.join(upstreamRoot, relative))).length;
console.log("");
if (leftoverTracked > 0 || leftoverOverlay > 0) {
  console.log(`官方目录没有完全恢复：还有 ${leftoverTracked} 个官方文件有改动、${leftoverOverlay} 个我们的源码文件在里面。请检查。`);
  process.exitCode = 1;
} else {
  console.log("官方目录已恢复成纯官方代码。我们的改动都在本仓库里。");
}
