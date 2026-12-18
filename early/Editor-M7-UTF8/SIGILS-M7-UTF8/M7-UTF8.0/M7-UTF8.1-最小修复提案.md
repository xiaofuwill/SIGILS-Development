# M7-UTF8.1 最小修复提案

**状态：提案，未实施。** 需用户批准后进入阶段二。
目标：在**不修改** Factory Schema、ID 规则、协议结构、Session 语义、Create 地址逻辑的前提下，让中文昵称可靠、可持久化、可恢复。

---

## 1. 根因与修复原理（一图）

```
现在：  Lua string（UTF-8 字节） --serializeJSON(无 options)-->  "\u00E4\u00B8\u00BB"   ← 按字节 Latin-1
修复：  Lua string（UTF-8 字节） --serializeJSON(unicode_strings)-->  "\u4E3B"          ← 按码点
```

- 输出**仍是纯 ASCII JSON**（`\uXXXX` 转义），所以：协议不变、Relay 不变、`.pkg` 之外的东西不变、wire 上没有裸 UTF-8 字节风险。
- 解码侧（ROM `unserializeJSON`）**不改**：`utf8.char(0x4E3B)` → `主` 的 3 字节原样。
- **ASCII 字符串走的是同一个 `else` 分支**：修复前后输出逐字节相同 → 零回归。

---

## 2. 改动清单（6 处调用 + 1 个辅助 + 1 个校验）

| # | 文件 | 函数/位置 | 改动 | 必要性 |
|---|---|---|---|---|
| 1 | `sigils/utils.lua` | 新增 `detectUnicodeStrings` / `serializeJson` / `containsNonAscii` / `isValidUtf8`，并导出 | 新增能力探测 + 唯一序列化入口 | **必须** |
| 2 | `sigils/factory.lua` | `saveFactory` line 125 | `pcall(textutils.serializeJSON, factory)` → `pcall(Utils.serializeJson, factory)` | **必须**（落盘） |
| 3 | `sigils/controller.lua` | `handleFactoryGet` line 15 | 同上（快照响应） | **必须** |
| 4 | `sigils/controller.lua` | `sendConfirmation` line 111 | 同上（确认 + diff） | **必须** |
| 5 | `sigils/controller.lua` | CcUpdatedFactory 广播 line 423 | 同上（Delta） | **必须** |
| 6 | `sigils/websocket.lua` | line 44 / 70 | 同上（会话消息，无用户文本） | 建议（单一路径，零行为变化） |
| 7 | `sigils/batchValidation.lua` | 昵称校验分支 | 能力不可用或非法 UTF-8 时 fail-closed | **必须**（防静默损坏） |

不改动：`websocket.lua` 收发逻辑、`factory.lua` 备份/恢复链、`sigils.lua` 载入链、所有 `unserializeJSON`、Relay、前端（除可选的输入校验）。

---

## 3. 代码草案

### 3.1 `sigils/utils.lua`（新增，末尾导出表加 4 项）

```lua
---探测当前 CC:Tweaked 是否支持 serializeJSON 的 unicode_strings 选项（1.106.0+）
---用"主"(E4 B8 BB) 做指纹：支持时输出 "\u4E3B"，不支持时输出 "\u00E4\u00B8\u00BB"
---@return boolean supported
local function detectUnicodeStrings()
  local probe = '\xE4\xB8\xBB'
  local ok, encoded = pcall(textutils.serializeJSON, probe, { unicode_strings = true })
  if not ok or type(encoded) ~= 'string' then return false end
  return encoded:find('\\u4E3B', 1, true) ~= nil
end

local SUPPORTS_UNICODE_STRINGS = detectUnicodeStrings()

---当前版本能否安全持久化非 ASCII 文本
---@return boolean
local function canPersistUnicode()
  return SUPPORTS_UNICODE_STRINGS
end

---唯一的 JSON 序列化入口（全仓 serializeJSON 都必须走这里）
---@param value any
---@return string
local function serializeJson(value)
  if SUPPORTS_UNICODE_STRINGS then
    return textutils.serializeJSON(value, { unicode_strings = true })
  end
  return textutils.serializeJSON(value)
end

---是否含非 ASCII 字节（0x80-0xFF）
---@param value string
---@return boolean
local function containsNonAscii(value)
  return value:find('[\128-\255]') ~= nil
end

---校验并返回码点数；非法 UTF-8 返回 nil, 首个非法字节位置
---@param value string
---@return number|nil codePoints
---@return number|nil badPosition
local function utf8Length(value)
  if type(value) ~= 'string' then return nil, 1 end
  if type(utf8) ~= 'table' or type(utf8.len) ~= 'function' then
    -- 兜底：Cobalt 缺少 utf8.len 时只做 ASCII 判定，非 ASCII 视为不可校验
    return (containsNonAscii(value) and nil or #value), (containsNonAscii(value) and 1 or nil)
  end
  local ok, count, badPos = pcall(utf8.len, value)
  if not ok then return nil, 1 end
  if count == nil then return nil, badPos end
  return count, nil
end

return {
  -- …原有导出保持不动…
  canPersistUnicode = canPersistUnicode,
  serializeJson = serializeJson,
  containsNonAscii = containsNonAscii,
  utf8Length = utf8Length,
}
```

要点：
- 探测只在**模块加载时**跑一次，无运行时开销。
- `pcall` 包裹，老版本即使 `serializeJSON` 不接受第二参数也只是被忽略 → 探测返回 false，走原路径，不会崩。
- 不引入外部依赖，不用 `#` 当字符数。

### 3.2 `sigils/factory.lua:125`

```lua
-- before
local encodeOk, json = pcall(textutils.serializeJSON, factory)
-- after
local encodeOk, json = pcall(Utils.serializeJson, factory)
```
（`factory.lua` 已在 line 121 使用 `Utils.absolutePathTo`，无需新增 require。）

### 3.3 `sigils/controller.lua:15 / :111 / :423`

```lua
-- :15  handleFactoryGet
sendMessage(Utils.serializeJson(factoryGetRes))

-- :111 sendConfirmation
local encodeOk, encoded = pcall(Utils.serializeJson, response)

-- :423 CcUpdatedFactory 广播
local encodeOk, encoded = pcall(Utils.serializeJson, {
  type = 'CcUpdatedFactory',
  diff = diff,
})
```
（`controller.lua:2` 已 `require('sigils.utils')`。）

### 3.4 `sigils/websocket.lua:44 / :70`（建议）

```lua
sendMessage(Utils.serializeJson(payload))
```
若文件顶部未 require utils，加一行 `local Utils = require('sigils.utils')`。这两处不含用户文本，改动属"统一入口"的整洁性收益；若审查希望最小化 diff，可暂不改，但需在测试里注明"会话消息路径未覆盖"。

### 3.5 `sigils/batchValidation.lua`（fail-closed）

在昵称/过滤表达式校验处（沿用该文件既有的 `return false, '<原因>'` 约定）：

```lua
-- 1) 合法 UTF-8（必须明确拒绝，不得替换问号/静默删字节）
local codePoints, badPos = Utils.utf8Length(value)
if codePoints == nil then
  return false, string.format('昵称不是合法的 UTF-8（首个非法字节位置：%d）', badPos or 1)
end

-- 2) 能力不足时拒绝非 ASCII（不得静默降级）
if not Utils.canPersistUnicode() and Utils.containsNonAscii(value) then
  return false, '当前 CC:Tweaked 版本不支持中文昵称（需要 1.106.0 或更高）'
end

-- 3) 长度上限（按 UTF-8 字节，与 filter 的 256 字节上限对齐；阈值待用户确认）
if Utils.containsNonAscii(value) and #value > 256 then
  return false, '昵称过长：UTF-8 字节数不得超过 256（当前 ' .. #value .. ' 字节）'
end

-- 4) Emoji（> U+FFFF）——仅在 T3 确认代理对不可用后启用
-- if hasAstralCodePoint(value) then return false, '暂不支持 Emoji 昵称（需要实机验证）' end
```

长度策略说明（对应指导文件"必须区分码点数/字节数/视觉宽度"）：
- **码点数**（`utf8Length`）：用于错误提示"当前 N 个字符"。
- **UTF-8 字节数**（`#value`）：用于真正的上限（磁盘、日志、diff 体积都由字节决定）。
- **视觉宽度**：不在 CC 侧计算；前端用 CSS 省略号截断显示，不改数据。
- **绝不** `string.sub` 截断昵称（会切坏多字节）。

---

## 4. 前端（可选，第二阶段再定）

| 项 | 建议 | 级别 |
|---|---|---|
| Emoji 预拦 | 保存前检测 `codePointAt(0) > 0xFFFF`，给明确提示而非提交 | B（可选，待 T3 结论） |
| 长度提示 | 输入框下显示"已用 N / 256 字节"计数（`new TextEncoder().encode(v).length`） | A（纯显示） |
| `trim()` 语义 | 若要保留全角空格，改为只去 ASCII 空白；否则维持现状并写进文案 | A（可选） |
| IME | **不改代码**，用 T2 用例验证（`onCompositionStart/End` 仅在实测丢字时才加） | 验证优先 |

前端**不做**任何编码转换，也**不做** NFC/NFD 规范化（符合 01 约束）。

---

## 5. 测试计划（对应 03 的 U01–U15）

| 用例 | 内容 | 层级 | 现在能否执行 |
|---|---|---|---|
| U01 输入 | 中文输入法组合输入不丢字 | T2 浏览器 | ✅ |
| U02 提交 | `MachineEdit/GroupEdit/PipeEdit` 载荷字节正确 | T2 | ✅ |
| U03 Relay | 帧内容与 U02 一致（抓帧比对） | T2 | ✅ |
| U04 CC 解析 | `unserializeJSON` 得到 9 字节原文 | T3 / T1 模拟 | T1 已做，T3 待做 |
| U05 保存 | `factory.json` 内为 `\u4E3B…`（修复后） | T3 + 文件字节 | ⏸ |
| U06 显示 | 浏览器显示 `主仓库` | T2 / T3 | ⏸ |
| U07 刷新 | 重连后仍正确 | T2 / T3 | ⏸ |
| U08 重启 | CC 重启后仍 9 字节、不膨胀 | T3 | ⏸ |
| U09 清空 | 昵称置空 → diff 删除 + 文件无该键 | T3 | ⏸ |
| U10 修改 | 中文 → 另一中文，无残留 | T3 | ⏸ |
| U11 BatchRequest | 合并/拆分批次的响应 diff 中文正确 | T3 | ⏸ |
| U12 Delta | `CcUpdatedFactory` 中文正确 | T3 | ⏸ |
| U13 备份恢复 | `.bak` 恢复后中文完好 | T3 | ⏸ |
| U14 损坏恢复 | 人为损坏 live → 走 corrupt-backup，原字节保留 | T3 | ⏸ |
| U15 旧 ASCII 回归 | 现有 ASCII factory 全流程无差异（字节级 diff） | T1 + T3 | ⏸ |

必须补的单元测试（现状有坑）：

```lua
-- controllerBatch.test.lua:126-130 现状只收一个参数，加 options 后仍"假通过"
textutils.serializeJSON = function(value) captured[#captured+1]=value; return '{}' end
-- 必须改成：
textutils.serializeJSON = function(value, options)
  captured[#captured+1] = value
  capturedOptions[#capturedOptions+1] = options
  return '{}'
end
-- 并断言 capturedOptions[i] and capturedOptions[i].unicode_strings == true
```

新增断言（建议放 `tests/utf8-serialization.test.lua`）：

1. `Utils.canPersistUnicode()` 在本机 Lupa 环境下的值被记录（预期 false：Lua 5.5 的 `textutils.serializeJSON` 是项目内置 mock，不含 options 逻辑 —— 需在测试里注入一个"支持版" mock 才能验证 true 分支）。
2. 支持分支：`Utils.serializeJson({nickname='主仓库'})` 含 `\u4E3B`，不含 `\u00E4`。
3. ASCII 分支：`Utils.serializeJson({a='A_B-01'}) == textutils.serializeJSON({a='A_B-01'})`（逐字节相等）。
4. 非法 UTF-8：`batchValidation` 拒绝 `'\xE4\xB8'`（截断的两字节）。
5. 能力不足：mock `canPersistUnicode=false` 时，中文昵称被拒且错误文案稳定。

Vitest 侧新增 `tests/utf8-nickname.test.ts`：用 fake-CC 模拟一次中文 `GroupEdit`，断言 (a) 发送载荷是原样中文，(b) 收到的 diff 能被应用，(c) 校验器不误判。

---

## 6. 兼容性与数据

| 项 | 结论 |
|---|---|
| 协议 | 不变（JSON 仍 ASCII，字段不变） |
| Schema | 不变（`nickname?: string`） |
| Wire 字节 | 修复后是 `\u4E3B` 而非 `\u00E4`，两者都是合法 JSON 字符串转义 |
| 旧版 CC 读新数据 | ✅ 能正确读回（`unserializeJSON` 未改，`utf8.char(0x4E3B)` → 主） |
| 新版 CC 读旧数据 | ✅ ASCII 数据完全一致；**已损坏**的 Latin-1 数据仍解码为乱码（原始字节已丢失，任何版本都救不回来） |
| Relay | 不需要改 |
| `.pkg` | 必须用同一份最终源码重新构建（packager 支持 `pack`），并逐文件解码比对；禁止复用旧包 |
| 回滚 | 还原 6 处 + utils 新增即回到原行为；数据无需迁移（新旧互读） |

### 已损坏数据的人工救援（不做自动修复）

若某台机器曾经存过中文，`factory.json` 里会是 `"\u00E4\u00B8\u00BB…"`。**不要**自动改写（会掩盖问题、且可能二次破坏）。建议流程：

1. 停会话，备份 `factory.json` / `.bak` / `.prev` 到电脑外。
2. 用脚本把每个 `\u00XX`（XX ≥ 0x80）序列还原为字节：`bytes = [0xXX, ...]`，得到的字节串**原样**重新解释为 UTF-8 → 得到原始中文。
3. 人工核对后再导入（通过编辑器一次 `GroupEdit` 写入），让新版以 `\u4E3B` 形式落盘。
4. 全程保留原始文件，不覆盖。

该脚本可在阶段四作为独立工具提供，不进入生产代码。

---

## 7. 风险

| # | 风险 | 触发条件 | 处置 |
|---|---|---|---|
| R-01 | Emoji 代理对导致解析失败 | 用户输入 > U+FFFF 字符 | **T3 探针优先**；确认前在前端拒绝并给出文案 |
| R-02 | 老版本 CC（< 1.106.0）静默降级 | 部署到旧环境 | 探测失败 → `batchValidation` 拒绝非 ASCII，明确报错；启动日志打印一行警告 |
| R-03 | `utf8` 库不可用（Cobalt 裁剪） | 极端环境 | `utf8Length` 已做 `pcall` + 类型检查兜底；无法校验时拒绝非 ASCII（fail-closed） |
| R-04 | 测试 mock 掩盖真实行为 | 现有 stub 只收 1 参 | 必须同步改 stub 并断言 options（见 §5） |
| R-05 | 有人绕过 `Utils.serializeJson` 新增 `textutils.serializeJSON` | 后续开发 | 加 grep 守卫：构建脚本或测试里断言 `serializeJSON(` 只出现在 `utils.lua` |
| R-06 | 长度阈值过严打断正常中文 | 阈值选 256 字节 = 约 85 个汉字 | 阈值可调；错误提示给出实际字节数 |

---

## 8. 验收标准（阶段二完成判据）

1. `grep -rn "textutils.serializeJSON" sigils/` 只命中 `utils.lua` 一处（或全部经 `Utils.serializeJson`）。
2. 单元测试：中文往返、ASCII 逐字节相等、非法 UTF-8 被拒、能力不足被拒，全绿。
3. `npm.cmd test` / `npm.cmd run typecheck` 全绿（Web 侧无改动也应保持）。
4. 现有 7 个 Lua 测试文件全部通过，且 `controllerBatch` 的 options 断言生效。
5. 代码 diff ≤ 约 60 行（不含测试），无无关重构。
6. 阶段四探针通过后，才允许对外表述"支持中文昵称"。
