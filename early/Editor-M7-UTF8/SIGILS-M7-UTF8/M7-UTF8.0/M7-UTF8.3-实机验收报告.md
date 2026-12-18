# M7-UTF8.3 实机验收报告（Cobalt 实机 / CC:T 1.120.2）

> 证据等级：**T3（真实 Minecraft 存档 + 真实 CC:T 电脑 + 真实 Relay + 真实浏览器）**。
> 与 T1（Node/Lupa 模拟）的区别：本报告所有结论均来自实机运行，并逐条核对磁盘文件的**原始字节**，不以 UI 截图代证。

- 生成时间：2026-11-14 11:5x（Asia/Shanghai）
- 执行人：DeepSeek 代理（自动化）/ 用户（游戏内按键与场景确认）

---

## 1. 环境

| 项 | 值 |
|---|---|
| 存档 | `D:\PCL2\Snapshot 2.10.2\.minecraft\versions\HBF\saves\新建筑档+机器档` |
| 电脑 | `computercraft\computer\192`，世界坐标 `226, -60, -325` |
| CC:T | `cc-tweaked-1.20.1-forge-1.120.2.jar`（3,094,970 B，SHA-256 `3eff8465…127a56`） |
| 加载器 | Forge 47.x（见 `M7-UTF8.0-基线记录更正（Forge）.md`） |
| SIGILS 版本 | v4.3 + 本次 UTF-8 修复（部署进 `.sigils/`，原目录备份为 `.sigils.pre-utf8`） |
| Relay | 从 `work\SIGILS-Web` 构建，`PORT=3001 node dist/index.js` |
| 前端 | `work\SIGILS-Web\apps\web`，`VITE_SIGILS_WS_URL=ws://127.0.0.1:3001`，Vite 5173 |
| 驱动方式 | 无头 Edge + puppeteer-core（`tools\e2e-utf8*.mjs`）；桥 `cct-live` 用于读屏与开关机 |
| 会话码 | `VNSW`（第一轮）、`DFAH`（第二轮） |
| 测试对象 | 机器 `minecraft:chest_44`、容器 `minecraft:chest_44:g1`、管道 `7c8ffb51-6e45-4d48-8799-5b09b13d651b` |

---

## 2. 结论

**UTF-8 中文昵称链路在实机上打通，判定为「通过」。**

- 中文写入后落盘为**纯 ASCII** 的 `\uXXXX` 单码点转义（`主仓库` → `"\u4E3B\u4ED3\u5E93"`），文件高位字节数 **0**；
- 载入→再保存**不再放大**（8,145 B 进、8,145 B 出），修复前该场景会 9 B → 18 B 每轮翻倍；
- Emoji（U+FFFF 以上）与超长昵称被前后端双双拒绝，错误文案明确；
- 损坏恢复保护未削弱：损坏文件被**逐字节**归档，live 从 `.bak` 恢复后仍可正常读写中文。

限制：本轮未覆盖 IME 中文输入法逐字候选的真实按键路径（自动化只能注入已成形字符串），也未触发 `CcUpdatedFactory` 服务端主动推送分支。见 §6。

---

## 3. 生命周期矩阵（U01–U15）

| 编号 | 场景 | 预期 | 实测 | 结果 |
|---|---|---|---|---|
| U01 | 浏览器输入中文 | 不丢字、不转义 | 注入 `主仓库` 后输入框逐字回显一致（自动化非 IME 路径） | ✅（受限） |
| U02 | 提交 `MachineEdit` | 前端不乐观更新，等服务端确认 | 点「保存昵称」后先等待，随后 `已同步游戏端工厂数据` | ✅ |
| U03 | Relay 转发 | 不转码、不二次编码 | 经 `ws://127.0.0.1:3001` 到达 CC，回显与落盘均为同一字符串 | ✅ |
| U04 | CC 解析 | `unserializeJSON` 得到正确 UTF-8 字节 | 检视面板与画布均显示 `主仓库` | ✅ |
| U05 | Factory 落盘 | `"nickname":"\u4E3B\u4ED3\u5E93"`，文件纯 ASCII | 8,145 B，highBytes=0，无 `\u00E4` | ✅ |
| U06 | 浏览器显示 | 显示中文而非 `ä¸»ä»åº` | 画布 `别名 · 主仓库` | ✅ |
| U07 | 刷新页面重连 | 仍显示中文 | 重载 + 重连后 `别名 · 主仓库`，输入框 `主仓库` | ✅ |
| U08 | CC 重启重载 | 不放大、不损坏 | 重启后重新落盘，仍 8,145 B，`\u4E3B…` 原样 | ✅ |
| U09 | 清空昵称 | 字段移除、显示回落 | 画布回落 `外设机器 · 1 个容器`，文件无该字段 | ✅ |
| U10 | 修改为繁体 | 正常保存 | `主倉庫` 写入成功，字节正常 | ✅ |
| U11 | `BatchRequest` | 多子请求一次确认、diff 正确 | 拆分分组（`GroupAdd`+`GroupEdit`）与合并删除（`GroupEdit`+`GroupDel`）均成功，中文昵称随 diff 正确显示 | ✅ |
| U12 | Delta 应用 | 响应 diff 直接更新 UI，无需重载 | 每次操作后画布即时更新，未触发全量 `FactoryGet` | ✅ |
| U13 | 备份恢复 | 从 `.bak` 恢复 | 见 U14 同一轮：`recovered-from-bak` 归档 + live 恢复 | ✅ |
| U14 | 损坏恢复 | 归档原文件、从备份恢复、保护不削弱 | 截断成 200 B → 判定损坏 → 归档 200 B 原文件 → 从 `.bak` 恢复 8,145 B | ✅ |
| U15 | 旧 ASCII 兼容 | 旧数据不变 | `Inventory` / `Fluid tank` / `""` 全部原样 | ✅ |

---

## 4. 字节级证据

| 时点 | 文件 | 大小 | 高位字节 | 关键内容 |
|---|---|---|---|---|
| 修复前基线 | `factory-live.json`（M6.2.2.4.4 抓帧） | 9,103 | 0 | 昵称全 ASCII |
| 改名后 | `evidence\factory-utf8-live.json` | 8,145 | 0 | `"nickname":"\u4E3B\u4ED3\u5E93"` |
| 重启重载后 | 现场 `factory.json` | 8,145 | 0 | 同上，**无翻倍** |
| 损坏归档 | `evidence\factory-corrupt-archive-200B.bin` | 200 | 0 | 与截断后的原文件**逐字节相同**（`SequenceEqual` = True） |
| 恢复源归档 | `factory.json.recovered-from-bak-1794627569588` | 8,145 | 0 | 与 `factory-utf8-live.json` **哈希相同**（`BFD0A0B6…`） |
| 拆分后 | 现场 `factory.json` | 8,266 | 0 | 新增 `minecraft:chest_44:g2` → `"\u5206\u4ED3\u7532"` |
| 合并回滚后 | 现场 `factory.json` | 8,145 | 0 | `分仓甲` 消失，回到操作前大小 |
| 管道改名后 | `evidence\factory-utf8-final.json` | 8,189 | 0 | `"nickname":"\u4E3B\u4ED3\u5E93\u7BA1\u9053"`，`filter` 保持 `""` |

> 注意：`factory.json` 的**键顺序**会随 Lua 表遍历顺序变化，因此跨次保存不宜用整文件哈希比对；本轮所有判断均基于「内容 + 高位字节 + 关键字段」三重核对。恢复源与损坏归档两次比较是文件级不变式，可用哈希。

---

## 5. 拒绝路径（实机）

| 输入 | 前端文案 | 是否发请求 |
|---|---|---|
| `仓库📦` | `昵称不支持 Emoji 及 U+FFFF 以上的字符。` | 否 |
| 25 个汉字 | `昵称最多 24 个字符（当前 25 个）。` | 否 |
| 孤立代理项（脚本构造） | `昵称包含无效的 Unicode 字符，请重新输入。` | 否（T1 覆盖） |

服务端侧（CC `batchValidation`）为同一规则的 fail-closed 复校：前端被绕过时由 CC 返回 `edits.nickname …` 类错误，二者文案不同源、互不依赖。

---

## 6. 未覆盖项与限制

| 项 | 状态 | 说明 |
|---|---|---|
| IME 逐字候选输入（U01 真值） | 未覆盖 | 自动化只能 set/type 成形字符串；需人工用中文输入法连续输入 3–5 字观察是否丢字 |
| `CcUpdatedFactory` 主动推送（controller.lua:423） | 未覆盖 | 需要世界侧外设增删触发；本轮所有 diff 都走 `sendConfirmation` 分支 |
| 多客户端并发编辑 | 未覆盖 | 单编辑器语义下未构造双端争用 |
| `.pkg` 重建与逐文件解码比对 | 未做 | 属 M7-UTF8.4，需从同一份最终源码重新打包 |
| 非法 UTF-8 的真实投递 | 未覆盖（T1 覆盖） | 浏览器无法直接构造非法字节；已在 Lupa 侧验证拒绝逻辑 |

---

## 7. 本轮发现的小问题（不影响 UTF-8 验收，建议记入 M7.1/功能池）

1. **合并对话框文案**：源容器没有关联管道时仍显示「源容器关联的 **0 条**管道也会被删除。」——应整条省略或改为「无关联管道」。
2. **拆分面板的两段式选择**：必须先选机器才会出现「来源分组」下拉，切换到别的机器时旧分组会残留一瞬；建议改为两级联动 + 空态提示。
3. **「0 条管道」类复数文案**：文案模板统一走「N 条/N 个」，缺少零值特例。
4. **fitView 未把节点全部纳入视口**（首次连接后 `分仓甲` 落在 y=906，视口 900）：与 M7.0 记录的 `fitViewOptions padding 0.25` 无 `maxZoom` 同源，建议 M7.1 一并处理。

---

## 8. 复现命令

```powershell
# 1) Relay（3001，与 sigils-config.json 一致）
cd E:\deepseek工作区\1号工作区\SIGILS-M7\work\SIGILS-Web
$env:PORT=3001; node apps/server/dist/index.js

# 2) 前端
cd apps\web
$env:VITE_SIGILS_WS_URL="ws://127.0.0.1:3001"; npx.cmd vite --port 5173 --strictPort

# 3) 游戏内按 E 取会话码，然后：
cd E:\deepseek工作区\1号工作区\SIGILS-M7\tools
node e2e-utf8.mjs <CODE> 主仓库          # 改名 + 拒绝路径
node e2e-utf8-lifecycle.mjs <CODE>       # 刷新/繁体/清空/复原
node e2e-utf8-batch.mjs <CODE>           # 拆分（BatchRequest）
node e2e-utf8-merge.mjs <CODE>           # 合并回滚（BatchRequest）
node e2e-utf8-pipe.mjs <CODE>            # 管道中文昵称
```

---

## 9. 现场状态与回退

- `minecraft:chest_44` 的昵称现为 **`主仓库`**，管道 `7c8ffb51…` 昵称为 **`主仓库管道`**，其余数据未变——这些是本次验收留下的**真实数据**，可作为「中文已生效」的现场证明。
- 如需全部回退：
  1. 在编辑器里把昵称清空（或改回 `Inventory`），保存一次；
  2. 停电脑 → 用 `factory.json.recovered-from-bak-1794627569588` 覆盖 `factory.json` → 开机；
  3. 若要连代码一起回退：`.sigils` 目录换回 `.sigils.pre-utf8`。
- 归档文件（`factory.json.corrupt-*`、`factory.json.recovered-from-bak-*`）**不要删除**，它们是 U14 的原始证据。
