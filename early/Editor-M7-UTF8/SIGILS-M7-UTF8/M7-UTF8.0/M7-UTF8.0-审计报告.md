# M7-UTF8.0 源码审计报告

- 阶段：M7-UTF8.0（只读审计，**未修改任何业务代码**）
- 基线：`SIGILS-M6.2.2.4.4-源码候选`（167 文件 / 2,688,947 字节）
- 审计日期：2026-11-14
- 结论一句话：**中文在 CC 侧的 `textutils.serializeJSON`（缺省选项）就已经损坏，不是输入、传输或显示问题；目标版本 1.120.2 支持 `unicode_strings`，最小修复是 6 处序列化入口改走一个带选项的辅助函数。**

---

## 0. 结论摘要

| # | 结论 | 证据等级 |
|---|------|----------|
| 1 | 首个损坏点 = CC 侧 JSON 序列化（缺省把 Lua 字节串按 Latin-1 逐字节转 `\u00XX`），涉及 6 处调用，全部未传 options | T0（源码）+ T1（算法模拟） |
| 2 | 损坏不是"只显示错"：文件里落盘的就是 Latin-1 转义，**下一次载入会把每个中文字节膨胀成 2 字节**，`主仓库` 9 B → 18 B → 36 B → 72 B 逐轮翻倍，不可逆 | T1 |
| 3 | 目标环境 CC:Tweaked **1.120.2**（≥ 1.106.0），`unicode_strings` **可用**；依据是实机 jar 内 ROM 源码，不是经验或文档 | T0 |
| 4 | 浏览器、Relay 全程 UTF-8，且 JS 侧不丢字节：Relay 只做 `toString()`→`JSON.parse`→`JSON.stringify` 等价往返，无字符集转换、无 trim、无二次编码 | T0 |
| 5 | 修复后写出的文件仍是**纯 ASCII JSON**（`"主仓库"` → `"\u4E3B\u4ED3\u5E93"`），协议零变更、Schema 零变更，旧版本 CC 也能正确读回；ASCII 数据输出与修复前**逐字节相同** | T1 |
| 6 | 唯一高危未知项：**Emoji（码点 > U+FFFF）**。修复分支会输出代理对 `\uD83D\uDCE6`，而 ROM 解码侧 `utf8.char(0xD83D)` 是非法码点，可能让整条消息/整个 factory.json 解析失败 → 必须先用 T3 探针确认，再决定是否拒绝 Emoji | T1（模拟 BROKEN，待 T3） |
| 7 | 现存实机数据无中文（抓帧 `factory-live.json` 9,103 B，highBytes = 0，昵称全 ASCII）→ **不需要数据迁移**，修复不会破坏任何在网数据 | T2（历史抓帧） |

---

## 1. 基线与证据分级

### 1.1 基线标识

| 项 | 值 |
|---|---|
| 基线源码目录 | `SIGILS-M6.2.2.4.4-源码候选`，167 文件 / 2,688,947 字节 |
| 源码 SHA-256 清单 | 包内 `SHA256-MANIFEST.txt` 166 条，**166/166 校验通过**；另有独立复算清单 |
| 基线发布 zip | `SIGILS-基础基准包 B0.1.zip` 1,216,566 B，SHA-256 `beabe459fdff9d7b7e60a32c94534989e1292a091a4263ec4ad5d980ff37f0cd` |
| CC 部署包 | `sigils-v4.3.pkg` 419,377 B，SHA-256 `e73fec63430cfdfa01aa265740e45e3dbd31301bbd6187185e7aa1e24f9492bc` |
| Minecraft | 1.20.1 |
| 加载器 | **Forge 47.x**（`cc-tweaked-1.20.1-forge-1.120.2.jar` 的 `mods.toml` 声明 `loaderVersion="[47,48)"`、forge `[47.1.0,48)`） |
| CC:Tweaked | **1.120.2**（`D:\PCL2\Snapshot 2.10.2\.minecraft\versions\HBF\mods\cc-tweaked-1.20.1-forge-1.120.2.jar`，3,094,970 B，SHA-256 `3eff8465261958c834b386152b6a76f4910be6bfa9e7dee9a7adc42120127a56`） |
| cct-live 桥 | `cct-live-1.20.1-0.3.0.jar`，`mods.toml` 把 CC:T 钉在 `versionRange="[1.120.2]"`（独立佐证版本） |

> **审计发现（需更正记录）**：M6.2.2.4.4 实机报告写的是 "NeoForge"，但 mods 目录里是 `-forge-` 版 CC:T，加载器链路为 Forge 47.x。本报告以 jar 的 `mods.toml` 为准。请在下一版文档里更正，避免把"已验证于 Forge"写成"已验证于 NeoForge"。

### 1.2 证据等级（沿用 05 规范）

| 等级 | 含义 | 本次是否执行 |
|---|---|---|
| T0 | 静态源码 / 文件哈希 | ✅ 全面执行 |
| T1 | 单元测试 / 算法模拟（Lupa、Node） | ✅ 已执行（`evidence/utf8-roundtrip.mjs`） |
| T2 | 浏览器 E2E（headless Edge + 假 CC） | ⚠️ 部分（用 M6 抓帧与既有 227 单元测试作为回归基线） |
| T3 | 目标 CC:T 实机（Cobalt） | ❌ **未执行**；探针已备（`probes/probe-utf8.lua`） |
| T4 | MC + Create 联动 | ❌ 未执行 |
| T5 | 性能 | ❌ 未执行 |

**任何本报告的结论都不得表述为"实机通过"。** 阶段一不做 T3，是因为指导文件要求先审计、后修复、再实机验收，且当前 cct-live 桥的文件接口返回 403（见 §7.3）。

---

## 2. 审计范围与方法

| 面 | 方法 | 覆盖 |
|---|---|---|
| Web Editor | grep + 逐行读取 `App.tsx` / `useSigilsConnection.ts` / `factoryToFlow.ts` | 输入组件 4 个、JSON 出入口、WS 收发、Delta/BatchRequest 处理 |
| Relay (`apps/server`) | 逐行读取 `index.ts` / `session-manager.ts` | WS 收发、JSON 编解码、会话校验 |
| CC Controller | grep 全仓 `serializeJSON` / `unserializeJSON` / `#` / `sub(` | 21 个 Lua 模块、6 处序列化、5 处反序列化 |
| Factory 文件与恢复 | 逐行读取 `factory.lua` 写/读/备份/恢复链 | `.json`/`.tmp`/`.prev`/`.bak`/`.bak.tmp`/`.bak.prev`/corrupt-backup |
| 版本能力 | 解包实机 jar，读 ROM `textutils.lua` 源码 | 序列化/反序列化算法、`@changed` 版本标记 |

---

## 3. 关键发现

### F-01（P0）全部 6 处 `serializeJSON` 均未传 `options`

| 文件:行 | 函数 | 用途 | 含用户文本？ |
|---|---|---|---|
| `sigils/factory.lua:125` | `saveFactory` | **写 factory.json 落盘** | ✅ 昵称 |
| `sigils/controller.lua:15` | `handleFactoryGet` | FactoryGet 响应（全量快照） | ✅ 昵称 |
| `sigils/controller.lua:111` | `sendConfirmation` | 所有变更的确认响应，**携带 diff** | ✅ 昵称（diff 里） |
| `sigils/controller.lua:423` | `commitFactory` 之后 | CcUpdatedFactory 广播，携带 diff | ✅ 昵称（diff 里） |
| `sigils/websocket.lua:44` | SessionClose 发送 | 会话控制 | ❌ |
| `sigils/websocket.lua:70` | SessionCreate/SessionRejoin | 会话建立 | ❌ |

指导文件警告的"只修 Factory 保存、漏掉网络响应/Delta/BatchRequest"在这里是**真实存在**的风险：只要漏掉 `controller.lua:111`/`:423`，用户保存后 UI 立刻显示乱码（即使文件是好的），反之只修网络不修文件则重启后数据被放大。**6 处必须一起改。**

### F-02（P0）缺省序列化是"逐字节 Latin-1 转义"

ROM `textutils.lua` 原文（实机 jar 内，SHA-256 `cf5aafbb…`）：

```lua
-- line 411-413
local function hexify(c) return ("\\u00%02X"):format(c:byte()) end
-- line 429-430
serializeJSONString = function(s, options)
  if options and options.unicode_strings and s:find("[\x80-\xff]") then  -- 修复分支：按码点
    ...
-- line 447-448（无 options 时走这里）
('"%s"'):format(s:gsub("[\0-\x1f\"\\]", map):gsub("[\x7f-\xff]", hexify))
```

即：`主`（3 字节 `E4 B8 BB`）被写成 `\u00E4\u00B8\u00BB` —— 每个**字节**一个转义，语义上是 Latin-1 字符而非"主"。

### F-03（P0）CC 自己的解码器会把 Latin-1 转义重新编码成 UTF-8

ROM 解码侧（line 586-589）：

```lua
if c == "u" then ... buf[n] = utf8.char(tonumber(num_str, 16)) end
```

`\u00E4` → 码点 U+00E4 → `utf8.char(0xE4)` → **2 字节** `C3 A4`。

于是"1 个中文字节 → 1 个 Latin-1 字符 → 2 个 UTF-8 字节"，每保存/载入一轮就翻倍。

### F-04（P0）量化：`主仓库` 的完整损坏链

| 轮 | 形态 | 字节数 |
|---|---|---|
| 0 | 内存中 `主仓库` | 9 |
| 1 | 落盘 `"\u00E4\u00B8\u00BB\u00E4\u00BB\u0093\u00E5\u00BA\u0093"`（43 字符，纯 ASCII） | 9 → 文件 43 字节文本 |
| 2 | 载入解析后内存值 `ä¸»ä»åº` | **18** |
| 3 | 再保存再载入 | **36** |
| 4 | 再一轮 | **72** |

浏览器侧在**第 1 轮就可见**：`JSON.parse('"\\u00E4\\u00B8\\u00BB"')` = `ä¸»` → UI 直接显示 Latin-1 乱码。所以"保存后立刻变乱码"与"重启后越来越长"是**同一个根因的两个阶段**。

### F-05（P1）ASCII 完全不受影响

缺省分支对 `[\x7f-\xff]` 才做 `hexify`，ASCII 走原样；`unicode_strings` 分支对 ASCII 也走 `elseif code < 0x20 or code >= 0x7F` 以外的直通。T1 脚本对 7 组样本逐字节比对：**ASCII 样本两分支输出完全相同**。这是"修复零回归"的关键依据。

### F-06（P0）前端没有任何字符校验，也没有长度上限

| 位置 | 现状 | 风险 |
|---|---|---|
| `App.tsx` 昵称输入（机器/容器/管道） | `value={draft} onChange={set(e.target.value)}`，**无 maxLength / 无字符过滤 / 无 composition 处理** | 任意长度、任意码点可入协议 |
| `App.tsx` 过滤表达式 | 同上 | 但 filter 另有 256 UTF-8 字节上限（CC 侧） |
| 保存动作 | `nicknameDraft.trim()` | JS `trim()` 会吃掉 U+3000（全角空格）→ 纯全角空格昵称被当成"清空" |
| 会话码输入 | `toUpperCase().replace(/[^A-Z]/g,'').slice(0,4)` | 唯一有约束的输入，符合 ASCII 规则 |

结论：前端**不需要**为了"不丢字"改代码；需要的是"超长/非法输入的处理策略"（见修复提案 §4）。

### F-07（P1）CC 侧对昵称只校验类型，不校验长度/字节/UTF-8

`sigils/batchValidation.lua` 中 `isOptionalString(value) = value == nil or type(value) == 'string'`，允许字段白名单含 `nickname`、`filter`、`x`、`y`。⇒ 一个 100 MB 的 payload（Relay 上限）理论上能塞进昵称，落盘后写满磁盘、拖垮日志与 diff。这是**既有**问题，不是中文引入的，但中文专项必须给出明确策略（拒绝 or 限制），否则"不得静默截断"与"没有限制"互相矛盾。

### F-08（P2）日志按字节截断，会切断多字节字符

`sigils/logging.lua`：`MAX_FIELD_LENGTH = 200`、`MAX_LINE_BYTES = 512`，用 `string.sub(valueString, 1, MAX_FIELD_LENGTH)` 与 `string.sub(line, 1, MAX_LINE_BYTES)` —— **按字节**切，中文可能被切成半个字符，产生非法 UTF-8 行。仅影响日志可读性，不影响 Factory 数据；修复优先级 P2，可只做"切到边界"的安全截断。

### F-09（P1）`serializeJSON` 本身**不校验** UTF-8

ROM 的两个分支都只做转义、不做合法性校验：非法字节（例如被截断的三字节序列 `E4 B8`）照样被写成 `\u00E4\u00B8`。因此"必须明确拒绝非法 UTF-8"**不能依赖 CC 的序列化器**，必须在 `batchValidation` 用 `utf8.len` 前置校验（`utf8.len` 返回 `nil, badPos` 可直接用于报错定位；探针 G 段已在 Lupa 下验证该行为）。这也意味着：当前实现如果收到半个字符，会**静默写入**非法内容，直到某次解析或显示才暴露。

---

## 4. 损坏节点定位（对应 02 §F 第 1、2 问）

```
[浏览器] UTF-16 --JSON.stringify--> UTF-8 帧        ✅ 正确
[Relay ] toString()→JSON.parse→JSON.stringify      ✅ 等价往返，无转换
[CC    ] ws.receive → unserializeJSON              ✅ 正确（\u4E3B 类转义正常）
[CC    ] batchValidation 类型校验                   ✅ 放行原文
[CC    ] factory 内存对象                           ✅ 原始 UTF-8 字节
[CC    ] ★ serializeJSON 无 options ★               ❌ 首次损坏：字节→Latin-1 转义
[CC    ] fs.open('w') + write                       ✅ 字节原样写（损坏内容已定）
[CC    ] 下次载入 unserializeJSON → utf8.char       ❌ 二次放大：每字节×2
[浏览器] JSON.parse → 文本节点                       ✅ 忠实显示（显示的是坏数据）
```

- **首次损坏节点**：CC 侧 JSON **序列化**（`factory.lua:125` 与 `controller.lua:15/111/423`）。
- **不是**输入、传输、文件写入或显示的问题：这四段都能原样搬运字节。
- **次生损坏**：反序列化（`utf8.char`）把 Latin-1 转义变成 UTF-8 双字节，导致文件逐轮膨胀且不可逆。

---

## 5. 逐层清单（对应 02 §B–§E）

### 5.1 Web Editor（§B）

| 检查项 | 结论 |
|---|---|
| 人类可读命名字段 | `Machine.nickname`、`Group.nickname`、`Pipe.nickname`、`Pipe.filter`（用户表达式）；`Pipe.mode` 是枚举 `natural`/`spread` |
| 输入组件 | `App.tsx` 昵称输入 ×3（机器/容器/管道）、过滤表达式 ×1、会话码 ×1、服务端地址 ×1、导入文件 ×1 |
| IME composition | **未处理**（无 `onCompositionStart/End`）。React 受控输入通常不会丢字，但需 T2/U01 用真实输入法事件验证 |
| `JSON.stringify/parse` | `useSigilsConnection` 负责收发；无手动转义；无 `unescape`/`decodeURIComponent` 等可疑调用 |
| Delta 与 BatchRequest | 走同一 `sendRequest`；`jsondiffpatch` 只做结构 patch，不做字符串改写 |
| 字符/字节/显示长度限制 | **全部缺失**（见 F-06）；显示用 CSS 省略号，不切字节（安全） |
| 搜索/排序/过滤/渲染 | 目前**没有**本地搜索与排序（M7.1 才有）；渲染走 React 文本节点，无 `dangerouslySetInnerHTML` → 无注入面 |

### 5.2 Relay（§C）

| 检查项 | 结论 |
|---|---|
| WS 收发与 JSON 编解码入口 | `apps/server/src/index.ts`：`raw.toString()` → `JSON.parse(rawText)`；`session-manager.ts:105-113` `sendJson` → `JSON.stringify(value)` |
| 是否 trim/替换/编码/规范化 | **无**。不 trim、不改字段、不做 NFC/NFD、不 `encodeURIComponent` |
| 是否二次序列化 | 是（解析后重新 `JSON.stringify`），但这是**等价往返**：非 ASCII 在线上是原始 UTF-8 字节，不是转义；字符串值语义不变。**注意**：正因为是等价往返，修复后 CC 发出的 `\u4E3B` 转义在 Relay 会被解码成 `主` 再重编码为 UTF-8 字节 —— 也正确 |
| 是否持久化 Factory | **不持久化**，仅内存转发；`MAX_PAYLOAD_BYTES` 默认 100 MB |

⇒ **Relay 零改动**（符合"只透明转发"的约束）。唯一需要注意的是：Relay 的"透明"是指语义透明，不是字节日透明；但两种形态（原始 UTF-8 或 `\uXXXX`）都能被浏览器与 CC 正确解析，因此不构成风险。

### 5.3 CC Controller（§D）

- `serializeJSON` 6 处：见 F-01 表（全部无 options）。
- `unserializeJSON` 5 处：`sigils.lua:43`（config）、`sigils.lua:128`（factory.json 载入）、`factory.lua:54`（`isFactoryHealthy`）、`websocket.lua:80`（session 响应）、`websocket.lua:259`（收包）。
- WS 收包：`ws.receive(8)` → `unserializeJSON`，无 trim、无编码转换、无长度上限。
- Delta / BatchRequest：diff 由 `factory.lua` 各 mutation 生成（原文引用），`controller.lua:109-117` 统一 `sendConfirmation` 回传；BatchRequest 的子请求走同一条 diff 聚合路径，因此**修复 111 与 423 两处即覆盖 Delta 与 BatchRequest 的响应**。
- 日志：`safeString` / 行截断按字节 → F-08。

### 5.4 Factory 文件与恢复（§E）

| 检查项 | 结论 |
|---|---|
| 写入字节 | `writeTextFile` = `fs.open(path,'w')` + `handle.write(contents)` + close，**无换行/编码转换**；损坏发生在 `serializeJSON` 之前 |
| 读取与解析 | `factoryJsonFile:read('a')` → `unserializeJSON` → `updateWithPeriphChanges` → `saveFactory` → `backupFactory`（读后立刻回写，所以载入即放大） |
| `.bak` / `.tmp` / `.prev` | 备份链 `writeBackupFrom` → `copyAndVerify`（逐字节比较）→ `promoteBackup`；`fs.copy` 复制**字节**，不会二次编码 ✔ |
| 损坏归档 | `factory.json.corrupt-backup-<epoch>`、`recovered-from-*`；`copyAndVerify` 保证归档与原始字节一致 ✔ |
| 恢复路径是否重新序列化 | **否**：恢复是文件级 copy/move，不经过 JSON 往返 ✔ |
| M6.2.2.4.4 恢复保护 | 完好：healthy live 永不被陈旧 `.tmp`/`.prev` 覆盖；只有 live 缺失或不健康才回滚。**本次修复不触碰这段逻辑** ✔ |

---

## 6. 02 §F 七问

**1. 中文在哪个链路节点首次损坏？**
CC 侧 JSON 序列化。`factory.lua:125`（落盘）与 `controller.lua:15/111/423`（响应与 Delta）四处任一生效即损坏；网络与浏览器只做忠实搬运。

**2. 是输入、JSON 序列化、传输、Lua 解码、文件写入还是显示问题？**
**序列化**问题（缺 `unicode_strings`）。传输、文件写入、显示均正确。`utf8.char` 解码是**次生放大**环节，不是首因。

**3. 是否能用原始字节或消息帧复现？**
可以，且已有最小复现：
- 输入：一次 `PipeEdit { edits: { nickname: "主仓库" } }`。
- 期望（修好后）：响应里是 `"nickname":"\u4E3B\u4ED3\u5E93"`；当前（未修）是 `"nickname":"\u00E4\u00B8\u00BB..."`。
- T1 模拟已复现三轮翻倍（`evidence/utf8-roundtrip.txt`）；T3 消息帧抓取待实机阶段执行。

**4. `unicode_strings` 是否可用？依据是什么？**
可用。目标 CC:Tweaked **1.120.2**（实机 jar + cct-live 的 pin 双重确认），ROM `textutils.lua` 第 910 行 `@changed 1.106.0 Added options overload and unicode_strings option`，且第 429-430 行存在 `if options and options.unicode_strings` 分支。⇒ 1.120.2 ≥ 1.106.0，满足门槛。依据是**实机 jar 内源码**，不是文档推测。

**5. 最小修复涉及哪些文件和函数？**
- `sigils/utils.lua`：新增 `serializeJson(value)` + 能力探测（+ 导出）。
- `sigils/factory.lua:125` `saveFactory`。
- `sigils/controller.lua:15` `handleFactoryGet`、`:111` `sendConfirmation`、`:423` CcUpdatedFactory 广播。
- `sigils/websocket.lua:44`、`:70`（统一入口，零行为变化，可选）。
- `sigils/batchValidation.lua`：仅在"能力不可用"时对非 ASCII 昵称 fail-closed（防静默损坏）。
详见 `M7-UTF8.1-最小修复提案.md`。

**6. 是否有协议、Schema 或旧数据兼容性风险？**
- 协议：**无变更**。JSON 仍是纯 ASCII 文本，仍带 `reqId`/`respondingTo`，Relay 无需改。
- Schema：**无变更**，仍是 `Machine/Group/Pipe` 的 `nickname?: string`。
- 旧数据：现存实机数据无中文（highBytes=0）→ 无需迁移。修复后写入的 `\u4E3B…` 形式，**旧版 CC 也能正确读回**（解码器未改），因此可回滚。
- 已损坏数据：若某台机器已经存过中文，文件里已是 Latin-1 转义且原始字节已丢失，**修复不能让它们自动复原**；本提案明确不做自动"抢救"，只给出人工流程（见提案 §6）。

**7. 如何验证修复且不影响 ASCII？**
四层，缺一不可：
1. **单元**：断言 6 处都走 `Utils.serializeJson`，且调用时带了 `unicode_strings`（现有 `controllerBatch.test.lua:126-130` 的 stub 只收一个参数，必须同步改成收 `(value, options)` 并断言 options）。
2. **往返**：`save → load` 字节恒等，中文样本一轮不增；ASCII 样本一轮不增。
3. **字节级回归**：同一份 ASCII factory，用修复前/修复后两版序列化，**输出必须逐字节相同**（T1 脚本已对 7 组样本验证过算法等价性，修复后要用真实代码再跑一遍）。
4. **实机**：Cobalt 探针（`probes/probe-utf8.lua`）+ 拉取 `factory.json` 比对原始字节 + UI 刷新 + CC 重启（U05–U08）。

---

## 7. 风险与未知

| # | 项 | 等级 | 说明 / 处置 |
|---|---|---|---|
| R-01 | Emoji（> U+FFFF）经修复分支产生代理对 `\uD83D\uDCE6`；解码侧逐个 `utf8.char(0xD83D)` | **高** | 两种可能后果都不可接受：(a) 抛错 → 整条消息/整个 factory.json 解析失败；(b) 不抛错但产出 `ED A0 BD` 这类**非法 UTF-8 字节**（Lua 5.5 实测即如此，见探针 dry-run E 段）→ 静默污染数据。Cobalt 行为未知，**必须 T3 确认**；确认前在前端与 `batchValidation` 拒绝 > U+FFFF 码点 |
| R-02 | 已损坏的历史数据无法自动复原 | 中 | 不做静默改写；提供人工流程（提案 §6），由用户决定是否执行 |
| R-03 | 昵称无长度上限（既有问题，中文放大） | 中 | 提案给出"按 UTF-8 字节拒绝"的阈值方案，需用户拍板阈值 |
| R-04 | 日志按字节截断产生非法 UTF-8 行 | 低 | P2，可独立修复 |
| R-05 | `trim()` 吞掉 U+3000，纯全角空格昵称变成清空 | 低 | 提案给出"只 trim ASCII 空白"的替代，或不改（属既有行为） |
| R-06 | M6 报告写 NeoForge，实为 Forge 47.x | 低 | 文档更正，不影响代码 |
| R-07 | cct-live 文件接口当前返回 403 | 中 | 影响 T3 取证与"拉取 factory.json 比对字节"这一步；需在阶段四前恢复（见 §7.3） |
| R-08 | 测试用 Lupa(Lua 5.5) ≠ Cobalt | 已知 | Lua 5.5 的 `utf8` 与 Cobalt 行为可能有差异，任何 Lua 级结论都要标注 `Lua 5.5, 非 Cobalt` |

### 7.3 关于 cct-live

- 桥在 `127.0.0.1:47823` 在线（PID 45884，会话 `20261114-103512-903-…`），`GET /computers` 返回 200 且列出电脑 #192（`on: true`, `pos: [226,-60,-325]`, `attached: false`）。
- `POST /computers/192/files`（`{"op":"read","path":"sigils-log.txt"}`、`{"op":"list"}`、带 `instance` 字段）**一律 403 空响应**；token 文件 `…/cct-live/token.txt` 有效（root 无 token 时是 401）。
- 推断：文件通道需要"挂载/授权"（所有电脑 `attached: false`），或该版本对文件操作有额外 scope。**不影响阶段一结论**（阶段一不依赖实机取数），但阶段四的"文件字节比对"必须先解决。

---

## 8. 阶段一结论与下一步

- ✅ 已定位根因、量化损坏、确认版本能力、给出最小修复面。
- ✅ 未修改任何业务代码；基线 167 文件哈希不变。
- ⏸ 等待批准后进入阶段二（`M7-UTF8.1`，6 处序列化入口 + 能力探测 + fail-closed）。
- 🔬 阶段四前需解决：R-01（Emoji 代理对）、R-07（cct-live 403）。

**待用户决策**（不决策则按括号内默认执行）：

1. Emoji：T3 确认前是否先**一律拒绝** > U+FFFF？（默认：先拒绝，探针确认安全后再放开）
2. 昵称长度上限：是否引入"UTF-8 字节 > 256 拒绝"？（默认：引入，与 filter 的 256 字节上限对齐）
3. 已损坏历史数据：是否需要人工救援流程文档？（默认：提供文档，不自动执行）
4. 是否同意把 M6 报告的"NeoForge"更正为"Forge 47.x"？
