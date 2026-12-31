**首次安装请下载 [Windows 完整包](https://github.com/xiaofuwill/SIGILS-Development/releases/download/v1.2.1-r1/SIGILS-Local-Windows-1.2.1-r1.zip)。已有 1.2.1 主控只需更换 [Web 包](https://github.com/xiaofuwill/SIGILS-Development/releases/download/v1.2.1-r1/SIGILS-Web-Windows-1.2.1-r1.zip)。**

R1 修正了网页首次连接时使用的端口和页面版本标识。网页入口为 `http://127.0.0.1:8388/`，中继为 `ws://127.0.0.1:3286`。三个 CC 附件与 1.2.1 原件一致。

- 短暂掉线后主控会自动复查。回执不明时，可在网页核对实物、确认恢复或取消，旧运输不会重发。
- 保留单组 65,536 格和全厂 131,072 格限制。超限会解释原因并撤销本次编辑，已有线路继续运行。
- Windows 10/11 需要 Node.js 24 LTS。请先停运并备份，首次试用请用新 CC。默认仅供本机使用。

| 用途 | 选择一个下载 | 内容或用法 |
|---|---|---|
| 第一次安装 | [Windows 完整包](https://github.com/xiaofuwill/SIGILS-Development/releases/download/v1.2.1-r1/SIGILS-Local-Windows-1.2.1-r1.zip) | 含网页、中继、CC 主控、安装器和配置说明。只需这一份 |
| 已有 1.2.1 主控 | [仅更新 Web](https://github.com/xiaofuwill/SIGILS-Development/releases/download/v1.2.1-r1/SIGILS-Web-Windows-1.2.1-r1.zip) | 使用 R1 的启动器和网页，保留原 CC |
| 单独准备游戏电脑 | [CC 客户端](https://github.com/xiaofuwill/SIGILS-Development/releases/download/v1.2.1-r1/SIGILS-CC-Client-1.2.1.zip) | 含主控源码、配置示例和安装说明 |
| 在新电脑上分三件复制 | [CC 三文件包](https://github.com/xiaofuwill/SIGILS-Development/releases/download/v1.2.1-r1/SIGILS-CC-Local-1.2.1.zip) | 解压后复制三件文件，运行 `sigils-local-packager unpack` |
| 直接复制一个文件 | [CC 单文件](https://github.com/xiaofuwill/SIGILS-Development/releases/download/v1.2.1-r1/sigils-local-1.2.1.lua) | 放到 CC 根目录，改名为 `sigils-local.lua` 后运行 `sigils-local` |

[安装与源码](https://github.com/xiaofuwill/SIGILS-Development/tree/v1.2.1-r1/versions/Local-1.2.1) · [SHA-256 清单](https://github.com/xiaofuwill/SIGILS-Development/blob/v1.2.1-r1/versions/Local-1.2.1/SHA256SUMS.txt) · [开发记录](https://github.com/xiaofuwill/SIGILS-Development/blob/v1.2.1-r1/docs/DEVELOPMENT.md) · [GPL-3.0](https://github.com/xiaofuwill/SIGILS-Development/blob/v1.2.1-r1/LICENSE) · [来源与许可](https://github.com/xiaofuwill/SIGILS-Development/blob/v1.2.1-r1/NOTICE.md)

离线复验覆盖 87 项安装检查、60 个 Lua 文件编译、十项网页资源和 V2 中继。Chrome 使用模拟主控验证首次连接、容量提示和复核流程。本轮未做真实工厂运行测试。
