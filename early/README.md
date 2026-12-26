# 早期版本归档（CC v3–v4.3、Web 编辑器 M0–M7-UTF8）

本目录收录作者在 2026 年 11 月及更早保存的 SIGILS 早期开发快照，来源是桌面上的两个资料目录 `sigils独立编辑器开发系列` 与 `sigils系列`（原样副本见 `originals/`）。2026-12-18 归档；原工作区与桌面原件只读，未作修改。

- 共 17 个目录：**15 个开发版本目录**（CC v3、CC v3.1、CC v4.3 源码、CC v4.3 测试部署［内含 0.1/0.2 两套］、Web 编辑器 M0–M4、M5.1–M5.4、M5.5、M6.2.1、M6.2.2、M6.2.2.2、M6.2.2.4、M6.2.2.4.1、M6.2.2.4.2、M6.2.2.4.3、M7-UTF8），另有 1 个基准包 [Baseline-B0](Baseline-B0/README.md) 与 1 份交接资料 [Handoff](Handoff/README.md)。
- 两个桌面目录的 **172 个原始文件**全部保留在 `early/originals/`，SHA-256 见 [ORIGINAL-FILES.sha256](ORIGINAL-FILES.sha256)；各版本目录是便于阅读的解压副本加上原始 ZIP。
- 后续 M7.3-Lab 至 M8.4 九个阶段见[版本目录](../versions/README.md)与[仓库首页](../README.md)。本目录保留更早的开发快照。
- 这里的 CC v3 / v3.1 / v4.3、M0–M7-UTF8 等名称来自作者自己的迭代记录，**不代表上游 [fechan/SIGILS](https://github.com/fechan/SIGILS) 的发布版本**。来源、修改与许可声明见仓库根 [NOTICE.md](../NOTICE.md) 与 [LICENSE](../LICENSE)。

## 版本一览

| 目录 | 类型 | 时间 | 主要内容与验证状态 |
|---|---|---|---|
| [CC-v3](CC-v3/README.md) | CC Lua 源码与部署包 | ZIP 条目时间为 2026-08-03～09-24 | v3 源码 25 个文件与 `sigils-v3.pkg` 部署包；包内无交付说明与测试记录 |
| [CC-v3.1](CC-v3.1/README.md) | CC Lua 优化版 | ZIP 条目时间为 2026-08-03～09-14 | 与 v3 仅 3 个 Lua 文件不同；包内未说明优化内容或验证结果 |
| [CC-v4.3-Unicode](CC-v4.3-Unicode/README.md) | CC v4.3 源码快照 | 2026-11-11 | Create 包裹地址过滤与 v4.3 专用包裹运输；36 个源码文件含 4 个 Lua 测试；**不含**后续 M7-UTF8 的中文序列化修复 |
| [CC-v4.3-test-deployments](CC-v4.3-test-deployments/README.md) | 测试部署包 0.1 / 0.2 | 2026-11 | 0.1 与 0.2 部署包；0.2 仅把服务端地址改为本机独立中继 `ws://10.41.125.187:3000`；未在真实 Minecraft 联机验证 |
| [Editor-M0-M4](Editor-M0-M4/README.md) | Web 编辑器 M0–M4 | 2026-11（具体日期未记录） | 独立 Web 编辑器与 relay 基础；当时只有 TS/语法/Node 冒烟与 ZIP 检查，未完成完整安装、构建与测试 |
| [Editor-M5.1-M5.4](Editor-M5.1-M5.4/README.md) | Web 编辑器首批可构建交付 | 2026-11-12 | M4.1 基线修复、分组/槽位 UI、协议模拟与中文界面；Web 54 项/9 文件、双构建与无头浏览器冒烟通过；无真实 CC 联机 |
| [Editor-M5.5](Editor-M5.5/README.md) | P0 缺陷收敛 | 2026-11-12 | 移除无效入口、重复槽位拒绝、待确认保护与未知结果文案；未扩展功能 |
| [Editor-M6.2.1](Editor-M6.2.1/README.md) | 稳定性与同步安全 | 2026-11-12 | 严格响应匹配、stale 屏障、单飞快照、会话代际隔离；Web 109 项/12 文件通过；无真实 CC |
| [Editor-M6.2.2](Editor-M6.2.2/README.md) | CC 批量执行与持久化语义 | 2026-11-12 | 顺序执行、fail-closed、save-before-ack、持久化失败锁存；Lua 25 项、Web 110 项/12 文件 |
| [Editor-M6.2.2.2](Editor-M6.2.2.2/README.md) | 批量字段校验 | 2026-11-12 | Edit/Add 白名单、边界值拒绝；Lua 160 断言 + 13 项控制器测试、Web 173 项/13 文件 |
| [Editor-M6.2.2.4](Editor-M6.2.2.4/README.md) | Group 数据完整性 | 2026-11-12 | 实际基于 .2 补齐（指导包声明的 .3 未收到）；Lua 191+21+6+9、Web 192 项/13 文件 |
| [Editor-M6.2.2.4.1](Editor-M6.2.2.4.1/README.md) | Factory 数据完整性补强 | 2026-11-13 | GroupEdit 最终态、ID 与 owner 唯一、Pipe/Machine 引用校验；Lua 240+35+6+9、Web 209 项/13 文件 |
| [Editor-M6.2.2.4.2](Editor-M6.2.2.4.2/README.md) | 外设增删完整性 | 2026-11-13 | PeriphAdd 派生 ID 冲突拒绝、PeriphDel 影响范围收集；Lua 247+52+6+9、Web 223 项/13 文件 |
| [Editor-M6.2.2.4.3](Editor-M6.2.2.4.3/README.md) | 异常结构保护修复 | 2026-11-13 | 仅改 batchValidation/controller 及测试；交付方当次未运行 Lua 测试，独立测试报告随后记录 Lua 251+54+6+9 与 Web 223 项通过 |
| [Baseline-B0](Baseline-B0/README.md) | 开发基线冻结包 | 2026-11-13 | 以 M6.2.2.4.3 冻结 M6 的源码、pkg、数据结构与协议约定；自动化与交付一致性通过，实机与浏览器冒烟未执行 |
| [Editor-M7-UTF8](Editor-M7-UTF8/README.md) | 中文/UTF-8 序列化修复交付 | 2026-11-14 | 统一 6 处序列化入口；8 个 Lua 测试、Web 235 项/15 文件通过；实机 computer #192 / CC:T 1.120.2 跑通 UTF-8 生命周期 U01–U15 |
| [Handoff](Handoff/README.md) | M0–M4 交接资料 | 无独立日期 | 交接说明、M0–M4 基线 ZIP、上游 v4.3 参考源码、版本记录与接管指令；早期协议描述为历史记录 |

> 上表“ZIP 条目时间”是压缩包内记录的时间，不是完整开发日期；多数早期目录没有单独的交付说明或日期记录。各目录“文件数（不含归档新增 README）”见下表。
>
> 目录文件数（归档前）：CC-v3 30、CC-v3.1 26、CC-v4.3-Unicode 37、CC-v4.3-test-deployments 10、Editor-M0-M4 39、Editor-M5.1-M5.4 107、Editor-M5.5 63、Editor-M6.2.1 93、Editor-M6.2.2 133、Editor-M6.2.2.2 140、Editor-M6.2.2.4 150、Editor-M6.2.2.4.1 159、Editor-M6.2.2.4.2 167、Editor-M6.2.2.4.3 183、Editor-M7-UTF8 167、Baseline-B0 15、Handoff 10；另 `originals/` 172 个原始文件。
>
> 每个目录的文件数**不含**本归档新增的 `README.md`（17 个版本目录与 `early/README.md` 共 18 个文档）；这些 README、`ORIGINAL-FILES.sha256` 与校验脚本输出是本次归档生成的说明文件，不属于作者原始交付。

## 目录结构

```text
early/
├── README.md                     本文件
├── ORIGINAL-FILES.sha256         172 个原始文件的 SHA-256（原始相对路径）
├── originals/                    两个桌面目录的逐字节原样副本（172 文件）
│   ├── sigils独立编辑器开发系列/
│   └── sigils系列/
├── CC-v3/  CC-v3.1/  CC-v4.3-Unicode/  CC-v4.3-test-deployments/
├── Editor-M0-M4/  Editor-M5.1-M5.4/  Editor-M5.5/
├── Editor-M6.2.1/  Editor-M6.2.2/  Editor-M6.2.2.2/
├── Editor-M6.2.2.4/  Editor-M6.2.2.4.1/  Editor-M6.2.2.4.2/  Editor-M6.2.2.4.3/
├── Editor-M7-UTF8/
├── Baseline-B0/
└── Handoff/
```

各版本目录一般同时保留：解压后的原始工程/交付文件夹、对应的原始 ZIP（每个目录还有本归档新增的 `README.md`）。`.4.1` 与 `.4.2` 另有最小补丁 ZIP；`.4.3` 的完整工程与补丁解压在 `source/`、`source-patch/`，ZIP 保留在包目录 `SIGILS-M6.2.2.4.3-异常保护修复交付包/`。

## 原始文件的保留与解压说明

- `originals/` 保留两个桌面目录的原有相对路径与全部 172 个文件（含重复的 ZIP、报告与一个空目录记录；Git 不跟踪空目录）。复制后逐文件 SHA-256 与桌面原件一致，并写入 [ORIGINAL-FILES.sha256](ORIGINAL-FILES.sha256)（172 条，格式为 `<sha256>  <原目录名/相对路径>`）。
- 各版本目录共保留 26 个 ZIP：其中 22 个与 `originals/` 中对应顶层 ZIP 字节一致，另 4 个是从原始 ZIP 解出的内嵌 ZIP，同样逐字节保留。解压只修复文件名编码：原 ZIP 未设置 UTF-8 文件名标志时，按 cp437→UTF-8（失败再按 GBK）恢复中文名；`Handoff` 的 ZIP 按 cp437→UTF-8 恢复。**ZIP 内的文件字节未作任何修改**，原始 ZIP 也保持原样。
- 桌面原目录与 ZIP 的差异按原样保留：`CC-v3.1` 的 ZIP 比桌面目录多一个 `.sigils/installer.lua`（其余 25 文件一致）；其余已直接比对的 CC 目录与 Editor 解压副本均与各自 ZIP 成员一致。
- 原始资料中的版本依赖与目录名差异予以保留：例如 M6.2.2.2 原交付目录名为 `M6.2.3最终交付产物`，M6.2.2.4 原交付目录名为 `M6.2.4交付产物`；`.4.3` 的完整工程 ZIP 内部顶层目录与文档标题仍为 `M6.2.2.4.2`（因为它是基于 .4.2 的修复包）。各版本 README 与原始交付说明均有记录，版本识别以内容与 SHA-256 为准，不要仅凭目录名判断。
- 原桌面资料中的 `sigils-v4.3-测试版0.1部署包.zip` 在解压时曾出现内嵌的 0.2 目录；原始 ZIP 与解压结果均保留，供核对。

## 使用与验证边界

- 这些是历史快照，不是当前版本。各交付的 Web、relay 与 CC 程序必须配套使用；不要将早期包与 M7.x/M8.x 混用。M6 的协议与数据语义由 [Baseline-B0](Baseline-B0/README.md) 冻结；M7.3-Lab 起的变化见 `versions/` 与根 [CHANGELOG.md](../CHANGELOG.md)。
- **M0–M4** 当时只做过根目录 TS 检查、关键模块严格类型检查、TS/TSX 语法检查、Node 冒烟与 ZIP 完整性检查，`npm install` 超时，未完成完整 Vitest/Vite 构建与真实 CC 联机；在 M5 交付接手时被实测确认当时无法构建。后续 M4.1 修复了基线，**不要据此认为 M0–M4 包本身可直接运行**。
- **M5–M6** 的验证以本机自动化、构建、ZIP/部署包一致性为主，交付说明明确写明真实 CC:Tweaked / Minecraft / Create 未执行（`.4.1`、`.4.2`、`.4.3` 的浏览器冒烟也未执行）。M7-UTF8 有指定电脑上的 UTF-8 序列化生命周期实机验证，但不等同于完整物流链路或所有 M6 功能的真机验收。
- **测试部署 0.1/0.2** 未在真实 Minecraft 联机验证；0.2 的配置包含局域网地址 `10.41.125.187:3000`，复用前需按本机环境修改。详见 [CC-v4.3-test-deployments](CC-v4.3-test-deployments/README.md)。
- **Handoff** 中的协议与状态记录是 M0–M4 时点资料，后续版本已有修正（例如 BatchRequest 的顺序执行、保存与确认语义）；阅读时以对应版本源码与验收文档为准。详见 [Handoff](Handoff/README.md)。
- 完整已知限制另见 [docs/LIMITATIONS.md](../docs/LIMITATIONS.md)；原工作区与归档映射见 [docs/WORKSPACE-STRUCTURE.md](../docs/WORKSPACE-STRUCTURE.md)。

## 许可、来源与开发方式

- 许可与来源声明同仓库根：[LICENSE](../LICENSE)（GPL-3.0）与 [NOTICE.md](../NOTICE.md)。CC Lua 代码来自作者在 [fechan/SIGILS](https://github.com/fechan/SIGILS) 源码基础上的逐代迭代；Web 编辑器、relay、Lab 与文档为自行开发；本项目与上游作者及项目无官方关联。
- 本项目开发、迭代与文档整理基本借助 AI 辅助完成。原始历史文档中的本机路径、局域网 IP、测试世界坐标等未作修改；早期资料只读保留，公开转载前请自行评估。
