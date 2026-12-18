# SIGILS 开发工作区（SIGILS Development Workspace）

本仓库是基于 [fechan/SIGILS](https://github.com/fechan/SIGILS) 的二次开发工作区归档，收录 **早期开发快照**（CC v3–v4.3、Web 编辑器 M0–M7-UTF8，见 [early/](early/README.md)）以及 **M7.3-Lab 至 M8.3** 八个阶段版本：阶段文档、Web 编辑器与中继源码、CC Lua 源码、部署包（M7.x 与 M8.0 R1）、虚拟工厂与真机验收记录和截图。

上游 SIGILS（Shack Industries Graphical Item Logistics Software）是运行在 Minecraft ComputerCraft（CC:Tweaked）上的工厂物流管理程序：在浏览器中配置虚拟的物品、液体和包裹管道，由游戏内 CC 控制器执行物流。本工作区在 M7 阶段开发了虚拟工厂 Lab、整机拖拆、管道运输控制、HBF 打包机支持、V2 存档与分片、只读物流监控等内容；M8.0 引入智能补货、来源保留与独立运输间隔；M8.1 在虚拟工厂中增加多选、区域、对齐与管道配置复制粘贴；M8.2 增加普通物品的分配组（一源多目标）、五种分配策略与共享限额；M8.3 增加单管物品规则表、分配组矩阵与运行监控。更早的迭代（CC v3/v3.1、CC v4.3 Unicode、Web 编辑器 M0–M7-UTF8 与 M6 系列补丁等）保存在 [early/](early/README.md)，是 M7 之前的基础版本。

> **来源声明**：本项目基于 [fechan/SIGILS](https://github.com/fechan/SIGILS) 开发。SIGILS v4.3 的 ComputerCraft Lua 控制器由本项目作者在 fechan/SIGILS 源码的基础上逐代迭代修改与优化而成，并非从其他第三方获得；Web 编辑器与中继为本项目自行开发。本项目与上游作者及项目无官方关联，也未获其背书。详见 [NOTICE.md](NOTICE.md)。
> **开发方式**：本项目的开发、迭代与文档整理基本借助 AI 辅助完成。
> **许可证**：整体按 GNU GPL v3.0（GPL-3.0）发布，全文见 [LICENSE](LICENSE)。
> **当前进度**：本仓库目前收录至 M8.3（隔离开发验收源码快照，未真机；M8.2 为虚拟工厂试用源码快照），并已补入 `early/` 早期开发快照。M8 系列均未真机验收或更新 214。

## 版本总览

| 版本 | Tag / Release | 日期 | 状态 | 主要内容 |
|---|---|---|---|---|
| [M7.3-Lab](versions/M7.3-Lab/README.md) | `v7.3-lab-r3` | 2026-12-15～16 | 阶段归档；非生产签核，未部署真实游戏或公网 | 虚拟工厂 Lab、画布导航与拖拆、过滤规则 r3；Web 356/359 项测试、Lua 11 文件 |
| [M7.4-R5](versions/M7.4-R5/README.md) | `v7.4-r5` | 2026-12-16 | 封版可试用；213 部分真机通过；存在未修复的 P0 大回执问题 | 管道启用/优先级/单次上限、HBF 打包机、整机拖出与布局；213 打包机实收 768 块圆石；Web 28 文件 386 项 |
| [M7.5-R1](versions/M7.5-R1/README.md) | `v7.5-r1` | 2026-12-17 | 隔离试用；214 三保险库专项通过；非 213 签核 | V2 存档/快照/分片、UTF-8 紧凑编码、可选区间模式；64,620 格合并回执 515 B；Web 404 项 |
| [M7.6-R2](versions/M7.6-R2/README.md) | `v7.6-r2` | 2026-12-17 | 214 最新真机部署；M7.6 封版 | 只读物流监控（库存摘要、管道统计）；Web 414 项、Lua 22 文件 |
| [M8.0-R1](versions/M8.0-R1/README.md) | `v8.0-r1` | 2026-12-18 | 离线验收通过；未真机验收、未更新 214 | 智能物流：单一注册 ID 补货、来源保留、独立运输间隔；Web 34 文件 426 项、Lua 25 文件 |
| [M8.1](versions/M8.1/README.md) | `v8.1` | 2026-12-18 | 虚拟工厂试用；仅源码快照，未真机、无 01-部署 | 多选/批量排版、区域与归属、管道配置复制粘贴；Web 39 文件 456 项、Lua 25 文件 |
| [M8.2](versions/M8.2/README.md) | `v8.2` | 2026-12-18 | 虚拟工厂试用；仅源码快照，未真机、无 01-部署 | 分配组（一源多目标）、五种分配策略、共享限额与监控；Web 44 文件 494 项、Lua 29 文件 |
| [M8.3](versions/M8.3/README.md) | `v8.3` | 2026-12-18～19 | 隔离开发验收；仅源码快照，未真机、无 01-部署 | 单管规则表、组矩阵与运行监控；Web 52 文件 552 项、Lua 32 文件、Edge 14/14 |

### 早期开发快照（early/）

早期归档共 **17 个目录**：CC v3、v3.1、v4.3 Unicode 与 v4.3 测试部署（0.1/0.2）；Web 编辑器 M0–M4、M5.1–M5.4、M5.5、M6.2.1、M6.2.2、M6.2.2.2、M6.2.2.4、M6.2.2.4.1、M6.2.2.4.2、M6.2.2.4.3、M7-UTF8；以及开发基线包 Baseline-B0 和 M0–M4 交接资料 Handoff。它们来自桌面上的两个历史资料目录，按原始名称保留，**不单独打 Git tag 或发布 Release**；完整版本表、验证状态与使用边界见 [early/README.md](early/README.md)。

| ![M7.6 R2 物流监控](versions/M7.6-R2/04-真机214/monitor.png) | ![M7.4 R5 管道卡片](versions/M7.4-R5/R5-pipes.png) |
|---|---|
| M7.6 R2 · 214 真机运输过程（截图累计 80 件） | M7.4 R5 · 浏览器模拟数据的管道卡片对照 |

截图均来自各版本原始验收记录。图示效果不代表所有运输模式均已验证；更多截图见各版本目录。

![M8.0 R1 智能物流](versions/M8.0-R1/M8.0-智能物流.png)

M8.0 R1 · Lab 离线智能补货配置（未真机验收）。

## 仓库结构

```
.
├── README.md  CHANGELOG.md  LICENSE  NOTICE.md
├── docs/
│   ├── WORKSPACE-STRUCTURE.md   原工作区结构与本仓库的映射、取舍
│   ├── VERSIONS.md              版本、修订、tag 与兼容性
│   └── LIMITATIONS.md           已知限制与风险
├── early/
│   ├── README.md               早期版本总览与索引
│   ├── originals/              两个桌面资料目录的原样副本（172 文件）
│   ├── ORIGINAL-FILES.sha256   原始文件校验清单
│   └── CC-v3/ … CC-v4.3-Unicode/  Editor-M0-M4/ … Editor-M7-UTF8/
│       Baseline-B0/  Handoff/  17 个早期版本与资料目录
└── versions/
    ├── M7.3-Lab/
    ├── M7.4-R5/
    ├── M7.5-R1/
    ├── M7.6-R2/
    │   ├── README.md              版本导读
    │   ├── 阶段文档 / 验收记录 / 截图
    │   ├── 01-部署/               按原始 MANIFEST 校验的部署文件
    │   ├── 02-源码/               按原始 MANIFEST 校验的源码文件
    │   ├── *.zip                  原始 deploy/source 包（含历史修订）
    │   └── SHA256SUMS.txt         原阶段校验清单
    ├── M8.0-R1/                   同 M7.x 结构，另含 00-基线/、03-验证/ 与阶段文档
    ├── M8.1/                      源码快照：阶段文档、02-源码/、归档清单与 source ZIP（无 01-部署）
    ├── M8.2/                      仅源码快照：阶段文档与 M8.3 规划稿、01-设计与协议/、02-源码/、03-测试与验收/ 证据、归档清单与 source ZIP
    └── M8.3/                      仅源码快照：三轮交接与操作指南、01-设计与协议/、02-源码/、03-测试与验收/ 证据、归档清单与 source ZIP
```

## 版本区分与使用

- 每个版本是独立的阶段快照。**不要混用 Web、中继和 CC 程序**；M7.4 相对 M7.3-Lab 需要成套升级，M7.5 起使用 V2 存档与分片协议，不能与旧工厂或旧程序混用；M8.0 与 M8.1 要求 `stockPolicy=1`，M8.2 还要求 `distributionPolicy=1`，M8.3 要求 `stockPolicy`、`distributionPolicy`、`itemRules`、`itemDistribution` 四项能力且仅支持普通物品。
- **M7.6 R2** 仍是最新的 214 真机部署与 M7.6 封版；**M8.0 R1** 为离线验收的智能物流基线，**M8.1** 为其上的多选/区域虚拟工厂源码快照，**M8.2** 为分配组虚拟工厂试用源码快照（其拖动优化版是 M8.3 的基线），**M8.3** 为单管规则、组矩阵与监控的隔离开发验收源码快照；M8.0 至 M8.3 均未真机验收、未更新 214。**M7.4 R5** 是 213 的试用基线，存在未修复的大回执 P0；**M7.3-Lab** 仅为阶段归档，未部署真实游戏或公网。
- 每个阶段的历史修订（如 r1–r4）以原始 ZIP 保存在对应版本目录中；GitHub Release 附件取该版本的最新修订。M8.1、M8.2 与 M8.3 没有原始阶段 ZIP 或 01-部署 包，其 Release 附件为归档时生成的仅源码 ZIP。
- 所有版本均为开发/试验阶段产物，不是正式生产版，按 GPL-3.0“现状”提供、不附担保。升级或试机前请先备份，并阅读对应版本 README 与原始验收文档。详见 [docs/VERSIONS.md](docs/VERSIONS.md) 和 [docs/LIMITATIONS.md](docs/LIMITATIONS.md)。

## 快速开始（以 M7.6 R2 为例）

1. 下载 [M7.6 R2 部署包](versions/M7.6-R2/sigils-M7.6-deploy-20261217-r2.zip)，或直接使用 [01-部署](versions/M7.6-R2/01-部署/README.md) 目录。
2. 在 Windows 解压整个包并保持目录关系；按 [01-部署/README.md](versions/M7.6-R2/01-部署/README.md) 准备环境。
3. 仅试虚拟工厂：安装 Node.js（验证用 24.16）、Python（验证用 3.13）和 lupa.lua54（验证用 2.8），双击 `Start-Lab.cmd`，打开 http://127.0.0.1:8209/（控制器 3209，会话 LABX）。
4. 独立站点与 CC：`Start-Relay.cmd` 默认在 127.0.0.1:3076 启动中继，其余按部署 README；V2 网页、中继、CC 必须同版，且不要与原电脑或原程序目录混用。

其他版本的端口、启动脚本和试用步骤各不相同，请以各版本 `01-部署/README.md` 及版本 README 为准。M8.0 R1 的 Lab 虚拟试用默认站点 8280、控制器 3280（LABX），见 [M8.0 R1 版本说明](versions/M8.0-R1/README.md)；M8.1、M8.2 与 M8.3 只有源码快照，需按各自 [M8.1 源码说明](versions/M8.1/02-源码/README.md)、[M8.2 源码说明](versions/M8.2/02-源码/README.md) 与 [M8.3 源码说明](versions/M8.3/02-源码/README.md) 本地安装依赖后运行；M8.1 默认站点 8281、控制器 3281（LABX），M8.2 默认 8282/3282（拖动优化修订文档提到 8283/3283），M8.3 候选 8284/3284；三者均未提供 01-部署 包，也不是真机部署版本。

[early/](early/README.md) 中的早期版本仅供历史阅读与对照，不提供当前可用的部署流程；其中 M0–M4 与部分 M6 补丁包本身未经完整构建或真机验证，详见 [early/README.md](early/README.md) 与 [docs/LIMITATIONS.md](docs/LIMITATIONS.md)。

## 原始记录与省略说明

- M7.x 与 M8.0 R1 的 `01-部署`、`02-源码` 文件按原工作区 `MANIFEST.sha256` 白名单复制；复制时逐文件比对 SHA-256，原 MANIFEST 共 2,028 个条目全部一致（M7 1,593 + M8.0 R1 435；各版本计数见 [docs/WORKSPACE-STRUCTURE.md](docs/WORKSPACE-STRUCTURE.md)）。M8.1、M8.2 与 M8.3 没有原始 MANIFEST，归档时分别为其 255、290、330 个源码文件生成归档清单，并逐文件校验一致。
- 未发布的内容包括：`_work` 与真机原始 JSON/JSONL/现场脚本（M7.6 R2 仅保留验收报告直接引用的少量证据文件）、个人布局快照、开发依赖与构建缓存（部署包原有的 `runtime/node_modules/ws` 除外）、内部开发工具/经验文档、旧版本归档目录、独立项目，以及 M8.1、M8.2、M8.3 的 `node_modules`、`dist`、`dist-extra`、`dist-patch`、`dist-review`、`.vite`、`__pycache__`、`coverage` 与 `_work`。M8.1 原目录根部的 M8.2 规划交接稿与重复的 `M8.0-智能物流.png` 仍不收录。M8.2 与 M8.3 的原始阶段文档、01 契约和 03-测试与验收 的全部证据（含截图与样例 JSON，合计约 82 MB）随版本保留。
- `early/` 的 172 个原始文件按桌面原件逐字节复制到 `early/originals/`，并生成 `ORIGINAL-FILES.sha256`（172 条）；17 个版本目录保留解压副本或原目录副本与原始 ZIP，还新增了 18 个说明 README（`early/README.md` 与 17 个版本目录 README）。早期的原始资料原本不含 `node_modules` 或构建缓存；原桌面资料中的空目录不会被 Git 跟踪。
- 因此，部分阶段文档中指向原始取证数据或内部资料的相对链接无法在本仓库解析；这是有意取舍，详见 [docs/WORKSPACE-STRUCTURE.md](docs/WORKSPACE-STRUCTURE.md)。为适配归档目录，M7.6 R1 报告中的 `stock.png` 图片链接改到了同目录的 `04-真机214/stock.png`；M7.6 R2 收尾文档中指向 M8.0 的链接改到 `../M8.0-R1/M8.0-智能物流启动与验收.md`，M8.0 启动与验收草案中指向 M7.6 的链接改到 `../M7.6-R2/M7.6-阶段收尾-R2.md`；M8.3 第一/第二轮交接中指向 M8.2 规划报告的链接改到 `../M8.2/M8.3-规划报告-20261218.md`，其余阶段文档与正文按原文件复制。M8.1 验收文档的链接（`02-源码/README.md`、`02-源码/browser-check/region-replay.mjs`）在归档目录中可解析；M8.2 阶段文档另有 3 个指向 `../AGENTS.md` 或未收录 M8.1 规划稿的链接保持原样、无法解析；M8.2 与 M8.3 的 01 契约、03 验收文档与证据链接均可在版本目录内解析。`early/` 的版本 README 由归档时撰写；早期原始交付文档按内容原样保留，其中出现的历史本机路径、局域网地址与旧协议描述不代表当前版本。
- 验收文档包含单人试验世界的坐标、电脑/实例标识和测试存档数值，不含账号密码或令牌；源码包内部分历史文档带有作者早期开发机路径，早期测试部署 0.2 的配置包含局域网地址 `10.41.125.187:3000`；M8.2 与 M8.3 的 03-测试与验收 还包含机器可读的验收日志与样例 JSON（未见账号密码或令牌）。公开转载前可按需自行评估脱敏。

## 许可证与致谢

- 本仓库整体按 **GNU GPL v3.0（GPL-3.0）** 发布，见 [LICENSE](LICENSE)。上游项目为 [fechan/SIGILS](https://github.com/fechan/SIGILS)（GPL-3.0）；来源、修改与第三方组件说明见 [NOTICE.md](NOTICE.md)。
- 再分发时请保留 LICENSE、NOTICE 与来源声明，标明修改，并按 GPL-3.0 提供对应源码。
- 感谢 fechan 及上游 SIGILS 贡献者、CC:Tweaked 与相关模组社区。
