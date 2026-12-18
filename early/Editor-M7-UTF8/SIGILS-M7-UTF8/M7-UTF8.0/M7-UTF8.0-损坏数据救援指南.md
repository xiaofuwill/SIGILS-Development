# M7-UTF8.0 已损坏数据救援指南

适用范围：在 **修复版 CC 程序（M7-UTF8.1）之前** 保存过中文昵称的存档。
本指南只处理**昵称**，不动 ID、槽位、管道与结构；不改优先级为"先备份、再判断、最后才写回"。

> 已修复版本不会再产生新的损坏。本指南是把**旧损坏**救回来。

---

## 1. 先确认症状

| 现象 | 含义 |
|---|---|
| 浏览器里昵称显示 `ä¸»ä»åº`、`Ã¤Â¸Â»` 这类拉丁字符 | 典型 Latin-1 误读，可自动修复 |
| 昵称长度看起来翻倍、`factory.json` 体积明显变大 | 已经过至少一轮"保存→载入"，仍可修复（层数=倍数次数） |
| 昵称里出现 `�`（U+FFFD）或乱码方块 | 字节已丢失/被替换，通常**不可**自动恢复 |
| 游戏内 `cat factory.json` 看到 `\u00E4\u00B8\u00BB…` | 确认：这是被逐字节转义的中文 |

判断依据始终是**原始字节**，不是截图。

---

## 2. 备份（不做这一步不要往下走）

在 CC 电脑的 shell 里：

```lua
-- 1) 停掉 SIGILS（按 Q），确认没有进程在写
-- 2) 列出所有相关文件
ls
-- 期望看到：factory.json  factory.json.tmp  factory.json.prev
--           factory.json.bak  factory.json.bak.tmp  factory.json.bak.prev
--           factory.json.corrupt-backup-<epoch>  recovered-from-*
```

把**全部**这些文件复制到别处（电脑上的一个备份目录，或另一台 CC 电脑）：

```lua
mkdir backup-utf8
copy factory.json backup-utf8/factory.json
-- 对每个存在的 .bak / .prev / .corrupt-backup-* 重复一次
```

再用游戏外手段（`wget` / 磁盘驱动器 / 复制粘贴）把 `backup-utf8` 拿到 PC 上留档。
**不要删除任何 `corrupt-backup-*` 或 `recovered-from-*`**：它们是原始字节的最后证据。

---

## 3. 自动救援（在 PC 上跑，不碰原文件）

工具：[`tools/repair-factory-nicknames.mjs`](tools/repair-factory-nicknames.mjs)（Node 20+，无依赖）。

```bash
# 0) 工具自检（会用合成样本验证解码逻辑）
node tools/repair-factory-nicknames.mjs --self-test

# 1) 只看不改：打印每个昵称的修复前后与层数
node tools/repair-factory-nicknames.mjs --input factory.json

# 2) 确认无误后生成修复副本（原文件保持不变）
node tools/repair-factory-nicknames.mjs --input factory.json --output factory.repaired.json
```

它做的事只有一件：把字符串按 Latin-1 还原成字节、再按 UTF-8 解码，重复到不再变化或解码失败为止。

- `passes=1`：坏了一轮（`ä¸»ä»åº` → `主仓库`）
- `passes=2`：坏了两轮（`Ã¤Â¸Â»…` → `主仓库`）
- `passes=0` 且标记 `SUSPICIOUS`：看着像乱码但解不动 → 走第 4 节

输出里带 `!` 的行说明修复后的昵称超限（>24 码点 / >72 字节）或含 U+FFFF 以上字符，需要人工改短。

---

## 4. 无法自动恢复的情况

| 情况 | 处理 |
|---|---|
| 解出 `�` 或非法字节（如 `ED A0 BD`，代理项残留） | 原始字节已不可逆。**手工重命名**该机器/容器/管道，不要试图还原 |
| 昵称里混入非昵称内容（例如整段 JSON 片段） | 同上，手工重命名 |
| 文件本身不是合法 JSON | 用 `factory.json.corrupt-backup-*` / `.prev` 做对照；必要时走既有的恢复流程（`sigils.lua` 启动时的 `recoverFactory`），本指南不替代它 |

手工重命名的位置：浏览器画布选中该节点 → 检视面板 → 昵称 → 保存（需要修复版 CC）。

---

## 5. 写回与验收

1. 把 `factory.repaired.json` 传到 CC 电脑（`wget http://<你的PC>:8000/factory.repaired.json factory.json`，或 `edit factory.json` 小改）。
2. **先确认 `SIGILS` 已退出**，再覆盖 `factory.json`。
3. 启动程序，观察：
   - 没有 `recovery started` 之类的告警；
   - 浏览器里昵称是正常中文；
   - 再保存一次昵称后，`factory.json` 里应是 `\u4E3B\u4ED3\u5E93` 形式（纯 ASCII 文件）。
4. 逐项核对（T1 即可完成，无需实机）：

```bash
node -e "const f=require('./factory.repaired.json');console.log(Object.keys(f.machines).length,Object.keys(f.groups).length,Object.keys(f.pipes).length)"
```

   - 机器/容器/管道数量与恢复前一致；
   - 没有新增或丢失的 `id`；
   - `missing` / `available` 未被改动。

5. 保留 `backup-utf8` 至少到确认业务正常为止。

---

## 6. 防复发

1. 升级到修复版（M7-UTF8.1）后**先跑探针** `probes/probe-utf8.lua`，确认 `unicode_strings` 分支输出 `\u4E3B` 而不是 `\u00E4`。
2. 改一个昵称，然后 `cat factory.json` 检查它是否为 `\uXXXX` 形式、文件是否仍为纯 ASCII。
3. 只有第 2 步通过，才继续批量使用中文昵称。

---

## 7. 禁止事项

- 不要用记事本/编辑器"另存为"改变编码后写回（会引入 BOM 或转码）。
- 不要在**仍损坏**的文件上继续用旧版程序保存（每次保存都在放大损坏）。
- 不要删除 `corrupt-backup-*`、`recovered-from-*`、`.bak`、`.prev`。
- 不要把救援脚本当成自动批处理：它的输出必须人工看一遍再写回。
