# 辅助工具

验证打包结果时用的小工具。它们不参与打包，打包只需要仓库根目录的几个脚本。

| 文件 | 用途 |
| --- | --- |
| `cdp-inspect.mjs` | 启动一个打包好的程序，通过调试接口读页面：报告登录首屏、新用户引导、营销弹窗有没有出现，并截图 |
| `capture-window.ps1` | 启动程序，等启动画面过去后截取窗口 |
| `repair-registry.ps1` | 把 `zcode://` 协议和文件夹、驱动器右键菜单的注册改回安装版 |
| `research/` | 生成 [brand-inventory.md](../docs/brand-inventory.md) 时用的扫描脚本。官方更新后可以重跑 |

## 只对有独立身份的测试版使用

和安装版身份相同的构建不能拿来启动：要么直接交给已经在运行的安装版，要么把系统里的协议注册改成它自己的路径。

先打一个独立的测试版，再用工具：

```text
node build.mjs --dir --name 测试名
node tools/cdp-inspect.mjs <官方代码目录>/packages/desktop/dist-test/win-unpacked/测试名.exe 9333 截图.png
```

## 测试版启动过之后

测试版启动时会把 `zcode://` 协议和右键菜单的注册改成它自己的路径，影响安装版的登录回调。验证完运行一次：

```powershell
powershell -ExecutionPolicy Bypass -File tools\repair-registry.ps1
```

然后删除测试版（官方代码目录的 `packages/desktop/dist-test/`）、用户目录下的 `测试名\` 和 `%APPDATA%\测试名`。构建产物里留下的是测试身份，下次正式打包前要重新构建，`node build.mjs` 会自动处理。

## 不会做的事

这些工具都不模拟鼠标键盘。点击可能落到别的窗口上。要关掉一个弹窗或读页面内容，用 `cdp-inspect.mjs` 的调试接口。
