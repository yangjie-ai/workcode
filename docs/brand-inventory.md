# 品牌信息清单

- 日期：2026-11-25，11-30 随仓库结构调整更新了路径（第 8 节为实际执行结果）
- 基线：官方 v4.0.0（提交 `a4b44451`）
- 用途：配合 [sgcode-fork-plan.md](sgcode-fork-plan.md) 第 10 节。这是「第一步：把所有显示品牌信息的地方找出来」的结果
- 方法：关键词扫描 7804 个文件，再对抽样结果人工归类。数字是量级参考，不是精确计数

## 1. 总览

| 词项 | 界面语言包 | 代码里的字符串 | 文本文件 | 注释 | 涉及文件 |
| --- | --- | --- | --- | --- | --- |
| ZCode | 715 | 642 | 310 | 21 | 353 |
| zcode（小写） | 131 | 698 | 76 | 56 | 226 |
| BigModel | 170 | 331 | 98 | 7 | 130 |
| GLM | 25 | 104 | 170 | 4 | 33 |
| zai（小写） | 0 | 152 | 11 | 4 | 72 |
| Z.ai | 59 | 30 | 28 | 0 | 35 |
| zhipu / Zhipu | 9 | 71 | 15 | 0 | 43 |
| 智谱 | 4 | 0 | 0 | 0 | 1 |
| ChatGLM | 0 | 0 | 6 | 0 | 2 |
| CodeGeeX | 0 | 2 | 5 | 0 | 3 |

「文本文件」指文档、配置、技能说明这类文件。语言包里 ZCode 的 715 处按语言分：英文 153、中文 151、日、韩、俄各 137。

## 2. 给人看的品牌信息

这一类是用户在界面上、对话里、系统里实际能看到的。

### 2.1 应用自身的品牌 ZCode

| 位置 | 数量 | 例子 | 打包后落在 |
| --- | --- | --- | --- |
| 界面语言包（5 种语言） | 715 | 「欢迎来到 ZCode」「正在启动 ZCode」「关于 ZCode」「向 ZCode 提问…」 | `out/renderer` |
| Agent 的身份和提示词 | 约 10 条，但是最显眼的一类 | `You are ZCode, an interactive agent`、`You are ZCode Explore…`、`You are an agent for ZCode CLI` | `bundled-agents/…/glm/zcode.cjs` |
| 桌面主进程的菜单、对话框、通知 | 78 | 托盘提示「ZCode」、「打开 ZCode」、Finder 的「在 ZCode 中打开」、升级提示「需要升级 ZCode 后继续使用」、沙箱权限提示 | `out/main` |
| 界面里没走语言包的硬编码文案 | 约 40 | 输入框模型标签 `ZAI - <模型名>`、无障碍标签「ZCode」 | `out/renderer` |
| 页面标题和窗口 | 4 | 窗口标题 `ZCode`、`ZCode Plugin Sandbox`、`ZCode Computer Use`、窗口标题前缀 `ZCode - ` | `out/renderer`、`out/main` |
| Host 侧会显示出来的消息 | 少量 | 多数是日志，用户看不到 | `out/host` |
| 内置技能说明里提到 ZCode | 约 70 | 「只在 ZCode 桌面端本地工作区可用」 | `bundled-agents` |

Agent 的身份定义在这个文件：`apps/zcode-cli/packages/core/src/context/sections/cli-prefix.ts:8`。Agent 在对话里自称 ZCode，就是从这来的。

### 2.2 ZCode 的子品牌名

统一替换 `ZCode` 后，这些会跟着变成 SGCode 开头。其中几个名字指的是智谱提供的真实服务，换了名字会和实际服务对不上，需要单独决定。

| 子品牌 | 出现在 | 指的是什么 | 备注 |
| --- | --- | --- | --- |
| ZCode Agent | 设置页多处、反馈平台的框架标签 | 内置的 Agent | 换名没有副作用 |
| ZCode Server | 远程设备管理、安装进度 | 装在远程设备上的服务端 | 服务端是从智谱 CDN 下载的官方构建 |
| ZCode MCP | 侧栏额度、聊天额度提示 | 智谱提供的官方 MCP 服务，按套餐计额度 | 是智谱的服务名 |
| ZCode Sites | 站点部署技能 | 智谱的站点托管服务 | 是智谱的服务名 |
| ZCode Guide | 官方插件显示名 | 官方使用指引插件 | 内容讲的是 ZCode 这个产品 |
| ZCode Computer Use | macOS 权限弹窗、面板标题、系统设置里 | 电脑操作的辅助程序 | Windows 上也会在面板标题里出现 |
| ZCode Checkpoint | Git 提交信息前缀 | 自动保存的检查点 | 会出现在用户的 Git 历史里 |
| ZCode Headless Chromium | 浏览器标识 | 内置浏览器上报的名字 | 网站能看到这个浏览器名 |
| ZCode Dev | 开发模式的应用名 | 仅开发时 | 打包后不出现 |

### 2.3 厂商品牌：Z.ai、BigModel、智谱

绝大多数是作为「模型供应商的名字」出现的。Z.ai 和 BigModel 是真实的供应商，登录以后套餐模型还要用，所以这些名字应该保留。

中文语言包里含 Z.ai、BigModel、智谱的文案一共 20 条，分布如下：

| 位置 | 中文条数 | 例子 | 建议 |
| --- | --- | --- | --- |
| 模型供应商设置页 | 13 | 模板「Z.ai Coding Plan」「Z.ai API」「BigModel Coding Plan」；分组标题「智谱」；预设标题「智谱」 | 保留 |
| 登录页按钮 | 2 | 「连接 Z.ai 继续使用」「连接 BigModel 继续使用」 | 保留 |
| API Key 页的供应商名 | 2 | 「Z.ai」「BigModel」 | 保留 |
| 用量页的提示 | 2 | 「未找到可查询额度的 Z.ai / BigModel 编程套餐账号」 | 保留，套餐界面会隐藏 |
| 登录页版权行 | 1 | 「© 2026 北京智谱华章科技股份有限公司」 | 见下文 |

另有几条硬编码在代码里、不走语言包：用量面板的名称「BigModel - Coding Plan」「Z.ai Coding Plan」，以及支付协议相关的文案。这些跟着套餐界面一起隐藏。

不属于供应商名称、需要单独决定的只有 3 处：

- **登录页脚注的版权行**：`© 2026 北京智谱华章科技股份有限公司`（`login.copyright`）。这是代码版权归属，原代码是智谱以 Apache-2.0 协议开源的。建议保留，或在其后另加一行自己的声明，不要直接替换掉
- **供应商名称输入框的示例占位符**：`如：智谱 GLM`
- **输入框模型标签的硬编码写法**：`ZAI - <模型名>`，在 `packages/ui/src/v4/composer/V4ComposerToolbar.tsx:339`。扫描规则原本只匹配 `Z.ai`，这个写法要单独加规则才能覆盖到

另有一个拼写变体：登录页描述 `登录 Z.AI，开始使用 ZCode`，中间是全大写的 `Z.AI`，每种语言 1 条。

### 2.4 生成的文档里带着厂商名字

内置的文档技能要求把生成文件的作者写成厂商：

- PDF：`author='Z.ai', creator='Z.ai'`
- Word：`Document('unpacked', author="Z.ai", …)`
- Excel：`wb.properties.creator = "Z.ai"`

用户用这些技能生成的文件，属性里的作者会是 `Z.ai`。这是用户能看到的地方，需要决定是否改成 SGCode 或留空。

### 2.5 图标和图形

| 资源 | 位置 | 说明 |
| --- | --- | --- |
| 应用图标 | `packages/desktop/build/icon.ico`、`icon.icns`、`icon.png`、`icon_installer.*` | 安装包、程序、卸载程序的图标。其中 `icon.png` 还会被放进安装目录，运行时给窗口、关于页、电脑控制权限弹窗用 |
| Windows 窗口图标 | `packages/desktop/build/icon_windows.png` | 运行时从安装目录读取 |
| 托盘图标 | `packages/desktop/build/tray_icon.ico` | 运行时从安装目录读取（`packages/desktop/src/main/desktopTray.ts:24`） |
| 各尺寸图标 | `packages/desktop/build/icons/`（9 个尺寸） | 代码里没找到直接引用，用途实施时确认 |
| 安装包背景 | `packages/desktop/build/dmg_background*.png` | 仅 macOS 安装包 |
| 启动画面和标题栏的 Logo | `packages/ui/src/root/RootStartupLoading.tsx:62` | 内嵌在代码里的 SVG 图形，不是图片文件 |
| 空对话页的 Logo | `packages/ui/src/assets/Z.svg` | 图片文件 |
| GLM 图标 | `packages/ui/src/assets/cli-icons/icon-glm*.png`（3 个） | 界面里表示 GLM 模型的图标 |
| 安卓应用图标 | `packages/android/app/src/main/res/mipmap-*/` | 仅安卓 |

供应商图标（`logo-zai.svg`、`logo-bigmodel.svg`、`model-provider-zai*.png` 等）是供应商的标识，保留。

图标文件是上游仓库里的二进制文件。窗口和托盘图标不走打包参数，是运行时直接读文件。所以建议由套用脚本在套用时用我们的文件覆盖这几张图，还原时恢复，和补丁走同一套流程。内嵌在代码里的那个 Logo 是 SVG 路径，只能靠补丁来换。换图标需要先有自己的图标设计。

### 2.6 程序元信息和安装包

| 位置 | 内容 |
| --- | --- |
| `packages/desktop/package.json` | `productName: ZCode`、`description: ZCode Desktop App`、`author: ZCode` |
| 根目录 `package.json` | `name: zcode` |
| 打包配置的元数据 | 主页 `https://zcode.z.ai`、作者名 `ZCode`、邮箱 `dev@zcode.z.ai` |
| 安装包脚本 `installer.nsh` | 安装日志前缀 `ZCode:`、几个错误弹窗文案、检测到 `.zcode` 数据目录时的提示 |
| Windows 发布者名称 | `北京智谱华章科技股份有限公司`，来自代码签名证书。我们的包不签名，不涉及 |

产品名、描述、作者这些可以走打包参数覆盖。安装包脚本里的文案要改的话，需要生成一份替换后的脚本并通过打包参数指定。

### 2.7 推广和分享文案

- 领取套餐的分享文案、高速卡的分享文案里带着官方下载地址 `https://zcode.z.ai`。这些功能入口在方案里会隐藏
- OpenRouter 归属标识 `X-OpenRouter-Title: ZCode`，按规则会被换成 SGCode

## 3. 技术标识符：不改

这些是代码靠它们互相找到对方的，改了程序会坏。

| 类别 | 例子 | 数量 |
| --- | --- | --- |
| 小写 zcode | 协议 `zcode://`、目录 `~/.zcode`、文件 `zcode.json`、包名 `@zcode/*`、环境变量 `ZCODE_*`、命令 `zcode` | 语言包里的 131 处几乎全是文案键名，如 `zcode.error.xxx` |
| 接入类型和供应商 ID | `zhipu-account`、`zhipu-coding-plan-api-key`、`builtin:zai`、`account:bigmodel-start-plan` | zhipu 的 71 处里有 60 处是 `zhipu-account` |
| 凭据键名 | `oauth:zai:access_token`、`oauth:bigmodel:access_token` | zai 小写的 152 处里有 130 处在一个文件里 |
| 服务标识 | `com.zhipu.zcode.server` | 2 处 |
| 模型名 | `GLM-5.3`、`GLM-5.3-Flash`、`GLM-5-Turbo`、`codegeex-4` | 配置文件里 152 处，接口调用要用 |
| 域名 | `zcode.z.ai`、`cdn-zcode.z.ai`、`api.z.ai`、`open.bigmodel.cn`、`bigmodel.cn`、`z.ai`、`chat.z.ai`、`cdn.codegeex.cn`、`z-cdn.chatglm.cn`、`zhipu-ai.feishu.cn` | 见下表 |
| 发往服务端的客户端标识 | `User-Agent: ZCode/<版本>`、请求头名 `X-ZCode-App-Version`、`bigmodel-organization`、`bigmodel-project` | 之前已定为保持原样 |
| 应用标识 | `dev.zcode.app` | 方案里由打包配置覆盖成我们自己的 |

域名按被引用的文件数：

| 域名 | 文件数 | 用途 |
| --- | --- | --- |
| `zcode.z.ai` | 17 | 产品服务端点，登录、配置下发、更新检查 |
| `cdn-zcode.z.ai` | 8 | 资源下载 |
| `api.z.ai` | 6 | Z.ai 业务接口 |
| `open.bigmodel.cn` | 5 | BigModel 业务接口 |
| `z.ai`、`bigmodel.cn`、`chat.z.ai` | 各 3 到 4 | 登录和账号页面 |
| `cdn.codegeex.cn` | 1 | 更新包下载地址 |
| `z-cdn.chatglm.cn` | 2 个文件 | 文档技能用的字体下载 |
| `zhipu-ai.feishu.cn` | 1 | 反馈表单 |

## 4. 文档、技能说明和注释

这一类不打进界面，或者只给 Agent 看。

| 位置 | 数量 | 说明 |
| --- | --- | --- |
| 仓库内的技能文档 `.agents/skills/` | 62 个文件，101 处 | 多数是文件头的 `Modified by ZCode:` |
| 内置插件的技能说明 | 约 70 处 | 会打进安装包，Agent 会读到。其中一部分会被 Agent 复述给用户，已计入 2.1 |
| 源码注释 | 约 90 处 | 不影响运行 |
| 根目录 README 等文档 | 53 处 | 不打进安装包 |
| 技能自带的许可文件 | `Copyright (c) 2026 Z.ai` | 法律声明，不应改 |

## 5. 没有覆盖到的地方

- 扫描按「字符串里出现关键词」统计。拼接出来的品牌名（比如 `"Z" + "Code"`）扫不到，目前没发现这种写法
- 模板字符串跨多行的只统计了单行的部分
- 图片里画的文字（比如 `dmg_background.png`、推广图）没法扫描
- Web 端、安卓端、独立命令行版只统计了数量，没有逐项看。方案里的品牌替换只覆盖桌面包
- 界面语言包里含 `ZCode` 的 145 条中文文案已按功能区域全部看过；代码字符串那 642 处只看了出现最多的那些，其余按文件归了类，没有逐条读

## 6. 对应到方案里的处理方式

| 类别 | 处理方式 |
| --- | --- |
| 界面文案、Agent 提示词、菜单和对话框里的 ZCode | 编译后替换字符串，自动覆盖 |
| 产品名、程序名、描述、作者 | 打包配置覆盖 |
| 应用图标、窗口图标、托盘图标 | 套用脚本用我们的图片文件覆盖，还原时恢复 |
| 内嵌在代码里的 Logo | 补丁 |
| 安装包脚本里的文案 | 生成替换后的脚本并通过打包参数指定，或补丁。数量很少，实施时定 |
| 技术标识符、域名、服务端标识 | 不改 |
| 厂商品牌作为供应商名称 | 不改 |

## 7. 需要你决定的点

1. **登录页的版权行**（已处理）：按确认结果，中英文两条版权行已在 `product.json` 的 `removeExact` 中清空（见 8.1、8.3 节）；如需改为保留原版权行或追加自定义声明，再调整规则即可
2. **生成文档的作者属性**默认写 `Z.ai`，是否改成别的
3. **ZCode MCP、ZCode Sites、ZCode Server** 这三个名字指的是智谱的真实服务。跟着替换成 SGCode，还是保留原名，还是把这些入口隐藏
4. **ZCode Guide** 插件的内容讲的是 ZCode 这个产品。保留、替换名字，还是隐藏
5. **ZCode Checkpoint** 会写进用户的 Git 提交历史。是否换成 SGCode Checkpoint
6. **应用图标和内嵌 Logo** 是否现在就换。换的话需要图标文件
7. **示例占位符**「如：智谱 GLM」是否保留

## 8. 第一次实际替换的结果（2026-11-25）

脚本 `postbuild.mjs` 已实现并在真实构建产物上执行过。规则在 `product.json`，回归用例在 `postbuild.test.mjs`（21 个，全部通过）。

### 8.1 数字

| 项目 | 结果 |
| --- | --- |
| 扫描文件 | 6802（另有 2709 个映射文件和许可文件按规则跳过） |
| 改动文件 | 130：纯文本 63、JS 35、JSON 29、HTML 3 |
| 替换品牌词 | 1517 处 |
| 清空整条文案 | 2 条：中英文两条版权行 |
| 保留不动 | 31 处，共 14 种字符串 |
| 校验不通过 | 0 |
| 代码位置的品牌词 | 2 处，在正则表达式里，不碰 |

替换后再跑一遍审计，可改项为 0，说明重复执行不会重复替换。

### 8.2 人工过目时拦下的保留项

这些从字面上看是品牌词，实际是程序依赖的标识。换掉会导致功能故障或与外部对不上。

| 字符串 | 是什么 |
| --- | --- |
| `X-ZCode-App-Version`、`X-ZCode-Agent`、`X-ZCode-Official-Endpoint-Error` | HTTP 请求头名 |
| `User-Agent: ZCode/<版本>`、`ZCode-WebFetch/0.1 (…)`、`ZCode-Plugin-Installer` | 发给网站和服务端的客户端标识 |
| `;ZCode;` | 会话分享请求 ID `0081;时间戳;ZCode;UUID` 的固定一段 |
| `ZCode Protocol/1` | RPC 载荷里的协议版本标识 |
| `ZCode.OpenInZCode` | Windows 资源管理器右键菜单的注册表键名。换了会多出一条重复菜单，卸载时清理不掉旧的 |
| `Open in ZCode.workflow`、`ZCode Computer Use.app`、`ZCode Computer Use Dev.app` | macOS 上的文件名 |
| `scripts/libreoffice-profile/user/basic/Standard/ZCode.xba` | 文档插件依赖的宏文件路径 |

### 8.3 英文版权行需要单独处理

英文的版权行是 `© 2026 ZCode All rights reserved.`。如果只做品牌替换，它会变成 `© 2026 SGCode All rights reserved.`，等于替定制版声明了一个不属于它的版权。日、韩、俄三种语言没有这条文案，会回落到英文。所以两条版权行都在品牌替换之前清空。

### 8.4 脚本不处理的文件类型

| 类型 | 品牌词 | 是什么 | 结论 |
| --- | --- | --- | --- |
| `.css` | 34 | 内置中文字体的字体族名 `ZCode Han JP`、`ZCode Han SC` | 样式表内部的标识，不显示，不动 |
| `.py` | 8 | 文档插件的 LibreOffice 宏库名和宏文件路径 | 技术标识，不动 |
| `.xba`、`.xlb` | 8 | LibreOffice 宏定义文件 | 同上 |
| `.sh`、`.ts` | 4 | 注释 | 不影响运行 |

### 8.5 脚本管不到的地方：云端下发的内容

首次启动时的「全新登场」功能介绍弹窗，内容不在安装包里。它是运行时从云端下载的 HTML 内容包，缓存在数据目录的 `v2/cache/content-bundles/` 下。其中一张横幅上印着 `ZCODE 4.0`，副标题是「GLM-5.4 官方智能体运行环境」。

这类内容在打包时不存在的，编译后处理碰不到。弹窗文案「全新登场」在源码和构建产物里都搜不到，可以确认它完全来自云端。

后续处理（2026-11-26）：这套内容属于官方的营销触达系统（`packages/ui/src/components/marketing-touch/`）。补丁 P-02 在它的运行时创建处直接返回，不再向服务端请求营销内容，所以这个弹窗和横幅都不会再出现。详见 [sgcode-fork-plan.md](sgcode-fork-plan.md) 的第 9 节。

### 8.6 运行验证

- 打包成功，产物 `packages/desktop/dist/SGCode-4.0.0-win-x64.exe`
- Agent 主程序替换后能正常运行，`--version` 输出 `0.18.0`
- 安装包内确认：窗口标题、欢迎语、Agent 身份都是 SGCode，`© 2026` 为 0 处
- 启动测试实例：窗口标题为 `SGCode`，界面能加载到首启弹窗
- **没有验证到的**：登录页本身的截图。弹窗挡在前面，没能关掉

### 8.7 上游本来就有的启动警告

启动日志里有 `invalid host response message` 和 `Windows bundled runtime missing providers` 两条警告。官方未修改的 ZCode 当天的日志里也有同样的记录，所以它们不是替换造成的。
