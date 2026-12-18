# M7-UTF8.1 最小修复 — 实施记录

**状态**：代码已改完并通过 T0/T1 验证（静态检查 + 单元测试 + 生产构建）。**尚未做 T3 实机验证**，因此不能称为"实机通过"。

- 工作副本：`SIGILS-M7\work\CC-v4.3\SIGILS-v4.3-source\`、`SIGILS-M7\work\SIGILS-Web\`
- 基线：`SIGILS-M7\baseline-src\SIGILS-M6.2.2.4.4-源码候选\` **未改动**（167 文件 / 2,688,947 B，哈希不变）
- 完整补丁：`evidence/cc-utf8.patch`（`git diff --no-index`，91,736 B）
- 统计：9 个文件，**+358 / −8** 行（其中源码 6 个文件 +181 行，其余为测试）

---

## 1. 改动清单

| 文件 | 行数 | 改动 |
|---|---|---|
| `sigils/utils.lua` | +34 | 新增 `supportsUnicodeStrings()`、`serializeJson()` 与缓存探测 |
| `sigils/factory.lua` | −1/+1 | `saveFactory` 改为 `Utils.serializeJson(factory)` |
| `sigils/controller.lua` | +5/−1 | FactoryGet 快照、`sendConfirmation`、CcUpdatedFactory 三处改走 `Utils.serializeJson`；快照编码失败时记录并放弃发送 |
| `sigils/websocket.lua` | +7/−2 | SessionClose、SessionCreate/SessionRejoin 两处改走 `Utils.serializeJson` |
| `sigils/batchValidation.lua` | +112 | UTF-8 校验器、Emoji 拒绝、昵称 24 码点 / 72 字节上限、`setUnicodeSupported` 能力闸门（7 处昵称字段） |
| `sigils.lua` | +11 | 启动时探测能力并注入 `BatchValidation.setUnicodeSupported(bool)`，不可用时打印提示 |
| `tests/controllerBatch.test.lua` | +19/−4 | 序列化桩改为接收 options，并断言**每个响应**都带 `unicode_strings = true` |
| `tests/utf8Serialization.test.lua` | +165（新） | 51 条断言：序列化、ROM 解码往返、昵称矩阵、非法 UTF-8 |
| `_run_lua_tests.py` | +1 | 纳入新测试文件 |

Web 侧（`work\SIGILS-Web`）：

| 文件 | 改动 |
|---|---|
| `apps/web/src/nickname.ts`（新） | `nicknameError(value)`：拒绝孤立代理项、拒绝 > U+FFFF、24 码点 / 72 字节上限；常量与 CC 侧同名 |
| `apps/web/src/App.tsx` | `splitGroup` / `saveSelectedNickname` / `saveSelectedPipeFilter` 发送前校验，失败写入既有错误通道，**不发请求** |
| `tests/nickname.test.ts`（新） | 8 个用例 |

---

## 2. 关键实现

### 2.1 能力探测（不靠版本号猜）

```lua
local function supportsUnicodeStrings ()
  if unicodeStringsSupported ~= nil then return unicodeStringsSupported end
  unicodeStringsSupported = false
  -- 主 的 UTF-8 字节（E4 B8 BB），用十进制转义保持本文件纯 ASCII
  local probe = '\228\184\187'
  local ok, encoded = pcall(textutils.serializeJSON, { value = probe }, { unicode_strings = true })
  if ok and type(encoded) == 'string' and string.find(encoded, '\\u4E3B', 1, true) then
    unicodeStringsSupported = true
  end
  return unicodeStringsSupported
end
```

探测判据是「一个码点 → 一个 `\uXXXX`」而不是「有没有报错」：旧版会把 options 当普通参数忽略而不报错，只有输出形态能区分。

### 2.2 唯一序列化入口

```lua
local function serializeJson (value)
  if supportsUnicodeStrings() then
    return pcall(textutils.serializeJSON, value, { unicode_strings = true })
  end
  return pcall(textutils.serializeJSON, value)
end
```

保留 `pcall` 语义，6 处调用点的错误处理逻辑不变（`factory.lua` 仍抛 `Unable to serialize factory.json: …`）。

### 2.3 校验（fail-closed）

```
非法 UTF-8            → 拒绝（报首个非法字节位置）
含 > U+FFFF 码点      → 拒绝（Emoji / 生僻扩展区）
含非 ASCII 且能力关闭  → 拒绝（提示需要 1.106.0+）
码点数 > 24           → 拒绝
字节数 > 72           → 拒绝
```

- 能力默认 **false**：`BatchValidation` 在 `sigils.lua` 注入探测结果之前一律拒绝非 ASCII，宁可拒绝也不写坏数据。
- 自己实现字节级 UTF-8 校验（不用 `utf8` 库），`batchValidation.lua` 保持"纯 Lua、可在任意解释器单测"的既有约定；同时覆盖过长编码（C0 AF）、代理项（ED A0 80）和越界（F4 90 以上）。
- 空字符串仍然合法 = 清空昵称（与 `factory.lua` 的删除语义一致）。

### 2.4 上限取值的理由

**24 码点 / 72 字节**：24 个汉字正好 72 字节，是"全中文"与"全 ASCII"两种极端下的同一上限；机器标题栏在 440px 宽时约能放下 24 个汉字，超过就只会在画布上被省略号吃掉。两个常量分别位于
`batchValidation.lua`（`MAX_NICKNAME_CODEPOINTS` / `MAX_NICKNAME_BYTES`）与 `nickname.ts`（`NICKNAME_MAX_CODEPOINTS` / `NICKNAME_MAX_BYTES`），注释里互相指向，改动需成对。

---

## 3. 测试证据（T0 / T1）

| 项目 | 命令 | 结果 |
|---|---|---|
| CC Lua 全量 | `python _run_lua_tests.py` | **8 文件全绿**：batch validation 251 断言、controller batch 55、filter 6、packageTransport 9、factoryDelta / factoryRecovery / logging / utf8Serialization OK |
| 新增 UTF-8 断言 | 同上 | **51 条**：6 个样本序列化后**纯 ASCII**，且经 ROM 语义解码后**逐字节还原** |
| Web 单元测试 | `npm.cmd test` | **15 文件 / 235 用例全绿**（原 227 + 新增 8） |
| 类型检查 | `npm.cmd run typecheck` | exit 0（tsc + tests + server build） |
| 生产构建 | `npm.cmd run build:web` | 成功，`index-*.js` 358.19 kB |
| 序列化选项覆盖 | `controllerBatch.test.lua` | 断言每个响应都带 `unicode_strings = true`（旧桩只收 1 个参数会假通过，已修正） |

关键往返断言（`tests/utf8Serialization.test.lua`）：

```
样本：主仓库 / 主倉庫 / 一号仓库 Warehouse 1 / 仓库 A-01 / 仓库「东区」/ A_B-01
① 序列化结果不含任何 ≥0x80 字节          → 上线帧与文件都是纯 ASCII
② 用 ROM 语义解码后与原字符串逐字节相等   → 不会再出现 ä¸»ä»åº，也不会逐轮翻倍
```

---

## 4. 兼容性

| 场景 | 结论 |
|---|---|
| 旧 ASCII 数据 | 输出与修复前**逐字节相同**（ASCII 走 else 分支），文件不产生 diff |
| 新中文数据 | 文件/帧内是 `"\u4E3B\u4ED3\u5E93"`，纯 ASCII，任何 JSON 解析器可读 |
| 旧版 CC 读新数据 | 旧解码器同样把 `\uXXXX` 转成 `utf8.char(cp)`，**能正确读回中文**；只是它自己保存时会重新破坏（故仍需升级） |
| 协议 / Schema / Relay | 零改动 |
| 已损坏数据 | 不会自动修复；见 [`M7-UTF8.0-损坏数据救援指南.md`](M7-UTF8.0-损坏数据救援指南.md) |

---

## 5. 回滚

```powershell
# 恢复单个文件
Copy-Item "<baseline>\03-CC源码-v4.3\SIGILS-v4.3-source\SIGILS-v4.3-source\sigils\utils.lua" `
          "SIGILS-M7\work\CC-v4.3\SIGILS-v4.3-source\SIGILS-v4.3-source\sigils\" -Force
# 或整体反向打补丁
git apply -R --directory=... evidence/cc-utf8.patch
```

回滚后行为退回 M7-UTF8.0 审计描述的原始状态（中文继续损坏），**数据不会因此变得更好或更坏**。

---

## 6. 尚未完成（下一步）

1. **T3 实机探针**：跑 `probes/probe-utf8.lua`（需先解决 cct-live 文件接口 403），确认 Cobalt 上 `utf8.char(0xD83D)` 的真实行为。
2. **实机全链路**：U01–U15 中 U04–U14 必须在真机执行；文件级验证要比对 `factory.json` 原始字节。
3. **`.pkg` 重建**：必须用这份源码打包并逐文件解码比对（`sigils-v4.3-packager.lua`），禁止复用旧包。
4. **Emoji 放开评估**：仅在 T3 证明解码侧能安全处理代理对后才考虑。

## 7. 风险

| 编号 | 风险 | 处置 |
|---|---|---|
| R-01 | 探针在 1.106.0–1.120.x 之间的中间版本行为不同（选项存在但实现有差异） | 探针用实际输出形态判定，不认版本号 |
| R-02 | 前端与 CC 上限不同步 | 两处常量互相注释指引；测试各自断言 24/72 |
| R-03 | `trim()` 会吞掉全角空格 U+3000，纯全角空格昵称变成清空 | 已知行为，暂不改变；如需保留需在协议层区分"空"与"空格" |
| R-04 | Lua 5.5（Lupa）与 Cobalt（5.1）的 `string.find` 字节类行为差异 | 只用了 `[\128-\255]` 与逐字节比较，两者一致；T3 复核 |
