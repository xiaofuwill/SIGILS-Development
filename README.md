# SIGILS · Minecraft 工厂物流

用浏览器连接仓库、机器和管道，设置物品、流体与包裹的运输规则。游戏里的 CC:Tweaked 电脑执行搬运，网页通过 WebSocket 中继同步配置和库存。

**[下载 Windows 本地版 1.2.1 R1](https://github.com/xiaofuwill/SIGILS-Development/releases/download/v1.2.1-r1/SIGILS-Local-Windows-1.2.1-r1.zip)** · [安装与升级](versions/Local-1.2.1/README.md) · [全部下载](https://github.com/xiaofuwill/SIGILS-Development/releases) · [开发记录](docs/DEVELOPMENT.md) · [版本目录](versions/README.md)

## 快速开始

1. 准备 Windows 10/11 和 Node.js 24 LTS。解压完整包，双击 `Start-SIGILS.cmd`，打开 `http://127.0.0.1:8388/`。
2. 备份世界，按 [CC 安装说明](versions/Local-1.2.1/README.md)配置一台新游戏电脑。网页和主控都连到 `ws://127.0.0.1:3286`。
3. 在 CC 运行 `check-sigils`，收到 `PONG` 后运行 `sigils`。按 `E`，在网页输入四位字母。先用两个测试箱核实出入库。

R1 修复首次连接时的默认端口，并更新页面版本标识。已有 1.2.1 主控的用户只需[更新网页和中继](https://github.com/xiaofuwill/SIGILS-Development/releases/download/v1.2.1-r1/SIGILS-Web-Windows-1.2.1-r1.zip)。安装与复核流程已做离线回归，真实工厂运行情况见[各轮实测范围](docs/DEVELOPMENT.md)。

## 按用途选择

| 目标 | 入口 |
|---|---|
| 只给游戏电脑装主控 | [CC 单文件](https://github.com/xiaofuwill/SIGILS-Development/releases/download/v1.2.1-r1/sigils-local-1.2.1.lua) · [三文件部署包](https://github.com/xiaofuwill/SIGILS-Development/releases/download/v1.2.1-r1/SIGILS-CC-Local-1.2.1.zip) · [安装说明](versions/Local-1.2.1/CC-README.txt) · [SHA-256](versions/Local-1.2.1/SHA256SUMS.txt) |
| 先看看手机界面 | [M10.2 离线体验](versions/M10.2/README.md)，下载 HTML 后用浏览器打开，使用模拟数据 |
| 修改本地版 | [CC 主控](versions/Local-1.2.1/.sigils/sigils.lua) · [中继和网页](versions/Local-1.2.1/Web/) · [网页差异](versions/Local-1.2.1/web-delta.mjs) · [回归测试](versions/Local-1.2.1/tests/) |
| 开发编辑器或复现联调 | [M8.5 界面预览](versions/M8.5/README.md) · [M8.6 编辑器与 V2 中继](versions/M8.6/README.md) · [M8.7 R2 主控](versions/M8.7-R2/README.md) |
| 追溯历史 | [更新记录](CHANGELOG.md) · [版本与兼容性](docs/VERSIONS.md) · [已知限制](docs/LIMITATIONS.md) · [早期快照](early/README.md) · [归档范围](docs/WORKSPACE-STRUCTURE.md) |

## 运输安全

- 设备暂时掉线时，主控自动复查受影响的线路。遇到无法确认的运输回执，先核对实物，再从网页异常中心确认恢复或取消。复核期间全厂暂停，主控不会重发旧运输。
- 单组最多 65,536 格，全厂最多 131,072 格。空槽也占用额度。超限时网页显示剩余额度和超出量，本次编辑不保存，已有线路继续运行。

## 历史画面

| [![M7.6 物流监控画面](versions/M7.6-R2/04-真机214/monitor.png)](versions/M7.6-R2/04-真机214/monitor.png) | [![M8.4 ATLAS 10X 工业园鸟瞰示意图](versions/M8.4/04-十倍厂交付/01-ATLAS鸟瞰.png)](versions/M8.4/04-十倍厂交付/01-ATLAS鸟瞰.png) |
|---|---|
| M7.6 R2 · 214 实机物流监控 | M8.4 · ATLAS 10X 试验厂布局示意 |

## 版本速查

| 版本 | 主要变化 | 验证范围 | 下载 |
|---|---|---|---|
| [Local 1.2.1 R1](versions/Local-1.2.1/README.md) | 隔离复核、容量提示、首次连接修正 | Lua、安装器与 Chrome 模拟主控 | [v1.2.1-r1](https://github.com/xiaofuwill/SIGILS-Development/releases/tag/v1.2.1-r1) |
| [M10.2](versions/M10.2/README.md) | 手机只读界面、通行密钥 | 虚拟设备与合成数据 | [离线体验](versions/M10.2/SIGILS-M10-离线体验.html) |
| [M9 至 M10.3](docs/DEVELOPMENT.md) | 私有联调、监控与恢复 | 各阶段范围见开发记录 | 仅公开接入与验收摘要 |
| [M8.7 R2](versions/M8.7-R2/README.md) | 路线切换后旧读数失效 | 游戏副本临时补测 | 主控源码 |
| [M8.6](versions/M8.6/README.md) | 大图操作与断线同步 | 历史 693 项测试、11 组浏览器回归 | 源码 |
| [M8.5](versions/M8.5/README.md) | 库存摘要、触屏和分配监控 | 历史 676 项测试 | 源码 |
| [M8.4](versions/M8.4/README.md) | 调度公平、运输核账、过滤与连接修订 | B17.13 离线冻结，修订前有 ATLAS 实测 | [v8.4](https://github.com/xiaofuwill/SIGILS-Development/releases/tag/v8.4) |
| [M8.3](versions/M8.3/README.md) | 单管规则表、组矩阵、监控 | 隔离验收，仅源码 | [v8.3](https://github.com/xiaofuwill/SIGILS-Development/releases/tag/v8.3) |
| [M8.2](versions/M8.2/README.md) | 分配组、五种策略、共享限额 | 虚拟工厂，仅源码 | [v8.2](https://github.com/xiaofuwill/SIGILS-Development/releases/tag/v8.2) |
| [M8.1](versions/M8.1/README.md) | 多选排版、区域、管道配置复制 | 虚拟工厂，仅源码 | [v8.1](https://github.com/xiaofuwill/SIGILS-Development/releases/tag/v8.1) |
| [M8.0 R1](versions/M8.0-R1/README.md) | 智能补货、来源保留、独立间隔 | 离线 Lab | [v8.0-r1](https://github.com/xiaofuwill/SIGILS-Development/releases/tag/v8.0-r1) |
| [M7.6 R2](versions/M7.6-R2/README.md) | 库存摘要、管道统计 | 214 实机部署 | [v7.6-r2](https://github.com/xiaofuwill/SIGILS-Development/releases/tag/v7.6-r2) |
| [M7.5 R1](versions/M7.5-R1/README.md) | V2 存档、快照与分片 | 214 三保险库专项 | [v7.5-r1](https://github.com/xiaofuwill/SIGILS-Development/releases/tag/v7.5-r1) |
| [M7.4 R5](versions/M7.4-R5/README.md) | 管道控制、HBF 打包机、整机拖拆 | 213 部分实测，大回执问题未解 | [v7.4-r5](https://github.com/xiaofuwill/SIGILS-Development/releases/tag/v7.4-r5) |
| [M7.3 Lab](versions/M7.3-Lab/README.md) | 虚拟工厂、画布导航、过滤规则 | 阶段归档 | [v7.3-lab-r3](https://github.com/xiaofuwill/SIGILS-Development/releases/tag/v7.3-lab-r3) |

[早期归档](early/README.md)另含 17 组开发快照和交接资料，覆盖 CC v3 至 v4.3、Web 编辑器 M0 至 M7-UTF8。原始文件见 [early/originals](early/originals/)。

<details>
<summary>复验 M8.4 历史冻结版</summary>

使用 Node.js 24.16.0 和 npm 11.13.0 验证。进入仓库根目录后运行以下命令，保留整个 M8.4 目录以便测试读取[合成样例](versions/M8.4/07-实机验收/P2/README.md)。

```sh
cd versions/M8.4/02-源码/SIGILS-Web
npm ci
npm run typecheck
npm test
npm run build:web
```

归档复验通过 **602 项 Web 测试**，58 个 Lua 文件重建一致，260 项过滤检查全部通过。需要复核 CC 或验证原始 ZIP 时，见 [M8.4 复验说明](versions/M8.4/08-冻结交付/复验说明.md)。

</details>

<details>
<summary>在 Windows 体验 M7.6 R2 虚拟工厂</summary>

1. 下载 [M7.6 R2 部署包](https://github.com/xiaofuwill/SIGILS-Development/releases/download/v7.6-r2/sigils-M7.6-deploy-20261217-r2.zip)，完整解压到新目录。
2. 按[部署说明](versions/M7.6-R2/01-部署/README.md)准备 Node.js 24.16、Python 3.13 和带有 lua54 的 lupa 2.8。
3. 双击 `Start-Lab.cmd`，打开 <http://127.0.0.1:8209/>。控制器端口为 3209，会话为 `LABX`。

[管道配置示例 · M7.4](versions/M7.4-R5/R5-pipes.png) · [智能补货示例 · M8.0](versions/M8.0-R1/M8.0-智能物流.png)

</details>

## 使用边界与来源

- 每个版本的网页、中继、CC 程序应成套使用。更换版本前先停运、核账、备份。开发与试验记录仅适用于相应环境，未验证公网或无人值守运行。详见[兼容性](docs/VERSIONS.md)和[已知限制](docs/LIMITATIONS.md)。
- 本项目基于 [fechan/SIGILS](https://github.com/fechan/SIGILS)（Shack Industries Graphical Item Logistics Software）二次开发。作者在上游 Lua 控制器基础上持续迭代，自行开发 Web 编辑器与中继。开发、迭代和文档整理使用了 AI 辅助。本项目与上游无官方关联或背书。
- 按 [GNU GPL v3.0](LICENSE) 发布，按现状提供，不附担保。再分发请保留[来源与许可声明](NOTICE.md)、标明修改并提供对应源码。感谢 fechan、SIGILS 贡献者和 CC:Tweaked 社区。
