# 原工作区结构与仓库映射

## 读取与发布原则

- 读取与归档时点：2026-12-18（Asia/Shanghai）。原工作区只做读取，未修改原文件、原 ZIP 或原验收记录。
- 发布文件先复制到原工作区下的临时目录 `_publish/SIGILS-Development`（Git 克隆），校验后再推送；`_publish` 是上传用的暂存目录，不属于原工作区内容，也不在版本历史中。
- 按作者指示，M8.2 系列正在开发，未复制、未发布、未修改；M8.0 R1 与 M8.1 已按作者后续授权收录。本仓库不包含任何 M8.2 文件。
- 本仓库收录 SIGILS 的 M7.3-Lab 至 M8.1（M8.1 为仅含 02-源码 与验收文档的源码快照），以及来自桌面的早期开发快照 `early/`（CC v3–v4.3、Web 编辑器 M0–M7-UTF8、Baseline-B0、Handoff）。其余目录的处理见下表。
- 早期归档追加于同日：只读取桌面 `C:\Users\23748\Desktop\sigils独立编辑器开发系列` 与 `C:\Users\23748\Desktop\sigils系列` 两个目录，逐字节复制全部 172 个原始文件到 `early/originals/`，不改动原件；解压副本与新增 README 只写入暂存仓库。M8.2、analysis/scripts 等未纳入。

## 原工作区顶层结构

| 原目录/文件 | 约大小 | 内容 | 本仓库处理 |
|---|---|---|---|
| `00-根目录说明.md` | — | 2026-12-15 整理的根目录说明（只覆盖到 M7.3） | 未复制；内容已过期，以本文件为准 |
| `sigils-M7.3-Lab` | 8.4 MB | M7.3-Lab 阶段交付 | → `versions/M7.3-Lab` |
| `sigils-M7.4` | 140 MB | M7.4 阶段交付，R5 为试用基线 | → `versions/M7.4-R5` |
| `sigils-M7.5` | 250 MB | M7.5 阶段交付 | → `versions/M7.5-R1` |
| `sigils-M7.6` | 135 MB | M7.6 阶段交付，R2 为 214 部署 | → `versions/M7.6-R2` |
| `sigils-M8` | 132 MB | M8.0 R1 智能物流离线验收；未真机 | → `versions/M8.0-R1` |
| `sigils-M8.1` | 126 MB | M8.1 虚拟工厂试用；仅有 02-源码 与验收文档，无 01-部署、MANIFEST、原始 ZIP | → `versions/M8.1`（源码快照） |
| `sigils-M8.2` | — | M8.2 系列，开发中（2026-12-18 13:24 起） | 未纳入本仓库 |
| `SIGILS-开发工具` | 33 MB | 历史构建、校验、数据救援与评审脚本 | 未复制：内部工具，路径硬编码，未重新验证 |
| `SIGILS-开发经验` | 2.0 MB | 内部经验总结与 143 份文档副本 | 未复制：内部资料，含本机路径；各源码包自带其 docs |
| `sigils开发记录2026.12.15` | 3.7 GB | M7 旧版本、M6 资料、旧 ZIP/文档与旧归档 | 未复制：体积大且属历史归档 |
| `CC-Names` | 948 KB | 独立小项目（Minecraft CC 改名模组） | 未复制：不属于 SIGILS 版本线 |
| `analysis` | 0.4 MB | 2026-12-18 生成的会话日志分析 JSON | 未复制：与 SIGILS 版本无关的内部记录 |
| `scripts` | — | 会话日志/费用分析脚本（2026-12-18） | 未复制：内部工具 |
| 桌面 `sigils独立编辑器开发系列` | 76 文件 | M5/M6 各阶段交付、M6.2.3 交付、M7-UTF8 交付、0.2 测试部署等早期资料 | → `early/`（与另一桌面目录共同组成 17 个目录；原始文件保留在 `early/originals/`） |
| 桌面 `sigils系列` | 96 文件 | CC v3/v3.1、CC v4.3-Unicode、v3 压缩/部署包等早期资料 | → `early/`（同上） |

版本内部常见的 `_work` 目录（验证脚本缓存、原始截图、临时文件）与各 `04-真机*` / `05-部署*` 中的现场脚本、原始 JSON/JSONL、`__pycache__` 均未发布。个人布局快照 `停机前布局-20261215.json` 也未发布。M8.1 原目录根部的 M8.2 规划交接稿与重复的 `M8.0-智能物流.png` 未收录；其 `02-源码` 下的 `node_modules`、`dist`、`dist-review` 与 `_work` 未发布。

## 各版本收录明细

| 版本目录 | 01-部署（MANIFEST） | 02-源码（MANIFEST） | 原始 ZIP | 保留的文档与截图 | 未包含 |
|---|---|---|---|---|---|
| `versions/M7.3-Lab` | 191 文件 | 177 文件 | deploy/source 各 4 个（共 8 个） | [阶段交付说明](../versions/M7.3-Lab/阶段交付说明.md)、[基础名单-R3.png](../versions/M7.3-Lab/基础名单-R3.png)、`SHA256SUMS.txt` | `_work`、个人布局快照 |
| `versions/M7.4-R5` | 195 文件 | 197 文件 | deploy/source 各 5 个（共 10 个） | 阶段文档 3 份（试用验收、R5 收尾、进度与规划）、R3/R4/R5-pipes.png、`03-验证` 7 张 PNG、`04-真机213` 3 份报告 | `_work`、04 中原始 JSON/JSONL 与现场脚本、02-源码 中未列入 MANIFEST 的临时文件 |
| `versions/M7.5-R1` | 202 文件 | 207 文件 | deploy/source 各 1 个（共 2 个） | [验收与真机测试卡](../versions/M7.5-R1/M7.5-R1-验收与真机测试卡.md)、M75-vault.png、`04-真机214` 报告与 4 张 PNG、3 张开发截图移入 `03-验证` | `00-R5备份`（M7.4 R5 的重复副本，已在 `versions/M7.4-R5` 发布）、`_work`、04 中原始 JSON/JSONL 与现场脚本、02-源码 中未列入 MANIFEST 的临时文件 |
| `versions/M7.6-R2` | 205 文件 | 219 文件 | deploy/source 各 2 个（共 4 个） | R1 验收与 R2 收尾文档、`04-真机214` 中 monitor.png / stock.png / evidence.txt / monitor-samples.json / restored.json、`05-部署214` 中 fluidTank_57/58.png 与 R2-tanks.json | `_work`、04/05 中其余原始 JSON/脚本/缓存、02-源码 中未列入 MANIFEST 的临时文件 |
| `versions/M8.0-R1` | 207 文件 | 228 文件 | deploy/source 各 1 个（共 2 个） | [验收](../versions/M8.0-R1/M8.0-R1-智能物流验收.md)、[启动与验收草案](../versions/M8.0-R1/M8.0-智能物流启动与验收.md)、M8.0-智能物流.png、`00-基线` 2 份清单、`03-验证` 3 张开发截图 | `_work`；原始 02-源码 中未列入 MANIFEST 的 3 张截图已移入 `03-验证/` |
| `versions/M8.1` | 无（原件未提供） | 255 文件（归档清单 255 条） | 无原始 ZIP；归档生成 source ZIP 1 个 | [验收](../versions/M8.1/M8.1-虚拟工厂验收.md)、随原 02-源码 保留的 3 张截图、归档清单与 `SHA256SUMS.txt` | 无 01-部署；`node_modules`、`dist`、`dist-review`、`_work`；M8.2 规划交接稿与重复的 M8.0 截图 |

已收录的 M7.x 与 M8.0 的 `01-部署/README.md`、`02-源码/README.md` 与 `MANIFEST.sha256` 均在版本目录中；M8.1 没有原始 MANIFEST、`01-部署` 或阶段 ZIP，只有 `02-源码` 快照与验收文档。M7.x/M8.0 根目录的 `SHA256SUMS.txt` 保留原阶段清单；M8.1 根目录的 `SHA256SUMS.txt` 是归档时生成的，覆盖归档 source ZIP 与归档清单。

## 早期资料归档明细（early/）

- 来源：桌面 `sigils独立编辑器开发系列`（76 文件）与 `sigils系列`（96 文件），共 **172 个原始文件**，逐字节复制到 `early/originals/` 并记录于 `early/ORIGINAL-FILES.sha256`。原始目录的重复 ZIP 与一个空目录记录也保留（空目录不被 Git 跟踪）。
- 解压整理为 **17 个目录**：CC-v3、CC-v3.1、CC-v4.3-Unicode、CC-v4.3-test-deployments、Editor-M0-M4、Editor-M5.1-M5.4、Editor-M5.5、Editor-M6.2.1、Editor-M6.2.2、Editor-M6.2.2.2、Editor-M6.2.2.4、Editor-M6.2.2.4.1、Editor-M6.2.2.4.2、Editor-M6.2.2.4.3、Editor-M7-UTF8、Baseline-B0、Handoff。各目录保留解压副本或桌面原目录副本，以及（除去重后的）原始 ZIP；`.4.3` 的解压在 `source/` 与 `source-patch/`，ZIP 位于其交付包目录。
- 解压只修复文件名编码：ZIP 未设置 UTF-8 标志时按 cp437→UTF-8（失败再按 GBK）解码；Handoff 的 ZIP 用 UTF-8 恢复正确中文名。ZIP 内文件字节未改，原 ZIP 保留。
- 归档新增 18 个 README（`early/README.md` 与 17 个目录 README）及校验文件；它们为归档说明，不属于作者原始交付。原始资料没有阶段 MANIFEST 或 SHA256SUMS，早期版本状态以其交付说明与测试记录为准。
- 原命名差异保留：M6.2.2.4.3 的完整工程 ZIP 内部顶层目录与文档仍写 `SIGILS-独立编辑器-M6.2.2.4.2`，但源码含 .4.3 修复，以内容/哈希为准；M6.2.2.2、M6.2.2.4 原交付目录名分别为 `M6.2.3最终交付产物`、`M6.2.4交付产物`。
- 不在 `early/` 中：`node_modules` 等开发依赖、构建缓存与 `_work`（原桌面资料本来也没有）；M8.2 及会话分析等不属于早期归档。原始资料中的本机路径、局域网 IP、历史协议说明按原样保留。

## 校验与完整性

- 复制时以各版本 `01-部署/MANIFEST.sha256`、`02-源码/MANIFEST.sha256` 为白名单，逐个读取原文件、复制后重新计算 SHA-256 并比对，共 **2,028** 个清单条目全部一致（191+177+195+197+202+207+205+219+207+228）。无缺失、无哈希不符。M8.1 无原始 MANIFEST：归档时按原目录的 255 个源码文件生成 `M8.1-源码归档清单.sha256`（255 条），复制后逐文件比对一致，ZIP 内 255 个文件也与快照一致。
- `02-源码` 的 MANIFEST 包含 `apps/web/.env.local`（各版本内容仅 `VITE_SIGILS_LAB=true` 与指向 127.0.0.1 实验端口的 `VITE_SIGILS_WS_URL`）；`01-部署` 的 MANIFEST 包含 `runtime/node_modules/ws` 等运行时依赖。它们属于原始部署/源码清单，因此按原件保留并强制加入 Git（不受根目录 `.gitignore` 忽略影响）。
- 仓库使用 `.gitattributes` 的 `* -text`，禁止 Git 做换行符转换，确保复制后的文件字节与原始 MANIFEST 一致。
- `early/` 的校验：`originals/` 的 172 个文件与桌面原件逐文件 SHA-256 一致（`ORIGINAL-FILES.sha256`）；17 个目录共 26 个 ZIP（22 个顶层原始 ZIP 与 4 个内嵌 ZIP）、全部解压文件均可追溯到原始文件或原始 ZIP 成员；归档时直接解压的 Editor/M7-UTF8/B0/Handoff 等版本已逐成员核对。特别地，`CC-v3.1` 的 ZIP 比桌面原目录多一个 `.sigils/installer.lua`，两方均按原样保留。早期原始资料没有 MANIFEST，因此归档新增了可校验的结构与清单。
- 阶段文档按原文件复制，只有三处为适配归档目录的链接调整：M7.6 R1 报告的 `stock.png` 图片链接由 `_work/stock.png` 改为 `04-真机214/stock.png`；M7.6 R2 收尾文档中指向 M8.0 的链接改为 `../M8.0-R1/M8.0-智能物流启动与验收.md`；M8.0 启动与验收草案中指向 M7.6 的链接改为 `../M7.6-R2/M7.6-阶段收尾-R2.md`。正文未改。
- 原阶段根目录的 `SHA256SUMS.txt` 覆盖的是原阶段目录布局，其中可能包含未发布的原始证据或临时文件，因此未逐行重验；M8.0 R1 的三行摘要已在归档副本中复核一致。M8.1 的归档 `SHA256SUMS.txt` 与归档 source ZIP 为本次生成并已复核，其原始文件未改动。已发布文件的可信校验以逐版本 `MANIFEST.sha256`/归档清单与保留或生成的 ZIP 为准。

## 原始取证与链接说明

- 下列阶段报告中的部分相对链接指向未发布的原始取证文件或内部资料，因此在本仓库中不可用：
  - M7.4：`04-真机213` 的三份报告链接到大量 JSON/JSONL 与现场脚本；[SIGILS-项目进度与后续规划](../versions/M7.4-R5/SIGILS-项目进度与后续规划-20261217.md) 链接到 `../SIGILS-开发经验/...` 内部文档。
  - M7.5：`04-真机214` 的报告链接到 `initial.json`、`sizes214.json`、`install.json`、`merged.json` 等原始取证。
- M8.0：启动与验收草案中指向 M7.6 的链接已调整为可用；其余指向 01-部署、02-源码、ZIP、截图与基线清单的链接均可在版本目录解析。
- M8.1：验收文档的 `02-源码/README.md` 与 `02-源码/browser-check/region-replay.mjs` 链接在版本目录中可解析。
- M7.6 R2 保留了验收报告直接引用的 5 个原始证据文件（evidence.txt、monitor-samples.json、restored.json、stock.png、R2-tanks.json），使这些链接可用；R2 收尾文档中指向 M8.0 的链接现已指向已归档的 [M8.0 R1](../versions/M8.0-R1/M8.0-智能物流启动与验收.md)。
- `early/` 为桌面历史资料归档，其中原始交付文档可能包含作者当时的本机绝对路径、局域网测试地址与指向未公开目录的链接；这些链接不在本仓库内解析，文档正文未作修改。
- 完整原始取证保留在本地原工作区；本仓库不包含原始游戏存档、个人布局和现场测试脚本。

## 公开仓库提示

- 验收文档包含单人试验世界坐标（如主世界 226, -60, -325）、电脑/实例标识、测试存档数值与回执大小；未发现账号密码、令牌或公网地址。
- 各版本 `02-源码` 内自带的 `SIGILS-Web/docs` 包含 M6 历史记录，部分文档带有作者早期开发机路径（如 `d:\\CC代码\\...`）和指向已排除内部资料的说明；这些是原始源码包的一部分，未改动。`early/` 的原始资料同样带有历史本机路径，`CC-v4.3-test-deployments/0.2` 的配置包含局域网地址 `10.41.125.187:3000`，均未改动。
- 原工作区上层的临时暂存目录 `_publish` 含有上传脚本、Git 克隆和校验工具，不属于发布内容；发布完成后可保留在主工作区供复查。
