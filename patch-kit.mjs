// 两套补丁脚本和品牌替换脚本共用的部分：目录定位、清单读写、git 调用、工作区状态。
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

/** 我们自己的仓库，也就是这个文件所在的目录。 */
export const repoRoot = path.dirname(fileURLToPath(import.meta.url));
export const product = JSON.parse(fs.readFileSync(path.join(repoRoot, "product.json"), "utf8"));
export const patchesDir = path.join(repoRoot, "patches");
/**
 * 我们自己的源码文件。按它在官方目录里的相对路径存放，套用时复制进官方目录，
 * 还原时把改动收回并从官方目录移除。官方仓库里不会留下任何东西。
 */
export const overlayDir = path.join(repoRoot, "overlay");

/**
 * 官方代码所在的目录。默认取 product.json 的 upstreamRoot（相对本仓库），
 * 也可以用环境变量 ZCODE_UPSTREAM_ROOT 临时指定。
 */
export function resolveUpstreamRoot(env = process.env) {
  const configured = env.ZCODE_UPSTREAM_ROOT?.trim() || product.upstreamRoot;
  if (!configured) {
    throw new Error(
      "没有配置官方代码目录：在 product.json 里设置 upstreamRoot，或设置环境变量 ZCODE_UPSTREAM_ROOT",
    );
  }
  return path.resolve(repoRoot, configured);
}

export const upstreamRoot = resolveUpstreamRoot();

/** 确认配置的目录确实是一个 git 仓库，避免把补丁打到别的地方。 */
export function assertUpstreamRoot() {
  if (!fs.existsSync(path.join(upstreamRoot, ".git"))) {
    throw new Error(`官方代码目录不对：${upstreamRoot} 不是 git 仓库。请检查 product.json 的 upstreamRoot`);
  }
}

/** 在官方代码目录里执行 git，成功返回 stdout，失败抛出（error.stderr 是 git 的报错原文）。 */
export function git(args) {
  return execFileSync("git", args, {
    cwd: upstreamRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 256 * 1024 * 1024,
  });
}

export const upstreamHead = () => git(["rev-parse", "HEAD"]).trim();

/** 某个路径在官方代码里是不是被 git 跟踪的文件。 */
export function isTrackedInUpstream(relativePath) {
  try {
    git(["ls-files", "--error-unmatch", "--", relativePath]);
    return true;
  } catch {
    return false;
  }
}

/** 清单：补丁是基于哪个官方版本生成的，以及每个补丁改哪些官方文件。 */
export function loadManifest() {
  const file = path.join(patchesDir, "manifest.json");
  if (!fs.existsSync(file)) return { upstreamCommit: null, patches: [] };
  const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
  // 兼容只有补丁数组的旧写法
  if (Array.isArray(manifest)) return { upstreamCommit: null, patches: manifest };
  return { upstreamCommit: manifest.upstreamCommit ?? null, patches: manifest.patches ?? [] };
}

export const patchPath = (entry) => path.join(patchesDir, `${entry.id}-${entry.name}.patch`);
export const patchLabel = (entry) => `${entry.id} ${entry.name}`;

/** overlay 目录下我们自己的源码文件，路径是它在官方目录里的相对路径。 */
export function listOverlayFiles() {
  const files = [];
  if (!fs.existsSync(overlayDir)) return files;
  const walk = (directory, relative) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const child = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(path.join(directory, entry.name), child);
      else files.push(child);
    }
  };
  walk(overlayDir, "");
  return files.sort();
}

/** 官方目录里相对 HEAD 有改动的已跟踪文件。未跟踪的新文件不算。 */
export function modifiedTrackedFiles() {
  const parts = git(["status", "--porcelain=v1", "-z", "--untracked-files=no"]).split("\0");
  const files = new Set();
  for (let index = 0; index < parts.length; index += 1) {
    const entry = parts[index];
    if (entry.length < 4) continue;
    // 每项是「两字符状态 + 空格 + 路径」；改名或复制时下一项是旧路径，没有状态前缀
    files.add(entry.slice(3));
    if (/^[RC]/.test(entry) || /^.[RC]/.test(entry)) {
      index += 1;
      if (parts[index]) files.add(parts[index]);
    }
  }
  return files;
}

/** 把一组文件恢复成 HEAD 的样子，同时清掉暂存区里的痕迹。 */
export function restoreFiles(files) {
  if (files.length === 0) return;
  for (const args of [
    ["reset", "-q", "--", ...files],
    ["checkout", "-q", "--", ...files],
  ]) {
    try {
      git(args);
    } catch {
      // 上游已经删掉的文件会报错，这是预期内的
    }
  }
}

/** 把 git 的报错原文浓缩成一句人话。 */
export function summarizeError(error) {
  const text = String(error.stderr ?? error.message ?? error);
  const conflicts = [...text.matchAll(/Applied patch to '([^']+)' with conflicts/g)].map((match) => match[1]);
  if (conflicts.length > 0) return `上游改动了同一处代码，需要人工处理：${conflicts.join("、")}`;
  const errors = [...text.matchAll(/^error: (.+)$/gm)].map((match) => match[1]);
  return errors.slice(0, 3).join("；") || "未知错误";
}

/**
 * 收回补丁时统一存成 LF。git apply 会按官方仓库的换行设置自己处理换行，
 * 所以官方代码是 LF 还是 CRLF，套用时都不需要转换补丁。
 */
export function normalizePatchText(diff) {
  return diff.includes("GIT binary patch") ? diff : diff.replace(/\r\n/g, "\n");
}
