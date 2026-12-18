# SIGILS M7-UTF8 中文命名兼容性专项 · 总交付书

| 项 | 内容 |
|---|---|
| 专项 | M7-UTF8 中文命名（昵称）兼容性 |
| 阶段 | M7-UTF8.0 审计 → .1 修复 → .2 自动化 → .3 实机验收 → .4 部署包重建 |
| 结论 | **通过**。中文昵称在 CC:T 1.120.2 实机上写入、落盘、刷新、重启、损坏恢复全部正确；Emoji 与超长在前后端双处拒绝 |
| 证据等级 | T0 静态 / T1 单元 / T2 浏览器 E2E / **T3 Cobalt 实机（computer #192）** 均已执行；T4（Create 实机运输）/ T5（性能）未涉及 |
| 代码改动 | 9 个文件，**+304 / −7**（CC 6 文件 +175/−6；Web 3 文件 +129/−1） |
| 基线 | `SIGILS-M6.2.2.4.4-源码候选` 167 文件 / 2,688,947 B，**全程未改动**（逐文件哈希 167/167 复核） |
| 日期 | 2026-11-14 |

---

## 0. 一页结论

**缺陷**：CC 侧 `textutils.serializeJSON` 未传 `unicode_strings`，把 Lua 字节串按 Latin-1 逐字节转义成 `\u00XX`；
CC 自己的解码器再把每个 `\u00XX` 变成该码点的 UTF-8 编码，于是**每个中文字符的字节数在"保存→载入"一轮后翻倍**，
浏览器拿到的是 Latin-1 乱码（`主仓库` 显示成 `ä¸»ä»åº`），且每次重载继续翻倍直到不可用。

**修复**：CC 侧统一走 `Utils.serializeJson()`（探测到支持时强制 `{ unicode_strings = true }`），共覆盖 **6 处序列化入口**
（Factory 文件、FactoryGet 快照、BatchRequest 响应、CcUpdatedFactory diff、SessionClose、SessionCreate/Rejoin）；
`batchValidation.lua` 增加昵称 fail-closed 校验；Web 侧新增 `nickname.ts` 在发送前拦一次。

**验证**：`主仓库` 落盘为 `"nickname":"\u4E3B\u4ED3\u5E93"`（纯 ASCII，单码点），文件高位字节 **0**，
刷新 / CC 重启后**字节数不放大**（8,145 B 保持 8,145 B），损坏后从 `.bak` 恢复且损坏原件逐字节留档。

**兼容**：修复后的输出对纯 ASCII 字符串与修复前**逐字节相同**；旧版 CC 能读新文件；新代码能读旧文件。
唯一的格式变化只发生在"含非 ASCII 的昵称"上，而那类数据在修复前落盘即已损坏。

---

## 1. 范围与判定基准

指导工程要求：先审计、后修复、再测试、最后实机验收；审计通过前禁止改业务代码。

| 阶段 | 交付 | 状态 |
|---|---|---|
| M7-UTF8.0 只读审计 | 审计报告、数据链路图、最小修复提案、探针与 dry-run 证据 | ✅ |
| M7-UTF8.1 最小修复 | CC 源码补丁 + Web 校验 + 单元测试 | ✅ |
| M7-UTF8.2 自动化测试 | Lua 8 个测试文件、Vitest 15 文件 | ✅ |
| M7-UTF8.3 实机验收 | U01–U15 生命周期矩阵（computer #192） | ✅ |
| M7-UTF8.4 部署包重建 | 新 `.pkg` + 逐文件解码比对 + 两处基线缺陷 | ✅（完整 unpack 为部分 T3） |

不允许被改动、实际也未改动的边界：Factory Schema、ID 规则、协议结构、Session 语义、Create 地址逻辑、Relay 代码。

---

## 2. 根因与量化

### 2.1 证据链（T0：CC:T ROM 源码）

目标版本 `cc-tweaked-1.20.1-forge-1.120.2.jar`
（3,094,970 B，SHA-256 `3eff8465261958c834b386152b6a76f4910be6bfa9e7dee9a7adc42120127a56`），
抽出 ROM `textutils.lua`（36,680 B，SHA-256 `cf5aafbbd956919405161274a0c6db2f9335b096193e6548cb5796d1fc39ff87`）：

| ROM 位置 | 代码 | 含义 |
|---|---|---|
| `:411-413` | `local function hexify(c) return ("\\u00%02X"):format(c:byte()) end` | 缺省分支**逐字节**转义 |
| `:429-430` | `if options and options.unicode_strings and s:find("[\x80-\xff]") then` | 选项分支的开关 |
| `:432-441` | `for _, code in utf8.codes(s) do … ("\\u%04X"):format(code)` | 按**码点**转义，>U+FFFF 出代理对 |
| `:447-448` | `('"%s"'):format(s:gsub("[\0-\x1f\"\\]", map):gsub("[\x7f-\xff]", hexify))` | 无选项时的实现 |
| `:586-589` | `buf[n] = utf8.char(tonumber(num_str, 16))` | 解码：码点 → UTF-8 字节 |
| `:910` | `@changed 1.106.0 Added options overload and unicode_strings option` | 版本门槛出处 |

**1.120.2 ≥ 1.106.0，选项可用**——依据是 jar 内 ROM 源码，不是经验或文档。

### 2.2 量化（T1：Lua 5.5 + lupa 复刻 ROM 语义）

| 轮次 | `主仓库` 的字节数 | JSON 形态 |
|---|---:|---|
| 原始 | 9 B | — |
| 保存 1 次 | 18 B | `"\u00E4\u00B8\u00BB\u00E4\u00BB\u0093\u00E5\u00BA\u0093"` |
| 载入→再保存 | 36 B | `ä¸»ä»åº` 再被逐字节转义 |
| 第 3 轮 | 72 B | 继续翻倍 |

`{ unicode_strings = true }` 分支：所有样本 `IDENTICAL`（含 ASCII 样本，两分支输出一致）。

### 2.3 两个非显然的坑

- **Emoji**：`仓库📦` 被转成代理对 `"\u4ED3\u5E93\uD83D\uDCE6"`；解码侧 `utf8.char(0xD83D)` 是非法代理码点。
  在 Lua 5.5 上不报错但产出 `ED A0 BD`（3 字节非法 UTF-8）；在 Cobalt 上行为未定，可能抛错导致整条消息/整个文件解析失败。
  → 按用户决策**一律拒绝**（码点 > U+FFFF）。
- **序列化器不校验 UTF-8**：非法字节照样被转义写入，坏数据会安静落盘。→ 必须自己用码点扫描前置拒绝。

---

## 3. 修复内容

### 3.1 CC 侧（6 文件 +175/−6）

| 文件 | 改动 |
|---|---|
| `sigils/utils.lua` | 新增 `supportsUnicodeStrings()`（用 `'\228\184\187'` 指纹探测，判输出是否含 `\u4E3B`，而不是判是否报错——旧版会静默忽略 options）、`serializeJson(value)` 能力分支、`containsNonAscii` 等导出 |
| `sigils/factory.lua` | `saveFactory` 序列化改走 `Utils.serializeJson(factory)`（**Factory 文件入口**） |
| `sigils/controller.lua` | FactoryGet 快照、`sendConfirmation`（BatchRequest 响应）、CcUpdatedFactory diff 三处改走 `Utils.serializeJson`，并补编码失败日志与提前返回 |
| `sigils/websocket.lua` | SessionClose、SessionCreate/SessionRejoin 两处改走 `Utils.serializeJson`，失败置 `sendOk = false` |
| `sigils/batchValidation.lua` | 新增 `MAX_NICKNAME_CODEPOINTS = 24`、`MAX_NICKNAME_BYTES = 72`、纯 Lua 字节级 `countCodepoints()`、`nicknameProblem()`、`checkNickname()`、`setUnicodeSupported()`；接入 7 个昵称字段 |
| `sigils.lua` | `init()` 探测一次能力并 `BatchValidation.setUnicodeSupported(unicodeOk)`，不可用时打警告 |

**6 处序列化入口全覆盖**（指导工程要求"不得只修 Factory 保存"）：

| # | 入口 | 用途 | 修复后 |
|---|---|---|---|
| 1 | `factory.lua:125` | Factory 文件写盘 | `Utils.serializeJson` |
| 2 | `controller.lua:15` | FactoryGet 全量快照（含昵称） | `Utils.serializeJson` |
| 3 | `controller.lua:111` | BatchRequest 通用响应 + diff | `Utils.serializeJson` |
| 4 | `controller.lua:423` | CcUpdatedFactory 主动推送 diff | `Utils.serializeJson` |
| 5 | `websocket.lua:44` | SessionClose | `Utils.serializeJson` |
| 6 | `websocket.lua:70` | SessionCreate / SessionRejoin | `Utils.serializeJson` |

**昵称校验规则（fail-closed）**：

1. 非法 UTF-8（截断、过长编码、代理项、越界）→ 拒绝，报 `is not valid UTF-8 (byte N)`；
2. 含 > U+FFFF 的码点（Emoji）→ 拒绝，`contains characters above U+FFFF (emoji are not supported)`；
3. 能力探测失败（CC:T < 1.106.0）→ 拒绝非 ASCII，`contains non-ASCII text but this CC:T version cannot store it (1.106.0 or newer is required)`；
4. 超 24 码点 / 超 72 字节 → 拒绝（**拒绝而非截断**）。

> 24 码点 × 3 字节 = 72 字节，正好容纳 24 个汉字；机器标题在 1440 宽画布约显示 24 个汉字，上限与视觉宽度同量级。

### 3.2 Web 侧（3 文件 +129/−1）

| 文件 | 改动 |
|---|---|
| `apps/web/src/nickname.ts`（新增 63 行） | `NICKNAME_MAX_CODEPOINTS = 24`、`NICKNAME_MAX_BYTES = 72`、孤立代理项检测、`nicknameError(value)` 返回中文文案、`codepointCount` |
| `apps/web/src/App.tsx` | `splitGroup`、`saveSelectedNickname`、`saveSelectedPipeFilter` 发送前校验，失败就地报错且**不发请求** |
| `tests/nickname.test.ts`（新增 48 行） | 8 个用例 |

前端文案与 CC 侧语义一致：Emoji「昵称不支持 Emoji 及 U+FFFF 以上的字符。」、超长「昵称最多 24 个字符（当前 25 个）。」

### 3.3 未改动的部分

Relay（零改动：`raw.toString()` → `JSON.parse` → `JSON.stringify`，无字符集转换、无二次编码）、协议结构、Session 语义、
Factory Schema、ID 规则、Create 地址逻辑、M6.2.2.4.4 的损坏恢复保护链（`recoverFactory` / `archiveFile` / `copyAndVerify` 均未触碰）。

---

## 4. 验证结果

### 4.1 自动化（T1 / T2）

| 层 | 命令 | 结果 |
|---|---|---|
| CC Lua | `python _run_lua_tests.py` | **8 个文件全绿**（batch validation 251 断言、controller batch 55、filter 6、packageTransport 9、factoryDelta / factoryRecovery / logging / utf8Serialization） |
| Web 单元 | `npm.cmd test` | **15 文件 / 235 用例全绿**（原 227 + 新增 8） |
| 类型检查 | `npm.cmd run typecheck` | exit 0（tsc + tsconfig.tests.json + server build） |
| 生产构建 | `npm.cmd run build:web` | 成功，`index-*.js` 358.19 kB（gzip 118.32 kB） |

Lua 单测用的 `controllerBatch.test.lua` 原来把 `serializeJSON` 替换成只收 1 个参数的 stub（加了 options 也会假通过），
已改为记录 `serializedOptions` 并断言"每个响应都带 `unicode_strings = true`"。

### 4.2 实机（T3，Cobalt，computer #192）

环境：MC 1.20.1 + Forge 47.x + CC:T 1.120.2；Relay `ws://127.0.0.1:3001`；编辑器 Vite `:5173`；会话码 `VNSW`。

| 编号 | 场景 | 结果 | 关键证据 |
|---|---|---|---|
| U01 | 输入「主仓库」 | ✅（脚本输入，IME 未覆盖） | 输入框回显正确 |
| U02 | 提交 | ✅ | 请求经 Relay 到 CC，响应 ok |
| U03 | Relay 转发 | ✅ | 全程 UTF-8，无乱码 |
| U04 | CC 解析 | ✅ | `batchValidation` 通过 |
| U05 | Factory 落盘 | ✅ | `"nickname":"\u4E3B\u4ED3\u5E93"`，8,145 B，**高位字节 0** |
| U06 | 浏览器显示 | ✅ | 画布 `别名 · 主仓库` |
| U07 | 刷新回显 | ✅ | 重新加载后仍 `主仓库` |
| U08 | CC 重启 | ✅ | 重启后文件仍 8,145 B，**未放大** |
| U09 | 清空 | ✅ | 回落 `外设机器 · 1 个容器` |
| U10 | 修改（繁体 `主倉庫`） | ✅ | 落盘 `\u4E3B\u5009\u5EAB` |
| U11 | BatchRequest（拆组） | ✅ | 新组昵称 `分仓甲` → `\u5206\u4ED3\u7532` |
| U12 | Delta / 合并 | ✅ | 合并对话框事实正确，合并后文件回 8,145 B |
| U13 | 备份恢复 | ✅ | `factory.json.bak` 可用于恢复 |
| U14 | 损坏恢复 | ✅ | 截断成 200 B 后开机 → `recovery completed`；`corrupt-*` 与原文件前 200 B **逐字节相同** |
| U15 | ASCII 回归 | ✅ | `Inventory` / `Fluid tank` / `""` 原样保留 |

未覆盖：IME 逐字输入、`CcUpdatedFactory` 主动推送、多客户端并发、非法 UTF-8 真实投递（仅单测覆盖）。

**一条重要教训**：恢复后的 `factory.json` 与恢复前快照**长度相同、内容相同，但整文件哈希不同**——
差异是 Lua 表遍历顺序带来的键序变化（65,508 处字节差异）。所以 `factory.json` 的比对口径必须是
「内容 + 高位字节 + 关键字段」，不能整文件哈希。

---

## 5. 部署包（M7-UTF8.4）

### 5.1 新包

| 项 | 值 |
|---|---|
| 文件 | `M7-UTF8.4/sigils-v4.3-utf8.pkg` |
| 条目 / 体积 | 30 文件 / **435,773 B**（基线 419,377 B，+16,396 B） |
| SHA-256 | `dab5048e9a775a3368c8dfe30f94334ba1f8f1e2608218c3cd658e6377b9bf39` |
| 构建 | 官方打包器 `pack`（行尾 LF） |
| 校验 | 官方打包器 `unpack` → 与 `work/CC-v4.3/…/SIGILS-v4.3-source` **30/30 逐字节一致** |
| 可复现 | 用补丁版打包器重打同一份源码，得到**同一 SHA-256** |

改动 6 个文件（其余 24 个与基线相同）：

| 文件 | 基线 B → 新 B |
|---|---|
| `sigils.lua` | 8,899 → 9,501 |
| `sigils/utils.lua` | 2,629 → 4,158 |
| `sigils/factory.lua` | 29,035 → 29,024 |
| `sigils/controller.lua` | 16,935 → 17,094 |
| `sigils/websocket.lua` | 10,219 → 10,414 |
| `sigils/batchValidation.lua` | 28,625 → 34,365 |

### 5.2 重建过程中发现的两个基线缺陷

**缺陷 A：发布的 `.pkg` 是 CRLF，官方打包器解不开。**
基线 `sigils-v4.3.pkg` 有 32 个 `\r\n`、0 个裸 `\n`；打包器按 `\n` 分行，首行变成 `SIGILS-V4.0-PACKAGE-2\r`，
解包直接报 `Invalid or unsupported SIGILS package`。归一成 LF（419,345 B）后才能解出 30/30 一致的文件。

**缺陷 B：打包器在 CraftOS 上根本跑不起来。**
第 10 行 `local isWindows = package.config:sub(1, 1) == "\\"`，而 CraftOS **没有 `package` 全局**，实机报：

```
...gils-v4.3-packager.lua:10: attempt to index global 'package' (a nil value)
```

即 `部署说明.md` 里那条 `lua sigils-v4.3-packager.lua unpack …` 在**任何** CC 电脑上都不可执行——
`.pkg` 部署通道实际上从未可用（这也解释了实机为何一直是逐文件拷贝部署）。

给出的 1 行兼容补丁（`M7-UTF8.4/sigils-v4.3-packager.lua`）：

```lua
local isWindows = type(package) == "table" and type(package.config) == "string" and package.config:sub(1, 1) == "\\"
```

PC 端产物与原版**逐字节等同**（同 SHA-256）；实机用补丁版解包一个小包验证通过（2/2 文件）→ 打包器解包路径打通（部分 T3）。

### 5.3 容量实测（computer #192）

| 状态 | 目录占用 | `fs.getFreeSpace("/")` | 说明 |
|---|---:|---:|---|
| 重载挂载点后（可信口径） | 430,546 | **560,628** | 容量 ≈ **991,174 B** |
| 运行期 + 外部拷入 435 KB 包 | 1,313,504 | 4,629 | 计数被外部写入打乱，不可用 |

- 包（435,773）+ 展开（442 KB）≈ 878 KB，在 991 KB 内**放得下**；
- 实机 `Out of space` 的真实原因是"已有 `.sigils` 222 KB + 包 + 展开 ≈ 1,100 KB"超限；
- 正确姿势：**移走旧 `.sigils` → 放 pkg + 打包器 → unpack → 校验 → 删包**（余量约 90 KB）；
- **铁律**：不要在电脑运行期从存档目录增删文件——CC 的已用空间计数在内存里，外部改动不回退，
  会造成"实际 430 KB 却持续 `Out of space`"的假满盘（本次踩到过，`factory.lua:134 Unable to write temporary factory.json`，
  必须重载区块/重进存档才恢复）。

---

## 6. 部署与回滚

### 6.1 部署（逐文件，实机实际采用）

```lua
-- 1. 备份
fs.delete("/.sigils.pre-utf8")            -- 如已存在
fs.copy("/.sigils", "/.sigils.pre-utf8")
-- 2. 覆盖 30 个文件（跳过 sigils-config.dist.json）
-- 3. 重启电脑，屏幕应出现
--    Welcome to SIGILS V4.3 Create Package Transport!
--    Press E to create a factory editing session.
```

### 6.2 部署（`.pkg`）

```lua
shell.run("lua", "sigils-v4.3-packager.lua", "unpack", "sigils-v4.3-utf8.pkg", ".sigils")
```

前提：已移走旧 `.sigils` 腾空间；打包器为补丁版；`.pkg` 为 LF 行尾（本交付包内的即是）。

### 6.3 回滚

```lua
fs.delete("/.sigils")
fs.copy("/.sigils.pre-utf8", "/.sigils")
```

`factory.json` 不需要回滚：新代码写出的仍是纯 ASCII 的旧兼容格式，基线代码可直接读取。
实机备份位置：`SIGILS-M7/work/cc-192-backup/`（`sigils-v4.3.pkg` 327,020、`sigils-log.1.txt` 65,469、
`sigils-bak-20261113-140047` 162,757、`.sigils.pre-utf8` 208,890，均为移动而非删除）。

---

## 7. 风险与未覆盖

| 编号 | 内容 | 处置 |
|---|---|---|
| R-01 | Emoji：转成代理对后，Cobalt 解码可能抛错并导致整条消息/整个文件失败 | 已按决策**一律拒绝**（>U+FFFF），不再产生该类数据 |
| R-02 | 修复前已损坏的数据（`ä¸»ä»åº` 形态）不会自动变好 | 提供救援脚本 + 指南；**不自动改写**用户数据 |
| R-03 | 旧版 CC（< 1.106.0）无法处理中文 | 能力探测 + fail-closed 拒绝，并给出明确错误 |
| R-04 | 完整 `.pkg` 解包未在 Cobalt 上跑完 | 容量允许但需先移走 `.sigils`；当前为部分 T3，完整解包为 T1 |
| R-05 | IME 逐字输入未自动化覆盖 | 需人工验证；React 受控输入无 composition 特判，风险低但未实测 |
| R-06 | `CcUpdatedFactory` 主动推送未单独触发 | 走同一 `Utils.serializeJson`，代码路径已覆盖，行为未实测 |
| R-07 | 日志仍按字节截断（200/512） | 仅影响日志可读性，不影响数据；未改 |
| R-08 | 昵称上限为**产品决策**（24 码点 / 72 字节） | 单点常量，前端与 CC 各一处，改动成本极低 |

---

## 8. 文件索引

| 想知道什么 | 看哪份 |
|---|---|
| 根因、7 问回答、15 跳链路判定、风险清单 | `M7-UTF8.0/M7-UTF8.0-审计报告.md` |
| 逐跳数据流、序列化入口清单、命名字段表 | `M7-UTF8.0/M7-UTF8.0-数据链路图.md` |
| 修复方案与代码草案、测试映射、兼容性表 | `M7-UTF8.0/M7-UTF8.1-最小修复提案.md` |
| 实际改了什么、为什么 24/72、回滚命令 | `M7-UTF8.0/M7-UTF8.1-实施记录.md` |
| 实机每一步的字节证据 | `M7-UTF8.0/M7-UTF8.3-实机验收报告.md` |
| 数据已乱了怎么救 | `M7-UTF8.0/M7-UTF8.0-损坏数据救援指南.md` + `tools/repair-factory-nicknames.mjs` |
| `.pkg` 怎么重建、两个缺陷细节 | `M7-UTF8.4/M7-UTF8.4-部署包重建记录.md` |
| 加载器到底是 Forge 还是 NeoForge | `M7-UTF8.0/M7-UTF8.0-基线记录更正（Forge）.md` |
| 原始证据（截图、落盘 json、日志、patch） | `M7-UTF8.0/evidence/` |

---

## 9. 复现命令

```powershell
# CC Lua 单元测试（Python + lupa，非 Cobalt）
cd 源码-修改后\CC-v4.3
python _run_lua_tests.py

# Web 单元 + 类型 + 构建
cd ..\SIGILS-Web
npm.cmd install --registry=https://registry.npmmirror.com
npm.cmd test
npm.cmd run typecheck
npm.cmd run build:web

# 重建 .pkg 并逐文件校验
cd ..\..\tools
python build-pkg.py
python pkgcheck.py
```

---

## 10. 变更控制

- 冻结基线 `baseline-src/SIGILS-M6.2.2.4.4-源码候选`：167 文件 / 2,688,947 B，交付前复核 **167/167 哈希一致**，无 `node_modules` / `dist` 残留。
- 所有改动发生在独立工作副本：`work/CC-v4.3/`（CC）与 `work/SIGILS-Web/`（Web）。
- 完整补丁：`补丁/cc-utf8.patch`（相对基线的 `git diff --no-index`，91,736 B）。
- 本专项**未**改动：Relay、协议、Schema、Session 语义、Create 地址逻辑、M6 的恢复保护链。
