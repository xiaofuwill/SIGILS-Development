# M7-UTF8.4 部署包重建记录

> 阶段：M7-UTF8.4（交付）。本记录只描述"从同一份最终源码重建 `.pkg` 并逐文件解码比对"这一步，
> 不新增任何业务改动；.pkg 的内容与 `M7-UTF8.1-实施记录.md` 所述源码完全一致。
> 证据等级：T0（静态）+ T1（Lua 解释器逐字节比对）。**未做 Cobalt 实机解包（T3）**，见 §8。

## 1. 结论摘要

| 项 | 结果 |
| --- | --- |
| 新包路径 | `SIGILS-M7\M7-UTF8.4\sigils-v4.3-utf8.pkg` |
| 体积 / 条目 | 435,773 字节 / 30 个文件 |
| SHA-256 | `dab5048e9a775a3368c8dfe30f94334ba1f8f1e2608218c3cd658e6377b9bf39` |
| 生成方式 | 官方打包器 `sigils-v4.3-packager.lua` 的 `pack` 子命令（未手写格式） |
| 解包验证 | 用同一个官方打包器 `unpack` → 30 个文件，与修改后源码**逐字节一致** |
| 相对基线的改动 | 6 个文件（见 §5），文件集合与基线包相同 |
| 与基线包的格式差异 | 基线包是 CRLF 行尾（**无法被官方打包器解包**，见 §3），新包是 LF |

## 2. 输入

- 源码：`SIGILS-M7\work\CC-v4.3\SIGILS-v4.3-source\SIGILS-v4.3-source`（30 个部署文件 + `README-v4.3.txt`）
- 打包器：`…\baseline-src\SIGILS-M6.2.2.4.4-源码候选\04-CC部署包\sigils-v4.3-packager.lua`（7,203 B，未修改）
- 格式：`PACKAGE_FORMAT = "SIGILS-V4.0-PACKAGE-2"`
  ```
  第 1 行  SIGILS-V4.0-PACKAGE-2
  第 2 行  FILES<TAB><数量>
  之后每行 FILE<TAB><路径的十六进制><TAB><文件内容的十六进制>   （按路径字典序，大写十六进制）
  ```
  内容按整文件十六进制编码，因此**二进制安全**、与行尾/字符集无关；路径是 ASCII 相对路径。

## 3. 发现的基线缺陷：发布包是 CRLF，官方打包器解不开

| 检查 | 基线 `sigils-v4.3.pkg` |
| --- | --- |
| 体积 | 419,377 B |
| `\r\n` 数量 / 裸 `\n` 数量 | **32 / 0** |
| 官方打包器 `unpack` | **失败**：`Invalid or unsupported SIGILS package: …\orig.pkg` |
| 失败原因 | 打包器用 `gmatch(readFile, "[^\n]+")` 分行，首行变成 `SIGILS-V4.0-PACKAGE-2\r`，与常量比对不等 |
| CRLF→LF 归一后（419,345 B）解包 | **成功**，30 个文件，与基线源码 `03-CC源码-v4.3\SIGILS-v4.3-source\SIGILS-v4.3-source` 逐字节一致 |

判断：打包器本身写出的是 `table.concat(lines,"\n") .. "\n"`，即 **LF**；基线里这份 CRLF 大概率是压缩/转存环节被规范化过。
但事实就是"仓库里发布的那份包在 CC 上 `unpack` 会直接报错"。新包按打包器原生行为输出 **LF**，并在 §4 用官方打包器验证可解包。

证据：`tools\pkgtool.py`（解析条目）、`tools\pkgcheck.py`（调用真实打包器解包并比对）、`tools\build-pkg.py`（全流程）。
注意：Lua 的 `io.open` 在 Windows 上打不开含中文的路径，所以所有 pack/unpack 都在 ASCII 临时目录（`%TEMP%\sigils-pkgbuild`）内完成，再复制回交付目录。

## 3.5 发现的第二个基线缺陷：打包器在 CraftOS 上根本跑不起来

`sigils-v4.3-packager.lua` 第 10 行：

```lua
local isWindows = package.config:sub(1, 1) == "\\"
```

CraftOS（CC:T 的 Lua 环境）**没有 `package` 全局**。实机执行结果（computer #192，`loadfile` 后 `pcall`）：

```
loadfile ok true nil
unpack false ...gils-v4.3-packager.lua:10: attempt to index global 'package' (a nil value)
```

也就是说 `部署说明.md` 里写的 `lua sigils-v4.3-packager.lua unpack sigils-v4.3.pkg .sigils` **在任何 CC 电脑上都会立刻报错**，
`.pkg` 部署通道实际上从未可用（这也解释了为什么实机上的 `.sigils` 是逐个文件拷进去的）。

修复（1 行，向后兼容，不影响 PC 端行为）：

```lua
local isWindows = type(package) == "table" and type(package.config) == "string" and package.config:sub(1, 1) == "\\"
```

- 补丁版：`M7-UTF8.4\sigils-v4.3-packager.lua`（7,269 B，+66 B）
- 回归验证：用补丁版在 PC 上重新 `pack` 同一份源码 → SHA-256 仍是 `dab5048e…7b9bf39`，**逐字节等同于未打补丁版本的产物**（可复现构建）
- 实机验证（computer #192，CraftOS 1.9）：用补丁版 `unpack` 一个小包（2 个文件 / 140 B）→ `small unpack true nil`、`small files 2`，
  说明除非 `package` 这一处，Cobalt 上的解包路径是通的

## 4. 逐文件解码比对（新包）

```
[new pkg] bytes=435773 sha256=dab5048e9a775a3368c8dfe30f94334ba1f8f1e2608218c3cd658e6377b9bf39
Restored 30 files to …\verify2
COUNT 30        HAS_README []
DIFFS []
```

- 解包工具：官方 `sigils-v4.3-packager.lua unpack`（Lua 5.5 / lupa 2.8）
- 比对方式：解包出的每个文件与 `work\CC-v4.3\…\SIGILS-v4.3-source` 同名文件做**原始字节**比较（不是文本/哈希抽样）
- 结果：30/30 一致，无缺失、无多余、无差异

## 5. 相对基线包的实质改动（6 个文件）

| 文件 | 基线字节 | 新字节 | 基线 SHA-256(前12) | 新 SHA-256(前12) |
| --- | ---: | ---: | --- | --- |
| `sigils.lua` | 8,899 | 9,501 | `9f0e9d67217a` | `9fd030ca5442` |
| `sigils/utils.lua` | 2,629 | 4,158 | `7bda24392292` | `7fc40a3065d4` |
| `sigils/factory.lua` | 29,035 | 29,024 | `ed8ff923e902` | `6cd3ad1a8da1` |
| `sigils/controller.lua` | 16,935 | 17,094 | `948f5d24dfcd` | `abd1a1fe609e` |
| `sigils/websocket.lua` | 10,219 | 10,414 | `2dc048b0cd5d` | `32701c15df66` |
| `sigils/batchValidation.lua` | 28,625 | 34,365 | `025ed44976ba` | `11a9f7d8a77f` |

其余 24 个文件与基线**逐字节相同**（含 `sigils/pipe.lua`、`sigils/filter.lua`、`sigils/packageTransport.lua` 等）。

文件集合说明：基线包同样不含 `README-v4.3.txt`（源码目录里有，但发布包没收），新包保持一致，避免在 CC 上多出文件。

## 6. 在 CC:T 上部署

1. 把 `sigils-v4.3-utf8.pkg` 与 `sigils-v4.3-packager.lua` 上传到电脑的根目录（与 `startup.lua` 同级）；
2. 备份现有实现：
   ```lua
   fs.copy("/.sigils", "/.sigils.bak-" .. tostring(os.epoch("utc")))
   ```
3. 解包（不会删除 `factory.json` / `sigils-config.json`）：
   ```lua
   lua sigils-v4.3-packager.lua unpack sigils-v4.3-utf8.pkg .sigils
   ```
   屏幕应打印 `Restored 30 files to .sigils`；
4. 重启电脑或重新运行 `startup.lua`；
5. 验收：屏幕上不应出现 `unicode_strings unavailable; non-ASCII nicknames will be rejected`（若出现说明 CC:T < 1.106.0）；
   在网页里给某台机器输入中文昵称，`factory.json` 中应出现 `\u4E3B` 形态的**单码点**转义且文件保持纯 ASCII。

## 6.5 实机容量约束：这台电脑装不下 `.pkg`（T3 实测）

computer #192（CraftOS 1.9）的可用空间读数（两次读数口径不同，**以重载后的为准**）：

| 状态 | 目录实际字节 | `fs.getFreeSpace("/")` | 说明 |
| --- | ---: | ---: | --- |
| 重载挂载点后（开机 startup 探针实测） | 430,546 | **560,628** | 容量 ≈ **991,174 B**（≈0.95 MiB），唯一可信口径 |
| 运行期、外部拷入 435 KB 包后 | 1,313,504 | 4,629 | 计数被外部写入打乱，**不可作准** |

> 修正记录：本记录初稿写"配额约 600 KB"，那是用假满盘期间的读数（used 434,614 + free 165,386）反推的，
> 失真。重载挂载点后重新探测，真实容量约 **991 KB**，旧数字作废。

实测：`unpack sigils-v4.3-utf8.pkg .sigils-packtest` → `Out of space`，只写出 22 个文件就中断；
原因是当时"已有 `.sigils`（约 222 KB）+ 包 435,773 B + 展开 442 KB ≈ 1,100 KB"超过了 991 KB 容量。

结论与约束：

- 容量约 **991 KB**。包（435,773 B）与展开结果（442 KB）合计约 878 KB，**放得下**，
  但必须**先把旧 `.sigils`（约 222 KB）移出电脑**，否则 878 + 222 ≈ 1,100 KB 超限——这就是实机 `unpack` 报 `Out of space` 的真实原因。
- **不要在电脑运行期间从存档目录直接增删文件**。CC 的已用空间计数在内存里，外部写入后不会回退，
  会造成"实际只用了 40 多万字节却报 Out of space"的假满盘（本次就踩到了，见 §8），必须重载区块/重进存档才能恢复。
- 正确的 `.pkg` 部署姿势：电脑停机（或关机状态）时把 pkg 与打包器放进目录 → 开机 → 执行 unpack；
  或者直接用文件拷贝方式部署 `.sigils`（本项目实机走的就是这条路）。

## 7. 回滚

```lua
fs.delete("/.sigils")
fs.copy("/.sigils.bak-<epoch>", "/.sigils")
```
或直接用基线 `04-CC部署包\sigils-v4.3.pkg`（注意先 CRLF→LF，否则解包会失败，见 §3）。
`factory.json` 不需要回滚：新包写出的文件是纯 ASCII 的旧兼容格式，基线代码可直接读取。

## 8. 未覆盖 / 限制

- **这份 `.pkg` 本体没能在 Cobalt 上完成一次完整 `unpack`**：computer #192 容量约 991 KB，包 435,773 B + 展开 442 KB ≈ 878 KB 本身放得下，
  但要先移走正在运行的 `.sigils`（约 222 KB）才腾得出空间，本轮为不中断实机服务未做这一步（§6.5）。
  已完成的 Cobalt 侧证据是"补丁版打包器能解包小包（2/2 文件）"，属**部分 T3**；完整解包仍是 T1（Lua 5.5 + lupa，逐字节一致）。
- 实机（computer #192）当前运行的 `.sigils` 是**直接覆盖文件**的方式部署的（见 `M7-UTF8.3-实机验收报告.md`），
  部署后复核：31 个文件（30 个部署文件 + `README-v4.3.txt`）与 `work\CC-v4.3\…\SIGILS-v4.3-source` **逐字节一致，0 处不符**；
  `factory.json` 8,189 B 保持 T3 收尾时的内容（`主仓库` / `主仓库管道`）。
- **踩坑记录（重要）**：我在电脑运行期间从存档目录直接放了 435 KB 的 pkg、又删掉，CC 的内存计数器不回退，
  结果出现"实际占用 430 KB 却持续 `Out of space`"的假满盘，SIGILS 启动即崩溃（`factory.lua:134 Unable to write temporary factory.json`）。
  恢复方式：重载区块 / 重进存档，让 CC 重建挂载点后重新统计。教训写进 §6.5。
- 本次为腾空间，从电脑目录**移出**（未删除）以下文件，保存在 `SIGILS-M7\work\cc-192-backup\`：
  `sigils-v4.3.pkg`（327,020 B）、`sigils-log.1.txt`（65,469 B）、`.sigils.bak-20261113-140047`（162,757 B）、
  `.sigils.pre-utf8`（208,890 B，我 11 月 14 日改动前的备份）。需要时原样拷回即可。
- 新包体积 435,773 B，比基线大 16,396 B，主要是 `batchValidation.lua`（+5,740）与 `utils.lua`（+1,529）的校验代码；
  在实测约 991 KB 容量的电脑上，"包 + 安装目录"同时存在约需 900 KB，可放但余量很小（约 90 KB），
  更稳的做法是"移走旧 `.sigils` → 解包 → 校验 → 删包"。
- **容量探针结果（重载后实测，2026-11-14）**：`free=560628`、`root_files=17`、占用 430,546 B ⇒ 容量 ≈ 991,174 B；
  探针脚本与结果文件已删除，`startup.lua` 已回滚为 `shell.run(".sigils/sigils.lua")`，屏幕恢复 `Press E to create a factory editing session.`。

## 9. 复现命令

```powershell
cd E:\deepseek工作区\1号工作区\SIGILS-M7\tools
python build-pkg.py        # 生成 + 解包 + 逐文件比对（一次跑完）
python pkgcheck.py <packager.lua> <pkg> <dest> <source-dir>   # 单独验证任意包
```
