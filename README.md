# SGCode

在 ZCode 官方代码之上做的定制版：启动直接进主界面、去掉营销弹窗和新用户引导、界面品牌换成 SGCode。

本仓库**只有我们自己的东西**：脚本、补丁、我们写的源码和文档。里面不含任何官方代码。官方代码单独下载，只用来更新和打包。

## 两个目录

```text
父目录\
  zcode\     官方代码，从 github.com/zai-org/ZCode 克隆。只下载、只更新
  sgcode\    本仓库
```

| | 官方代码目录 | 本仓库 |
| --- | --- | --- |
| 放什么 | 纯官方代码 | 脚本、补丁、我们的源码、文档 |
| 怎么更新 | `git pull` | 正常提交、推送 |
| 会不会提交我们的改动 | 不会。只在打包和调试时临时有改动 | 会 |

官方代码目录的位置在 `product.json` 的 `upstreamRoot` 里配置，默认是旁边的 `zcode` 目录。两个目录放在一起就能工作。

## 首次搭建

1. 在同一个父目录下克隆官方仓库到 `zcode` 并按其说明完成初始化（Node 和 pnpm 版本以官方 `mise.toml` 为准）：
   ```bash
   git clone https://github.com/zai-org/ZCode.git zcode
   cd zcode
   pnpm bootstrap
   ```
2. 在同级目录下克隆本仓库到 `sgcode`：
   ```bash
   git clone git@github.com:yangjie-ai/workcode.git sgcode
   ```

## 怎么用

在本仓库目录执行：

| 目的 | 命令 |
| --- | --- |
| 开始改代码或调试之前 | `node apply.mjs` |
| 改完、提交本仓库之前 | `node restore.mjs` |
| 打包 | `node build.mjs` |
| 打一个免安装目录用来验证 | `node build.mjs --dir` |
| 打一个和正式版互不相干的测试版 | `node build.mjs --dir --name 测试名` |
| 只看品牌字样会替换哪些地方 | `node postbuild.mjs --audit` |
| 跑品牌替换的回归用例 | `node --test postbuild.test.mjs` |

`node build.mjs` 执行完成后，官方代码目录会保持在套用状态，方便继续调试；收工、提交或更新官方代码前记得运行一次 `node restore.mjs`。

## 官方更新了怎么办

1. 在本仓库运行 `node restore.mjs`，确认官方代码目录干净
2. 在官方代码目录运行 `git pull`（如依赖有变化按官方说明更新依赖）
3. 在本仓库运行 `node apply.mjs`。脚本会提示补丁是基于旧版本生成的；合不上的补丁会被逐个指出来
4. 修那几个补丁，然后 `node build.mjs --dir` 验证，验证完运行 `node restore.mjs` 并更新 `patches/manifest.json` 里的 `upstreamCommit`

## 仓库内容

| 路径 | 内容 |
| --- | --- |
| `apply.mjs`、`restore.mjs`、`patch-kit.mjs` | 套用、还原及共用工具 |
| `build.mjs` | 打包流程：套用、构建、品牌替换、生成安装包 |
| `postbuild.mjs`、`postbuild.test.mjs` | 品牌替换脚本和回归用例 |
| `product.json` | 产品配置和品牌规则 |
| `patches/` | 对官方文件的改动，一个补丁一个主题 |
| `overlay/` | 我们自己的源码文件，路径和它在官方代码里的位置一一对应 |
| `tools/` | 验证打包结果用的小工具，见 [tools/README.md](tools/README.md) |
| `docs/sgcode-fork-plan.md` | 方案：原则、改动清单、更新流程、验证记录、待办 |
| `docs/brand-inventory.md` | 品牌字样清单和替换规则 |

## 原则

- 官方代码不改、不提交。所有改动都在本仓库里，靠脚本打上去
- 改官方文件的行为用补丁；新增源码文件放 `overlay/`
- 脚本做不了的需求，动手之前先讨论

完整说明见 [docs/sgcode-fork-plan.md](docs/sgcode-fork-plan.md)。

## 许可

ZCode 以 Apache-2.0 许可发布。本仓库的补丁包含它的代码片段，这些衍生部分同样按 Apache-2.0 提供，原许可声明见官方仓库的 `LICENSE` 和 `NOTICE.md`。
