#!/usr/bin/env node
/**
 * 打包：一条命令走完 套用 → 构建 → 品牌替换 → 生成安装包。
 *
 * 用法（在本仓库目录执行）：
 *   node build.mjs                 生成安装包
 *   node build.mjs --dir           只生成免安装目录，不压缩成安装包（快很多，适合验证）
 *   node build.mjs --skip-apply    已经是套用状态时跳过套用
 *   node build.mjs --name 测试名    用另一个产品名打包，得到一个和正式版互不相干的测试版
 *
 * 产物在官方代码目录的 packages/desktop/dist/ 下，文件名是 <产品名>-<版本>-<架构>.<扩展名>。
 *
 * 说明：
 * - 构建需要的环境变量来自 product.json 的 build.env，可以在命令行环境里追加覆盖。
 * - 套用状态会保留到打包结束。收工时记得运行 restore.mjs。
 * - 用 --name 打出的测试版有独立的应用身份和数据目录，启动时会改动系统里的 zcode:// 协议注册，
 *   用完要重新启动一次正式版，让它把注册改回去。
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { assertUpstreamRoot, product, repoRoot, upstreamRoot } from "./patch-kit.mjs";

const USAGE = `用法：
  node build.mjs [--dir] [--skip-apply] [--name <产品名>]
`;

function parseArgs(argv) {
  const args = { dir: false, skipApply: false, name: null };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--dir") args.dir = true;
    else if (arg === "--skip-apply") args.skipApply = true;
    else if (arg === "--name") args.name = argv[++index];
    else if (arg === "--help" || arg === "-h") {
      console.log(USAGE);
      process.exit(0);
    } else throw new Error(`未知参数：${arg}。用 --help 查看用法`);
  }
  return args;
}

const pnpm = process.platform === "win32" ? "pnpm.cmd" : "pnpm";

/** 经过 shell 执行时，带空格或特殊字符的参数必须加引号，否则会被从空格处截断。 */
const shellQuote = (value) => (/[\s"&|<>^]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);

/**
 * 运行一条命令，失败就中止整条流水线。输出直接透传，方便看构建日志。
 * 只有 Windows 上的 pnpm.cmd 必须经过系统 shell；运行 Node 不经过 shell，
 * 否则 "C:\Program Files\nodejs\node.exe" 这种带空格的路径会被截断。
 */
function run(label, command, args, options = {}) {
  console.log(`\n=== ${label} ===`);
  const useShell = process.platform === "win32" && /\.(cmd|bat)$/i.test(command);
  const result = spawnSync(useShell ? shellQuote(command) : command, useShell ? args.map(shellQuote) : args, {
    stdio: "inherit",
    shell: useShell,
    ...options,
  });
  if (result.error) throw new Error(`${label} 没能启动：${result.error.message}`);
  if (result.status !== 0) throw new Error(`${label} 失败，退出码 ${result.status ?? "未知"}`);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  assertUpstreamRoot();

  const identity = {
    productName: (args.name ?? product.productName).trim(),
    appId: args.name ? `${product.appId}.${args.name.toLowerCase()}` : product.appId,
    dataBaseDir: args.name ? `~/${args.name.toLowerCase()}` : product.dataBaseDir,
    settingsHome: args.name ? `~/${args.name.toLowerCase()}` : product.settingsHome,
  };
  const env = { ...process.env, ...(product.build?.env ?? {}) };
  if (process.platform === "win32") {
    // 官方构建用 tar 解压内置资源。Git 自带的 GNU tar 会把 D:/ 当成远程主机名，
    // 所以让系统自带的 tar 排在前面。
    const system32 = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32");
    env.PATH = `${system32};${env.PATH ?? ""}`;
  }
  const desktopDir = path.join(upstreamRoot, "packages", "desktop");
  const version = JSON.parse(fs.readFileSync(path.join(upstreamRoot, "package.json"), "utf8")).version;
  const artifactExt = process.platform === "win32" ? "exe" : process.platform === "darwin" ? "dmg" : "AppImage";
  const arch = { x64: "x64", arm64: "arm64" }[process.arch] ?? "x64";
  const platformFlag = process.platform === "win32" ? "--win" : process.platform === "darwin" ? "--mac" : "--linux";

  console.log(`官方代码目录：${upstreamRoot}`);
  console.log(`产品：${identity.productName}（appId ${identity.appId}，数据目录 ${identity.dataBaseDir}）`);

  if (!args.skipApply) {
    run("套用", process.execPath, [path.join(repoRoot, "apply.mjs")]);
  }
  run(
    "构建",
    pnpm,
    ["--filter", "@zcode/desktop", "run", "build:no-runtime-assets"],
    {
      cwd: upstreamRoot,
      env: {
        ...env,
        NODE_ENV: "production",
        ZCODE_CUSTOM_PRODUCT_NAME: identity.productName,
        ZCODE_CUSTOM_DATA_BASE_DIR: identity.dataBaseDir,
        ZCODE_CUSTOM_SETTINGS_HOME: identity.settingsHome,
      },
    },
  );
  run("品牌替换", process.execPath, [path.join(repoRoot, "postbuild.mjs"), "--examples", "4"], { cwd: repoRoot });
  run(
    "生成安装包",
    pnpm,
    [
      "exec",
      "electron-builder",
      "--config",
      "electron-builder.config.js",
      platformFlag,
      `--${arch}`,
      `--config.productName=${identity.productName}`,
      `--config.appId=${identity.appId}`,
      `--config.extraMetadata.productName=${identity.productName}`,
      ...(args.dir ? ["--dir"] : []),
      ...(args.name ? ["--config.directories.output=dist-test"] : []),
    ],
    { cwd: desktopDir, env },
  );

  const installer = path.join(desktopDir, args.name ? "dist-test" : "dist", `${identity.productName}-${version}-${process.platform === "win32" ? "win" : process.platform === "darwin" ? "mac" : "linux"}-${arch}.${artifactExt}`);
  if (fs.existsSync(installer)) {
    const size = (fs.statSync(installer).size / 1048576).toFixed(1);
    console.log(`\n完成。安装包：${installer}（${size} MiB）`);
  } else {
    console.log(`\n完成。产物目录：${path.dirname(installer)}`);
  }
  console.log("官方代码目录现在处于套用状态。收工时运行：node restore.mjs");
}

try {
  main();
} catch (error) {
  console.error(`\n[build] ${error.message}`);
  process.exit(1);
}
