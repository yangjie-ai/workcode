#!/usr/bin/env node
/**
 * 套用：把我们的改动打到官方代码目录上。
 *
 * 做两件事：
 * 1. 把 patches/ 里的补丁打到官方文件上（三方合并，不产生任何提交）
 * 2. 把 overlay/ 里我们自己的源码文件复制进官方目录的对应位置
 *
 * 之后官方目录里就是改好的代码，可以正常改代码、调试、类型检查、打包。
 * 这些改动只在官方目录的工作区里，不提交。收工时运行 restore.mjs。
 *
 * 用法（在本仓库目录执行）：
 *   node apply.mjs
 *
 * 规则：
 * - 官方代码目录取 product.json 的 upstreamRoot，默认是旁边的 zcode 目录。
 * - 补丁清单在 patches/manifest.json，一个补丁对应一组官方文件。
 * - 某个补丁的文件已经有改动时，视为已套用，不重复套用。
 * - 官方代码更新过之后套用，脚本会提示「补丁基于旧版本生成」。合不上的补丁会被指出来，
 *   它涉及的文件恢复原样，不留冲突标记。
 * - overlay 里的文件如果在官方目录里已存在但内容不同，不会覆盖：那是没收回的改动，
 *   先运行 restore.mjs。
 * - 退出码：有补丁或源码文件没套上时为 1。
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
  overlayDir,
  patchLabel,
  patchPath,
  restoreFiles,
  summarizeError,
  upstreamHead,
  upstreamRoot,
} from "./patch-kit.mjs";

try {
  assertUpstreamRoot();
} catch (error) {
  console.error(error.message);
  process.exit(2);
}

const { upstreamCommit, patches } = loadManifest();
const head = upstreamHead();
console.log(`官方代码目录：${upstreamRoot}`);
console.log(`官方代码版本：${head.slice(0, 8)}`);
if (upstreamCommit && upstreamCommit !== head) {
  console.log(`注意：补丁基于 ${upstreamCommit.slice(0, 8)} 生成，官方代码此后更新过。套用后需要重新验证构建。`);
}
console.log("");

const rows = [];
let failed = 0;
const width = () => Math.max(...rows.map((row) => row[0].length));

for (const entry of patches) {
  const modified = modifiedTrackedFiles();
  const already = entry.files.filter((file) => modified.has(file));
  if (already.length > 0) {
    rows.push(["已在套用状态", patchLabel(entry), `${already.length}/${entry.files.length} 个文件已有改动，未重复套用`]);
    continue;
  }
  const file = patchPath(entry);
  if (!fs.existsSync(file)) {
    rows.push(["没有补丁文件", patchLabel(entry), "跳过"]);
    continue;
  }
  // 补丁统一按 LF 保存。官方代码在 Windows 上被检出成 CRLF 也不需要转换，
  // git apply 会按官方仓库的换行设置自己处理。
  try {
    git(["apply", "--3way", "--whitespace=nowarn", file]);
    // 三方合并会把改动同时放进暂存区。这里取消暂存，改动只留在工作区，避免被误提交。
    try {
      git(["reset", "-q", "--", ...entry.files]);
    } catch {
      // 文件清单与官方代码不一致时 reset 会报错，从最终状态里能看出来
    }
    rows.push(["已套用", patchLabel(entry), `${entry.files.length} 个文件`]);
  } catch (error) {
    failed += 1;
    restoreFiles(entry.files);
    rows.push(["失败", patchLabel(entry), summarizeError(error)]);
  }
}

const overlayFiles = listOverlayFiles();
for (const relative of overlayFiles) {
  const label = `源码 ${relative}`;
  const source = path.join(overlayDir, relative);
  const target = path.join(upstreamRoot, relative);
  if (!fs.existsSync(target)) {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(source, target);
    rows.push(["已套用", label, ""]);
    continue;
  }
  if (fs.readFileSync(target).equals(fs.readFileSync(source))) {
    rows.push(["已在套用状态", label, ""]);
    continue;
  }
  failed += 1;
  rows.push([
    "失败",
    label,
    isTrackedInUpstream(relative)
      ? "官方代码里出现了同名文件，和我们的文件冲突，需要人工处理"
      : "官方目录里的这份文件有改动但还没收回，先运行 restore.mjs",
  ]);
}

for (const [status, label, detail] of rows) {
  console.log(`  ${status.padEnd(width() + 2)} ${label.padEnd(38)} ${detail}`);
}
const applied = rows.filter((row) => row[0] === "已套用").length;
const present = rows.filter((row) => row[0] === "已在套用状态").length;
const trackedDirty = modifiedTrackedFiles().size;
const overlayPresent = overlayFiles.filter((relative) => fs.existsSync(path.join(upstreamRoot, relative))).length;
console.log("");
console.log(
  `本次套用 ${applied} 项，之前已在套用状态 ${present} 项，失败 ${failed} 项。` +
    `官方目录当前有：有改动的官方文件 ${trackedDirty} 个，我们的源码文件 ${overlayPresent} 个。`,
);
if (failed > 0) process.exitCode = 1;
