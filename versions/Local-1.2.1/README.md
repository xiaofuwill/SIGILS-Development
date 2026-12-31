# SIGILS Local 1.2.1 R1 · Windows 本地版

[项目首页](../../README.md) · [开发记录](../../docs/DEVELOPMENT.md) · [全部版本](../README.md)

在网页里配置 Minecraft 工厂，游戏内的 CC:Tweaked 主控负责搬运和记账。R1 修复首次打开网页时误用测试端口的问题，同时更新页面版本标识。**已有 1.2.1 主控只需换 Web。** 旧网页如果记住了自定义地址，请在连接设置中核对 `ws://127.0.0.1:3286`。

| 用途 | 选择一个下载 | 内容或用法 |
|---|---|---|
| 第一次安装 | [Windows 完整包](https://github.com/xiaofuwill/SIGILS-Development/releases/download/v1.2.1-r1/SIGILS-Local-Windows-1.2.1-r1.zip) | 含网页、中继、CC 主控、安装器和配置说明。只需这一份 |
| 已有 1.2.1 主控 | [仅更新 Web](https://github.com/xiaofuwill/SIGILS-Development/releases/download/v1.2.1-r1/SIGILS-Web-Windows-1.2.1-r1.zip) | 使用 R1 的启动器和网页，保留原 CC |
| 单独准备游戏电脑 | [CC 客户端](https://github.com/xiaofuwill/SIGILS-Development/releases/download/v1.2.1-r1/SIGILS-CC-Client-1.2.1.zip) | 含主控源码、配置示例和安装说明 |
| 在新电脑上分三件复制 | [CC 三文件包](https://github.com/xiaofuwill/SIGILS-Development/releases/download/v1.2.1-r1/SIGILS-CC-Local-1.2.1.zip) | 解压后复制三件文件，运行 `sigils-local-packager unpack` |
| 直接复制一个文件 | [CC 单文件](https://github.com/xiaofuwill/SIGILS-Development/releases/download/v1.2.1-r1/sigils-local-1.2.1.lua) | 放到 CC 根目录，改名为 `sigils-local.lua` 后运行 `sigils-local` |

[发布页](https://github.com/xiaofuwill/SIGILS-Development/releases/tag/v1.2.1-r1) · [五个文件的 SHA-256](SHA256SUMS.txt) · [完整 CC 安装说明](CC-README.txt) · [Web 与局域网说明](Web/README.txt)

## 第一次运行

适用于 Windows 10/11、Node.js 24 LTS。配置示例按 Minecraft Java 1.20.1 与 CC:Tweaked 1.120.2 编写。下列步骤假设 Minecraft 服务端和网页服务运行在同一台电脑。

1. 解压 Windows 完整包到新目录，双击 `Start-SIGILS.cmd`，保持窗口打开。浏览器访问 `http://127.0.0.1:8388/`。
2. 在新 CC 电脑输入 `id` 记下编号。正常保存并关闭世界或专服，备份世界和电脑目录。
3. 把 `CC-Client/CC/单文件部署包/sigils-local.lua` 放到 `<世界目录>/computercraft/computer/<编号>/`。单文件和三文件安装方式任选其一。保留已有的启动脚本。
4. 按[配置片段](http-rule.example.toml)核对世界目录下的 `serverconfig/computercraft-server.toml`。在现有 `[http]` 中启用 HTTP 和 WebSocket，只为 `127.0.0.1:3286` 增加精确规则，保留其余拒绝规则。这个许可对该世界的所有 CC 电脑生效。
5. 重开世界，在 CraftOS 依次运行 `cd /`、`sigils-local`、`check-sigils`。收到 `PONG` 后运行 `sigils`，按 `E`，在网页输入 CC 显示的四位字母。先用两个测试箱核实出入库。

一个会话限一名编辑者。再按 `E` 可结束编辑，物流会继续。按 `Q` 并等待退出才会停运。网页端口是 `8388`，主控和网页使用的中继端口是 `3286`。两者默认只监听本机。专服分机时先看 [Web 说明](Web/README.txt)，仅在可信内网使用。

## 升级与异常处理

- **1.0 或 1.1** 先按 `Q` 正常退出并备份，使用单文件升级。安装器只更新识别出的程序文件，保留配置、工厂和运输记录。混装、有异常记录或文件经过改写时先核对备份。不要直接覆盖旧工厂或其他实验版本。
- **设备短暂离线** 可等主控自动复查，或在网页异常中心点“立即复查”。只有设备上线且两次读数稳定才会解除相应隔离。
- **运输回执不明** 点“开始复核”会暂停全厂调度。核对实物与上次转运，再勾选并点“确认恢复”。主控会再次比对库存，旧运输不会重发。无法确认就点“取消复核”。库存变化、掉线或 90 秒超时都会保留隔离。硬停需核对记录和备份。
- **槽位上限** 单组 65,536，全厂 131,072，空槽也要参与加载、校验和保存。已有 69,480 格时再加 63,000 格会超出 1,408 格。网页解释原因，主控拒绝本次编辑或整批提交，已有线路继续运行。清空物品不会减少槽位。

## 源码和复验

[主控](.sigils/sigils.lua) · [恢复逻辑](.sigils/sigils/safety.lua) · [容量检查](.sigils/sigils/capacity.lua) · [中继与内嵌网页](Web/SIGILS-Local-Server.cjs) · [第三方声明](Web/NOTICE.txt) · [字体许可](Web/FONT-LICENSES.txt)

网页基于 [M8.6](../M8.6/README.md) 的非预览构建。[可编辑差异](web-delta.mjs)记录脚本、样式和页面标题的变更。`convert(path, bytes)` 将对应的 M8.6 资源转换为 R1，第三个参数传 `true` 可反向还原。路径取 `assets` 的键，输入输出都检查摘要。两种字体和五份字体许可沿用原文件。修改构建选项或依赖后需要重新生成差异。

在本目录运行。第一条仅在内存核对十项网页资源。第二条需要本地端口空闲。

```sh
node --test tests/site.test.mjs
node Web/SIGILS-Local-Server.cjs --self-test
```

主控和安装回退测试需要 Python 3.13 与含 `lupa.lua52` 的 lupa。脚本使用内嵌固定样本，不访问游戏存档。浏览器测试另需本机 Chrome 和可由 Node 解析的 `playwright-core` 1.66.1，使用 `8388/3286` 和模拟主控。

```sh
python -B tests/SIGILS-Local-1.2-QA.py
python -B tests/SIGILS-CC-Local-1.2.1-QA.py
node tests/browser.cjs
```

安装回归覆盖 87 项检查，单文件和三文件解出相同的 63 个文件，60 个 Lua 文件编译通过。R1 使用 Chrome 验证默认地址、超限提示和恢复操作。未重启真实游戏或在生产工厂执行恢复。详见[开发与验收记录](../../docs/DEVELOPMENT.md)。
