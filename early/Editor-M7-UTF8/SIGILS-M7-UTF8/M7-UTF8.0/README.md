# SIGILS M7-UTF8.0 中文命名兼容性 — 交付索引

**阶段状态**：阶段一（只读审计）**完成**；阶段二（M7-UTF8.1 最小修复）**代码完成**，T0/T1 全绿；**阶段三（M7-UTF8.3 Cobalt 实机）已完成，判定通过**（见 D09）；**阶段四（M7-UTF8.4 `.pkg` 重建与交付）已完成**（见 D10/D11/D12）。专项已收尾。
**基线未被改动**：167 文件 / 2,688,947 B，`SHA256-MANIFEST.txt` 166/166 复核通过；所有改动只存在于 `../work/` 工作副本。

依据：`../spec-utf8/SIGILS-M7-UTF8-专项指导工程/`（01 改造指导、02 审计清单、03 测试矩阵、04 执行指令、05 交付与回滚规范）。

---

## 交付物

| 编号 | 文件 | 内容 |
|---|---|---|
| D01 | [`M7-UTF8.0-审计报告.md`](M7-UTF8.0-审计报告.md) | 根因定位、损坏量化、9 个发现、02 §F 七问逐条回答、风险表 |
| D02 | [`M7-UTF8.0-数据链路图.md`](M7-UTF8.0-数据链路图.md) | 15 跳链路图 + 逐跳表 + 前端命名字段清单 + Relay 清单 + **CC 序列化入口清单（6 处）** + Factory 文件读写清单 |
| D03 | [`M7-UTF8.1-最小修复提案.md`](M7-UTF8.1-最小修复提案.md) | 改动清单 + `Utils.serializeJson` 草案 + fail-closed 校验 + 测试计划 + 兼容/回滚 |
| D04 | [`probes/probe-utf8.lua`](probes/probe-utf8.lua) | T3 实机探针（**待执行**）：能力指纹、两分支往返、码点/字节、Emoji 代理对、文件字节保真、非法 UTF-8 检测 |
| D05 | [`M7-UTF8.1-实施记录.md`](M7-UTF8.1-实施记录.md) | 阶段二实际改动（9 文件 +358/−8）、关键代码、上限论证、T0/T1 证据、回滚 |
| D06 | [`M7-UTF8.0-损坏数据救援指南.md`](M7-UTF8.0-损坏数据救援指南.md) | 症状识别 → 备份 → 自动救援 → 手工兜底 → 写回验收 → 禁止事项 |
| D07 | [`tools/repair-factory-nicknames.mjs`](tools/repair-factory-nicknames.mjs) | 救援脚本（自检 7/7），只改 nickname，默认不写回 |
| D08 | [`M7-UTF8.0-基线记录更正（Forge）.md`](M7-UTF8.0-基线记录更正（Forge）.md) | 「NeoForge」→「Forge 47.x」更正与磁盘证据（不改冻结基线） |
| **D09** | [`M7-UTF8.3-实机验收报告.md`](M7-UTF8.3-实机验收报告.md) | **Cobalt 实机验收**：U01–U15 矩阵、字节级证据表、拒绝路径、未覆盖项、现场回退 |
| **D10** | [`../M7-UTF8.4/sigils-v4.3-utf8.pkg`](../M7-UTF8.4/sigils-v4.3-utf8.pkg) | 重建的 CC 部署包（30 文件 / 435,773 B / SHA-256 `dab5048e…7b9bf39`），官方打包器 `unpack` 逐文件比对一致 |
| **D11** | [`../M7-UTF8.4/M7-UTF8.4-部署包重建记录.md`](../M7-UTF8.4/M7-UTF8.4-部署包重建记录.md) | 重建记录：**基线包 CRLF 缺陷**、**打包器 `package.config` 在 CraftOS 上崩溃**、实机容量实测 **≈991 KB**（旧稿 600 KB 已作废）与部署姿势、补丁清单与回滚 |
| **D12** | [`../M7-UTF8-总交付书.md`](../M7-UTF8-总交付书.md) | **总交付书**：审计→修复→测试→实机→打包全链结论合并，含风险表、文件索引、复现命令、变更控制 |
| — | [`../M7-UTF8.4/sigils-v4.3-packager.lua`](../M7-UTF8.4/sigils-v4.3-packager.lua) | 打过 1 行兼容补丁的打包器（PC 端产物逐字节等同于原版） |
| — | [`probes/harness_lupa.py`](probes/harness_lupa.py) | 探针的本地 dry-run 沙盒（ROM 语义 mock） |
| — | [`evidence/`](evidence/README.md) | 原始证据、读数、`cc-utf8.patch`、证据等级与局限 |

---

## 一句话结论

中文在 **CC 侧 `textutils.serializeJSON`（缺省未传 `unicode_strings`）** 就已损坏 —— 9 字节的「主仓库」被写成 43 字符的 `\u00E4\u00B8…`，浏览器立刻显示 `ä¸»ä»åº`，下次载入再被 `utf8.char` 放大成 18 → 36 → 72 字节。目标环境 **CC:Tweaked 1.120.2 ≥ 1.106.0**，选项可用（依据实机 jar 内 ROM 源码）。修复 = 6 处序列化入口统一走 `Utils.serializeJson`（能力探测 + 自动降级），加 fail-closed 昵称校验（拒绝 Emoji / 非法 UTF-8 / 超 24 码点 / 超 72 字节）。

---

## 环境记录

| 项 | 值 |
|---|---|
| MC / 加载器 | 1.20.1 / **Forge 47.x**（`cc-tweaked-1.20.1-forge-1.120.2.jar`，见 D08） |
| CC:Tweaked | **1.120.2**（jar SHA-256 `3eff8465…127a56`） |
| cct-live | `cct-live-1.20.1-0.3.0.jar`，桥 `127.0.0.1:47823` 在线；文件接口 403 → 改走「磁盘直读 + `/screen` 读屏 + `/power` 开关机」取证（见 D09） |
| 基线源码 | 167 文件 / 2,688,947 B |
| B0.1 zip | SHA-256 `beabe459…37f0cd` |
| 部署包 | `sigils-v4.3.pkg` 419,377 B，SHA-256 `e73fec63…9492bc`（**尚未重建**） |
| 测试栈 | Node 20 + Vitest（**235 用例**）、Python 3.13 + Lupa 2.8（Lua 5.5，**非 Cobalt**） |

---

## 已拍板的 4 件事（m00763）

1. **Emoji**：一律拒绝（任何码点 > U+FFFF）→ 已在 CC `batchValidation` 与 Web `nicknameError` 双处实现。
2. **昵称长度**：上限 **24 码点 / 72 UTF-8 字节**（24 汉字=72 B，与机器标题显示宽度吻合）→ 已实现，两侧同一组常量。
3. **历史损坏数据**：提供救援文档与脚本（D06/D07），**不自动执行**。
4. **文档更正**：同意，「NeoForge」→「Forge 47.x」→ 见 D08。

---

## 下一步

| 阶段 | 内容 | 状态 |
|---|---|---|
| M7-UTF8.1 | 6 处序列化入口 + 能力探测 + fail-closed + 单元测试 | ✅ 完成（D05） |
| M7-UTF8.2 | 自动化测试（U01–U15 中可在 Node/Lupa 完成的部分） | ✅ 完成：Lua 8 文件全绿（含 51 条 UTF-8 断言）、Vitest 235 用例、浏览器 E2E 5 个脚本 |
| M7-UTF8.3 | Cobalt 实机：改名 → 落盘比字节 → 刷新/重启/清空/繁体/BatchRequest/损坏恢复 | ✅ **完成并通过**（D09） |
| M7-UTF8.4 | 重建 `.pkg` + 逐文件解码比对 + 哈希清单 + 回滚说明 | 待做（代码已冻结，可从 `work/CC-v4.3` 重建） |

## 禁止事项（自我约束，供审查）

- 阶段一只写文档/探针/证据；阶段二只改 `../work/` 副本，**基线目录未写入任何字节**。
- 不改 Factory Schema / ID 规则 / 协议结构 / Session 语义 / Create 地址逻辑。
- Relay 零改动，不做字符集转换。
- 不把 Lupa / Node / Python 结果称为「实机通过」；U01–U15 的实机结论一律以 D09 为准，且 D09 明确标注了 IME 与 `CcUpdatedFactory` 两项未覆盖。
