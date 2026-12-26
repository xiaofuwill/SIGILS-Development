# SIGILS · Minecraft 工厂物流

在浏览器里连接仓库、机器和管道，设置物品、流体与包裹的运输规则。游戏内的 CC:Tweaked 电脑负责执行，WebSocket 中继负责同步配置和监控数据。

[最新开发版](versions/M8.4/README.md) · [下载](https://github.com/xiaofuwill/SIGILS-Development/releases) · [版本与兼容性](docs/VERSIONS.md) · [更新记录](CHANGELOG.md) · [已知限制](docs/LIMITATIONS.md)

> **M8.4 · B17.13** 于 2026-12-25 完成离线冻结。修订版尚未部署到实机。ATLAS 一小时实机数据来自修订前的组合，[查看验收范围](versions/M8.4/07-实机验收/README.md)。

## 从这里开始

| 想做什么 | 推荐入口 |
|---|---|
| 阅读或继续开发 | [M8.4 开发指南](versions/M8.4/README.md) · [CC 主控](versions/M8.4/02-源码/CC/) · [Web 编辑器](versions/M8.4/02-源码/SIGILS-Web/apps/web/src/) · [中继](versions/M8.4/02-源码/SIGILS-Web/apps/server/src/) |
| 下载 M8.4 | [完整冻结包](https://github.com/xiaofuwill/SIGILS-Development/releases/download/v8.4/SIGILS-M8.4-freeze.zip) · [运行包](https://github.com/xiaofuwill/SIGILS-Development/releases/download/v8.4/SIGILS-M8.4-runtime.zip) · [SHA-256](versions/M8.4/08-冻结交付/SHA256SUMS) |
| 先在本机试用虚拟工厂 | [M8.0 R1 部署包](https://github.com/xiaofuwill/SIGILS-Development/releases/download/v8.0-r1/sigils-M8.0-deploy-20261218-r1.zip) · [智能补货示例](versions/M8.0-R1/01-部署/README.md) |
| 查找 214 电脑的历史部署 | [M7.6 R2](versions/M7.6-R2/README.md) · [部署说明](versions/M7.6-R2/01-部署/README.md) · [下载](https://github.com/xiaofuwill/SIGILS-Development/releases/tag/v7.6-r2) |
| 追溯旧版或核对证据 | [全部阶段](versions/README.md) · [早期快照](early/README.md) · [文件来源与归档范围](docs/WORKSPACE-STRUCTURE.md) |

| [![M7.6 物流监控画面](versions/M7.6-R2/04-真机214/monitor.png)](versions/M7.6-R2/04-真机214/monitor.png) | [![M8.4 ATLAS 10X 工业园鸟瞰示意图](versions/M8.4/04-十倍厂交付/01-ATLAS鸟瞰.png)](versions/M8.4/04-十倍厂交付/01-ATLAS鸟瞰.png) |
|---|---|
| M7.6 R2 · 214 实机物流监控 | M8.4 · ATLAS 10X 试验厂布局示意 |

## 本地开发 M8.4

使用 Node.js 24.16.0 和 npm 11.13.0 验证。进入仓库根目录后运行以下命令，保留整个 M8.4 目录以便测试读取[合成样例](versions/M8.4/07-实机验收/P2/README.md)。

```sh
cd versions/M8.4/02-源码/SIGILS-Web
npm ci
npm run typecheck
npm test
npm run build:web
```

归档复验通过 **602 项 Web 测试**，58 个 Lua 文件重建一致，260 项过滤检查全部通过。需要复核 CC 或验证原始 ZIP 时，见 [M8.4 复验说明](versions/M8.4/08-冻结交付/复验说明.md)。

## 版本速查

| 版本 | 主要变化 | 验证范围 | 下载 |
|---|---|---|---|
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
