# M8.3

2026-12-18～19。**隔离开发验收（仅源码快照）**。上一版本：[M8.2](../M8.2/README.md)。

本版本以 M8.2 拖动优化版的 290 个源码文件为基线独立派生（与 M8.2 的 <code>02-源码</code> 逐字节一致，也与本版本 <code>03-测试与验收/baseline.sha256</code> 全部一致），加入普通物品单管的规则表、分配组矩阵与运行监控。**尚未在 Minecraft / HBF 真机验收，未连接 CC Live 或真实存档，未更新 214；本版本没有 01-部署、原始 MANIFEST、原始阶段 ZIP，也不发布真机版本。** 首次可供本地试用的候选站为 8284/3284（LABX），第三个任务未启动常驻试用站；旧站 8283/3283 未动。

## 主要内容

- **单管物品规则表**：普通物品管道可配置 1–16 行规则；每行支持启用开关、阈值、补货线、来源保留、单项限额与 0–4 条条件；比较符六种，支持全部满足或任一满足；条件使用同一轮库存快照，未知不视为真。规则只作用于普通物品，不支持流体、打包机或脚本。单物品与多物品规则相互转换前需确认并清理旧字段；保存草稿在监控与重同步期间保留，取消不写入；错误可定位。支持 Ctrl+C/Ctrl+V 复制整表配置与批量粘贴；组内单管不能单独转换。
- **组矩阵**：在分配组中统一设置保留、物品顺序、冲突预览，并以一次批次提交；各成员可独立启停、设置补货线和单项限额。组内物品顺序与成员本地行序分离。
- **运行监控**：单管诊断，以及组 → 物品 → 成员的逐层下钻；比例实收只统计同物品最近 60 秒回执，无样本时明确显示；按需查询，关闭即停；断线后标旧；不写运行态，运行计数不落盘。
- **物品标识**：只使用小写英文注册 ID（如 <code>minecraft:iron_ingot</code>、<code>minecraft:coal</code>），不内置图标、中文名或统一物品数据库。
- **协议与能力**：<code>SessionCreate</code>、<code>SessionRejoin</code>、<code>SessionJoin</code> 与 <code>FactoryGet</code> 需同时声明四项顶层整数能力 <code>stockPolicy:1</code>、<code>distributionPolicy:1</code>、<code>itemRules:1</code>、<code>itemDistribution:1</code>；首轮只支持前三项的版本不能与本轮混用。缺失、降级或类型错误均拒绝，中继以关闭码 4009 终止。带 <code>itemRules</code> 时旧 <code>stockItem</code> 必须为空；<code>PipeEdit</code> 整表替换规则，<code>false</code> 仅可由 <code>PipeEdit</code> 清除；每条规则 8 个字段必填。
- 功能契约与细节见 [01-设计与协议/contract.md](01-设计与协议/contract.md) 与 [contract-r1.md](01-设计与协议/contract-r1.md)；操作说明见 [M8.3-第三轮操作指南.md](M8.3-第三轮操作指南.md)。

## 验证

- **第一轮（2026-12-18）**：18/18 条构建、离线与三端检查，以及 11/11 条 Edge 检查通过；Web 46 个测试文件 513 项、Lua 31 个测试文件（库存 24 个用例与物理运输 11 个用例）通过。验证单管多物品规则、条件与四步示例（铁 52、煤 28，共 80 件）。详见 [第一轮验收.md](03-测试与验收/第一轮验收.md)。
- **第二轮**：22/22 条命令通过；Web 47 个测试文件 530 项、Lua 32 个测试文件通过；验证逐物品分配组五种模式、共享限额、逐项淘汰与补齐。详见 [第二轮交接.md](M8.3-第二轮交接.md) 与 [第二轮验收.md](03-测试与验收/第二轮验收.md)。
- **第三轮（最终，2026-12-19）**：26/26 条命令通过；Web 52 个测试文件 552 项、Lua 32 个测试文件、Edge 14/14 通过；覆盖 A10 新规则编辑、组矩阵、拖拽与 A11 的 63,000 稀疏槽、1/4/16 行 × 1/4/8 目标以及 16×64 边界。拖动 P50/P95（毫秒）：机器 36/52、小容器 37/44、63,000 格总仓 44/51；16×8 响应大小 1,529/3,122/4,237 B；主包约 540 kB、gzip 约 190 kB（Vite 构建提示，非阻断）；最终批次无失败。详见 [第三轮验收.md](03-测试与验收/第三轮验收.md) 与 [第三轮交接.md](M8.3-第三轮交接.md)。
- 浏览器证据与截图位于 [r3-browser](03-测试与验收/r3-browser/2026-12-18T18-03-26.300Z/results.json) 与 [r2-legacy](03-测试与验收/r2-legacy/2026-12-18T15-45-24.627Z/results.json) 等目录；本轮候选站点为 <code>http://127.0.0.1:8284/</code> 连接 <code>ws://127.0.0.1:3284</code>（LABX），未启动常驻站，也未连接 Minecraft。
- 复跑入口：在版本根目录执行 <code>python -B -X utf8 03-测试与验收/round3.py</code>，再执行 <code>node 02-源码/browser-check/run-legacy.mjs</code>；依赖 Node 24、npm 11、Python 3.13 与 <code>lupa.lua54</code>，缺依赖时在 Web 根与 <code>browser-check</code> 分别执行 <code>npm ci --offline --no-audit --no-fund</code>。详见 [02-源码/README.md](02-源码/README.md)。

## 文件与校验

- [01-设计与协议/](01-设计与协议/contract.md) 共 **9** 个文件：<code>contract.md</code>、<code>contract-r1.md</code>、<code>第三轮交互预览.html</code>、<code>评审稿/</code>（5 张 PNG 与 <code>导出预览.mjs</code>）。
- [02-源码/](02-源码/README.md) 共 **330** 个文件：根目录 3 个，<code>browser-check/</code> 20 个，<code>source/</code> 307 个；保留原目录结构，未改动源码内容。
- <code>03-测试与验收</code> 共 **265** 个文件，完整保留三轮验收说明、<code>baseline.sha256</code>、脚本、日志/样例 JSON、<code>r2-legacy</code> 与 <code>r3-browser</code> 截图等原始证据。根目录保留原 4 份文档：[第一轮交接](M8.3-第一轮交接.md)、[第二轮交接](M8.3-第二轮交接.md)、[第三轮交接](M8.3-第三轮交接.md) 与 [第三轮操作指南](M8.3-第三轮操作指南.md)。
- 归档时生成了 [M8.3-源码归档清单.sha256](M8.3-源码归档清单.sha256)（330 条，路径相对于 <code>02-源码/</code>）、[sigils-M8.3-source-20261219.zip](sigils-M8.3-source-20261219.zip)（顶层 <code>02-源码/</code> 包裹，331 个 ZIP 条目 = 330 个文件 + 1 个目录项；804,217 B）和 [SHA256SUMS.txt](SHA256SUMS.txt)（source ZIP 与归档清单的 SHA-256）。
- 原 M8.3 目录**没有** 01-部署、原始 MANIFEST、原始 ZIP 或 SHA256SUMS；本版本不提供部署包，GitHub Release 附件为归档生成的仅源码 ZIP。
- 未收录：<code>node_modules</code>、<code>dist</code>、<code>dist-patch</code>、<code>dist-review</code>、<code>.vite</code>、<code>__pycache__</code>、<code>coverage</code> 与 <code>_work</code>；保留 <code>apps/web/.env.local</code>。根目录原 <code>M8.3-第一轮交接.md</code> 与 <code>M8.3-第二轮交接.md</code> 中指向 <code>../sigils-M8.2/M8.3-规划报告-20261218.md</code> 的链接，在归档中改为 <code>../M8.2/M8.3-规划报告-20261218.md</code>（目标已随 [M8.2](../M8.2/README.md) 收录）；其余文档内容按原字节复制。
- 许可与来源声明同仓库根目录：[LICENSE](../../LICENSE)、[NOTICE.md](../../NOTICE.md)。本版本的开发、验收与文档由 AI 辅助完成。

## 兼容性与限制

- 本版本要求 Web、中继、CC 同时匹配四项能力声明；不要与只支持单管首轮三项能力的版本混用。只支持普通物品，不支持流体、打包机或脚本；旧 M8 存档应按仓库对应版本的兼容性说明处理。
- **未在 Minecraft / HBF 真机验收，未连接 CC Live 或真实存档，未启动常驻试用站。** 63,000 稀疏槽目标未在真实游戏与满槽规模下验证；未覆盖复杂 NBT 大负载、移动端或其他浏览器；自动化仅对单管和比例两个新预设走完整浏览器操作，其余由双槽位 Lua 夹具验证；无持续数小时的浏览器断线耐久性测试。
- 运行态由 CC 控制器负责，网页关闭不影响已保存配置的运行；运行计数不落盘，重启后不保留。详见 [docs/LIMITATIONS.md](../../docs/LIMITATIONS.md) 与本版本三轮验收记录。