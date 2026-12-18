# M7-UTF8.0 证据说明

本目录的每个文件都标注了**证据等级**。任何结论不得越过其等级对外表述。

| 文件 | 内容 | 等级 | 说明 |
|---|---|---|---|
| `utf8-roundtrip.mjs` | Node 脚本：用 ROM 算法（逐字节 `\u00XX` vs 按码点 `\uXXXX` + `utf8.char` 解码）对 7 组样本跑 3 轮往返 | T1 | 算法级模拟，不是 CC 实机 |
| `utf8-roundtrip.txt` | 上述脚本的输出 | T1 | 结论：ASCII 两分支逐字节相同；中文默认分支 9→18→36→72 B |
| `probe-dryrun.txt` | `probes/harness_lupa.py` 在 Lupa(Lua 5.5) + CC API mock 下运行 `probes/probe-utf8.lua` 的输出 | T1 | 验证**探针脚本自身**逻辑；mock 复刻 ROM 分支，但 Lua 5.5 ≠ Cobalt |
| `probes/probe-utf8.lua` | 待放到目标电脑上执行的探针（T3） | 待执行 | 只读 SIGILS 数据；只在自己目录建临时文件 |
| `probes/harness_lupa.py` | 探针的本地 dry-run 沙盒 | T1 | 含 ROM 语义 mock：`textutils.serializeJSON/unserializeJSON`、`fs`、`shell`、`os` |

## dry-run 的关键读数（T1，非 Cobalt）

```
-- A. 能力指纹 --
default ok        : {"nickname":"\u00E4\u00B8\u00BB\u00E4\u00BB\u0093\u00E5\u00BA\u0093"}   ← 逐字节 Latin-1
unicode ok        : {"nickname":"\u4E3B\u4ED3\u5E93"}                                       ← 按码点
-- B. 默认分支往返 --
decoded bytes     : 18 B -> C3 A4 C2 B8 C2 BB C3 A4 C2 BB C2 93 C3 A5 C2 BA C2 93          ← 每字节 ×2
byte identical    : false
-- C. unicode_strings 往返 --
decoded bytes     : 9 B -> E4 B8 BB E4 BB 93 E5 BA 93
byte identical    : true
-- D. 样本 --
简体 主仓库 bytes=9 codepoints=3 | 中英 一号仓库 Warehouse 1 bytes=24 codepoints=16 | ASCII A_B-01 bytes=6 codepoints=6
-- E. Emoji --
emoji encode      : {"nickname":"\uD83D\uDCE6"}          ← 代理对
emoji decode      : false  err=utf8.char: invalid surrogate code point 0xD83D   ← mock 按 ROM 语义抛错
utf8.char(0xD83D) : ok=true  ED A0 BD  len=3             ← Lua 5.5 不报错，产出非法 UTF-8
-- F. 文件字节保真 --
fs byte identical : true
-- G. 非法 UTF-8 检测 --
utf8.len(invalid) : ok=true n=nil badPos=1               ← 可用于前置拒绝
```

## 已知的 harness 局限（读证据时注意）

1. **Lua 5.5 ≠ Cobalt**。`utf8.char`、`utf8.len`、`utf8.codes` 在两者上的边界行为可能不同；凡涉及 `utf8.char(0xD83D)` 的结论都必须由 T3 复核。
2. dry-run 最后一行 `serialize invalid : ok=false 'utf-8' codec can't decode …` 是 **Python mock 的字符集解码失败**（Lupa 在把非法字节转成 Python `str` 时抛错），**不是** CC 的行为；ROM 的序列化器对非法字节不报错、只会照样转义。该行不构成任何结论。
3. mock 的 `fs` 是内存字典，只能证明"探针的读写路径与字节比对逻辑正确"，不能证明 CC 文件系统的实际行为。

## 复现方式

```powershell
cd "E:\deepseek工作区\1号工作区\SIGILS-M7\M7-UTF8.0\probes"
python harness_lupa.py          # 覆盖写 ..\evidence\probe-dryrun.txt
cd ..\evidence
node utf8-roundtrip.mjs         # 覆盖写 utf8-roundtrip.txt
```

实机上：把 `probes/probe-utf8.lua` 拷到电脑（如 `/utf8-probe.lua`），执行 `utf8-probe`，然后把 `utf8-probe.txt` 取回。
