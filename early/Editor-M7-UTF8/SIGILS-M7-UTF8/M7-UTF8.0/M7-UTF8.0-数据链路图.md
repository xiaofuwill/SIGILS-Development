# M7-UTF8.0 数据链路图与入口清单

配套：`M7-UTF8.0-审计报告.md`。本文件只描述**现状**（未修复），标出每个节点的数据形态与编码动作。

---

## 1. 全链路示意（一次"修改容器昵称"）

```
┌──────────────────────────── 浏览器（UTF-16 内存 / UTF-8 WASM 无关） ────────────────────────────┐
│ ① <input value={nicknameDraft}>
│      onChange → setNicknameDraft(e.target.value)          ← 无 filter、无 maxLength、无 composition 处理
│ ② 保存 → nicknameDraft.trim()  →  MachineEdit/GroupEdit { nickname }
│ ③ JSON.stringify({...})  →  \uXXXX 转义只用于控制字符；中文原样为 UTF-8 字节
└───────────────────────────────────────────┬───────────────────────────────────────────────────┘
                                            │ WebSocket text frame（UTF-8，浏览器负责编码）
┌───────────────────────────────────────────▼───────────────────────────────────────────────────┐
│ Relay（Node 20, apps/server）                                                                 │
│ ④ raw.toString()                → JS string（UTF-8 解码，无损）                                │
│ ⑤ JSON.parse(rawText)           → 对象                                                        │
│ ⑥ sendJson = JSON.stringify(v)  → 再编码为 UTF-8 帧（等价往返，不 trim / 不转换 / 不 NFC）      │
│    ⚠ 不持久化 Factory，仅内存转发                                                              │
└───────────────────────────────────────────┬───────────────────────────────────────────────────┘
                                            │ WebSocket text frame（UTF-8）
┌───────────────────────────────────────────▼───────────────────────────────────────────────────┐
│ CC:Tweaked 电脑 #192（Cobalt Lua 5.1）                                                        │
│ ⑦ websocket.lua:259  ws.receive(8) → textutils.unserializeJSON(text)                          │
│     解码 \uXXXX → utf8.char(codepoint) → **Lua 字符串 = UTF-8 原始字节**            ✅          │
│ ⑧ batchValidation.lua  isOptionalString(nickname) → 只查 type == 'string'          ✅（无长度） │
│ ⑨ factory.lua mutation → 内存对象持有原始字节，并生成 diff（原文引用）              ✅          │
│ ⑩ ★★ factory.lua:125  pcall(textutils.serializeJSON, factory)   ← 无 options ★★   ❌ 首次损坏 │
│       每个 ≥0x7F 的字节 → "\u00XX"（Latin-1 语义）                                            │
│ ⑪ writeTextFile → fs.open('w') + handle.write + close             ✅ 字节原样落盘             │
│ ⑫ controller.lua:111/15/423  textutils.serializeJSON(response)   ← 无 options     ❌ 同样损坏  │
│ ⑬ 下次启动 sigils.lua:128  unserializeJSON(factory.json)                           ❌ 二次放大 │
│       "\u00E4" → utf8.char(0xE4) → 2 字节 ⇒ 每字节膨胀为 2 字节，逐轮翻倍                     │
└───────────────────────────────────────────┬───────────────────────────────────────────────────┘
                                            │ WebSocket text frame（纯 ASCII 的 \uXXXX 转义）
┌───────────────────────────────────────────▼───────────────────────────────────────────────────┐
│ 浏览器                                                                                        │
│ ⑭ JSON.parse  → "ä¸»ä»åº"（Latin-1 乱码字符串）                                     ❌ 显示乱码 │
│ ⑮ React 文本节点渲染（忠实显示坏数据；CSS 省略号截断显示，不切字节）                            │
└───────────────────────────────────────────────────────────────────────────────────────────────┘
```

**一句话**：⑦–⑨、⑪、⑭ 都是正确的；**⑩ 与 ⑫ 是唯一的根因点**，⑬ 是放大器。

---

## 2. 逐跳表

| # | 节点 | 代码位置 | 数据形态 | 编码动作 | 判定 |
|---|---|---|---|---|---|
| ① | 输入 | `apps/web/src/App.tsx` 昵称 `<input>`（机器/容器/管道） | JS string (UTF-16) | 无 | ✅ |
| ② | 提交前处理 | `App.tsx` `nicknameDraft.trim()` / `pipeNicknameDraft.trim()` | JS string | `trim()`（会吞 U+3000） | ⚠ |
| ③ | 序列化 | `useSigilsConnection.sendRequest` → `socket.send(JSON.stringify(...))` | JSON 文本 | 仅控制字符转义 | ✅ |
| ④ | Relay 收 | `apps/server/src/index.ts` `raw.toString()` | Buffer → string | UTF-8 解码 | ✅ |
| ⑤ | Relay 解析 | `JSON.parse(rawText)` | 对象 | — | ✅ |
| ⑥ | Relay 发 | `session-manager.ts` `sendJson` = `JSON.stringify` | JSON 文本 | UTF-8 编码 | ✅（等价往返） |
| ⑦ | CC 收包 | `sigils/websocket.lua:259` `unserializeJSON` | Lua string（UTF-8 字节） | `utf8.char(cp)` | ✅ |
| ⑧ | 校验 | `sigils/batchValidation.lua` `isOptionalString` | Lua string | 无 | ✅（但无长度/UTF-8 校验） |
| ⑨ | 变更 + diff | `sigils/factory.lua` machineEdit/groupEdit/pipeEdit | Lua string（原文） | 无 | ✅ |
| ⑩ | **落盘序列化** | **`sigils/factory.lua:125`** | ASCII `\u00XX` | **Latin-1 逐字节** | ❌ **根因** |
| ⑪ | 写文件 | `factory.lua` `writeTextFile` | 文本 | 无 | ✅ |
| ⑫ | **响应序列化** | **`sigils/controller.lua:15 / :111 / :423`** | ASCII `\u00XX` | 同上 | ❌ **根因** |
| ⑬ | 载入解析 | `sigils.lua:128` `unserializeJSON` | Lua string | `utf8.char` → 膨胀 ×2 | ❌ 放大器 |
| ⑭ | 浏览器解析 | `useSigilsConnection` 消息处理 → `JSON.parse` | JS string | — | ✅（忠实显示坏数据） |
| ⑮ | 渲染 | `App.tsx` / `factoryToFlow.ts` | DOM 文本 | 无 | ✅ |

---

## 3. 前端命名字段清单

| 字段 | 类型 | 归属 | 中文允许 | 参与 ID/匹配？ | 编辑入口 |
|---|---|---|---|---|---|
| `Machine.nickname` | `string?` | `machines[id]` | ✅ | ❌ | 检视面板「昵称」 |
| `Group.nickname` | `string?` | `groups[id]` | ✅ | ❌ | 检视面板「昵称」 |
| `Pipe.nickname` | `string?` | `pipes[id]` | ✅ | ❌ | 检视面板「管道名称」 |
| `Pipe.filter` | `string?` | `pipes[id]` | 技术上可以（如 `#forge:raw_materials/*`），但语法限 ASCII 标识符 | ❌（解析用途） | 检视面板「物品过滤表达式」 |
| `Pipe.mode` | `"natural"\|"spread"` | — | ❌ 枚举 | — | 建管道时决定 |
| `Machine.id` / `Group.id` / `Pipe.id` / `Slot.periphId` | `string` | — | ❌ **保持 ASCII** | ✅ 是主键 | 游戏端生成 / UUID |
| 会话码 | `string`（4 位大写 A–Z） | — | ❌ | ✅ | 输入框（已过滤） |

**空值语义**（现状）：`nickname: ""` 在 `factory.lua:428-431` 被解释为"删除昵称"（`diff[...] = {old, 0, 0}`）；前端 `trim()` 后再判空。中文不受影响，但"纯空白昵称"会变成清空。

**显示路径**：`factoryToFlow.ts` → `groupDisplayName(group)`（无昵称回落 `group.id`）、`MachineNode` 的 `.machine-title`（`title=` 属性给全值）；管道边标签 = `nickname + (filter ? \` (${filter})\` : '')`。全部走 React 文本节点，无 HTML 拼接。

---

## 4. Relay 编码处理清单

| 检查点 | 位置 | 结果 |
|---|---|---|
| 收到的帧 → 字符串 | `apps/server/src/index.ts`（`raw.toString()`） | UTF-8 解码，无损 |
| 解析 | `JSON.parse(rawText)` | 标准 JSON |
| 字段改写 | 全仓无 `trim`/`replace`/`normalize`/`toLowerCase` 作用于业务字符串（仅 `sessionId` 用 `isSigilsSessionCode` 校验） | 无 |
| 发送 | `session-manager.ts:105-113` `sendJson` → `JSON.stringify` | 等价往返 |
| 二次序列化 | 有（parse→stringify），语义等价，非字节透明 | 可接受 |
| 持久化 | 无（纯转发，内存队列 10 s） | 符合约束 |
| 大小上限 | `MAX_PAYLOAD_BYTES` = 104,857,600 | 与 UTF-8 无关 |

⇒ **Relay 不需要任何改动**。

---

## 5. CC JSON 序列化入口清单（本次审计的核心交付之一）

### 5.1 `textutils.serializeJSON` —— 6 处，全部无 options

| 文件:行 | 函数 | 用途分类 | 影响 |
|---|---|---|---|
| `sigils/factory.lua:125` | `saveFactory` | **Factory 文件** | 落盘即损坏；载入即放大 |
| `sigils/controller.lua:15` | `handleFactoryGet` | **WebSocket 消息（全量快照）** | 刷新/重同步后 UI 乱码 |
| `sigils/controller.lua:111` | `sendConfirmation` | **WebSocket 消息（确认 + diff）** | 保存后立刻乱码 |
| `sigils/controller.lua:423` | `commitFactory` 后广播 | **Delta（CcUpdatedFactory）** | 其他编辑者看到乱码 |
| `sigils/websocket.lua:44` | SessionClose 发送 | WebSocket 消息（会话） | 无用户文本 |
| `sigils/websocket.lua:70` | SessionCreate / SessionRejoin | WebSocket 消息（会话） | 无用户文本 |

> BatchRequest 的响应不另开序列化点：子请求的 diff 汇总后仍走 `controller.lua:111`，广播走 `:423`。因此"BatchRequest 响应"这一类**已被 111 覆盖**，但必须显式在测试里验证（见修复提案 §5）。

### 5.2 `textutils.unserializeJSON` —— 5 处

| 文件:行 | 用途 | 备注 |
|---|---|---|
| `sigils.lua:43` | 读配置 | 无用户文本 |
| `sigils.lua:128` | 载入 factory.json | **放大点**：`utf8.char` 把 Latin-1 转义变双字节 |
| `sigils/factory.lua:54` | `isFactoryHealthy` | 校验用；对损坏数据仍"健康"（因为语法合法） |
| `sigils/websocket.lua:80` | session 响应 | 无用户文本 |
| `sigils/websocket.lua:259` | 收包主入口 | 正确解码客户端发来的 `\uXXXX`/UTF-8 |

### 5.3 其他潜在字节敏感点（排查结果）

| 位置 | 行为 | 风险 |
|---|---|---|
| `sigils/logging.lua` `safeString` | `string.sub(v, 1, 200)` 按字节 | 切断多字节字符（仅日志） |
| `sigils/logging.lua` 行截断 | `string.sub(line, 1, 512)` | 同上 |
| `sigils/glob.lua` `MAX_PATTERN_BYTES = 256` | filter 表达式按**字节**限制 | 中文 filter 会更早触顶（合理） |
| `sigils/pipe.lua` / `filter.lua` | 只处理 filter 字符串 | 不接触昵称 |
| `sigils.lua` 启动日志 | `LOGGER:info(...)` 拼接 | 中文进日志可读（Cobalt 终端本身 UTF-8 支持取决于字体，但字节不损） |

---

## 6. Factory 文件读写清单

| 文件 | 生产者 | 内容 | 字节来源 |
|---|---|---|---|
| `factory.json` | `saveFactory`（temp → live） | 全量工厂 | `serializeJSON` 输出（**损坏点**） |
| `factory.json.tmp` | 同上（中间态） | 同上 | 同上 |
| `factory.json.prev` | 成功写入后旧 live | 上一版 | `fs.move`（字节原样） |
| `factory.json.bak` | `backupFactory` | 最近一次健康快照 | `fs.copy` / `copyAndVerify`（字节原样，逐字节校验） |
| `factory.json.bak.tmp` | 备份中间态 | — | 同上 |
| `factory.json.bak.prev` | 备份轮换 | — | 同上 |
| `factory.json.corrupt-backup-<epoch>` | 损坏归档 | 原始损坏内容 | copy，**不做任何解析/重写** ✔ |
| `recovered-from-<…>` | 恢复归档 | 被替换的文件 | copy ✔ |

**关键结论**：备份与归档链路是"字节搬运"，不会二次编码；损坏发生在更早的序列化。**修复后这些保护逻辑不需要任何改动**（符合 01 §"不得削弱 M6.2.2.4.4 恢复保护"）。

---

## 7. 复现最小用例（供阶段四实机使用）

请求（编辑器 → CC）：

```json
{ "type": "PipeEdit", "reqId": "...", "pipeId": "<existing>", "edits": { "nickname": "主仓库" } }
```

| 观察点 | 未修复 | 修复后 |
|---|---|---|
| 响应 `diff` 中的 `nickname` | `"\u00E4\u00B8\u00BB\u00E4\u00BB\u0093\u00E5\u00BA\u0093"` | `"\u4E3B\u4ED3\u5E93"` |
| 浏览器显示 | `ä¸»ä»åº` | `主仓库` |
| `factory.json` 文本 | 43 字符的 `\u00XX` 串 | 18 字符的 `\u4E3B…` 串 |
| 载入后内存字节 | 18 B（`C3 A4 C2 B8 …`） | 9 B（`E4 B8 BB E4 BB 93 E5 BA 93`） |
| 第二轮保存 | 36 B | 9 B（不变） |
