# SIGILS 独立 Web 编辑器 — 交付说明

**交付版本：** M5.1 / M5.2 / M5.4 + 交互与中文界面改版
**交付日期：** 2026-11-12
**目标环境：** Minecraft 1.20.1 Forge · CC:Tweaked · Create 6.0.8 Fix · SIGILS v4.3
**工程规模：** 44 个源码/配置文件，约 3.4k 行（不含 lock 文件）

---

## 一、交付内容

```
SIGILS-独立编辑器-交付包/
├─ 00-交付说明.md              本文件
├─ 01-源码/SIGILS-Web/         完整工程（npm workspaces，不含 node_modules）
├─ 02-构建产物/web-dist/        可直接由静态服务器托管的浏览器端产物
├─ 02-构建产物/server-dist/     编译后的 relay 服务器（node 直接运行）
└─ 03-文档/
   ├─ CHANGELOG.md             分阶段变更记录
   └─ M5-基线报告与实施方案.md   接手时的基线审计与实施方案
```

### 30 秒启动（本地联调）

```powershell
# 解压后在 01-源码/SIGILS-Web 目录执行
npm.cmd install --registry=https://registry.npmmirror.com
npm.cmd run dev:server      # 终端 A：relay，监听 0.0.0.0:3000
npm.cmd run dev:web         # 终端 B：编辑器，http://localhost:5173
```

> 若 PowerShell 报“禁止运行脚本”，用 `npm.cmd` 代替 `npm`，或执行一次
> `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`。
> 本机实测 `registry.npmjs.org` 直连超时，必须用镜像源。

### 生产运行（不装开发依赖）

```powershell
node 02-构建产物/server-dist/index.js        # 需要 ws 依赖，见下方说明
# web-dist 用任意静态服务器托管，例如 npx serve 02-构建产物/web-dist
```

`server-dist` 仍依赖 `ws`，最省事的做法是回到源码目录执行 `npm.cmd run build:server` 后
`npm.cmd run dev:server`（或 `node apps/server/dist/index.js`）。

---

## 二、项目定位与不可破坏的边界

目标：做一个**完全独立**的 SIGILS Web 编辑器，首期覆盖 Replica（结构复刻）、Create（过滤与运输配置）、Config（配置管理）。

硬约束（来自交接文档，全部保留）：

- 不修改上游 SIGILS 网站，不修改既有 WebSocket 协议与消息名。
- 不修改 `factory.json` 结构与字段；Pipe 只连 Group，Machine 持有 Group，Group slots 为 `{periphId, slot}`。
- CC:Tweaked 游戏端是工厂数据与持久化的**唯一权威来源**，relay 只转发、不落库、不覆盖。
- 不做乐观更新：写操作必须等 `ConfirmationResponse` / `CcUpdatedFactory` 的 diff。
- 未确认的写请求断线后**不自动重发**。
- 会话码由 CC 生成（4 位大写 A–Z），relay 原样保留。
- 过滤语义（`#` / `!#` / `addr:` / `?` / `*` / 字符集 / 花括号 / 引号空格 / 空格 AND / `|` OR / `!`）不变。

---

## 三、系统架构

```
浏览器（React 18 + React Flow 11 + jsondiffpatch）
   │  WebSocket（自有消息，不改协议）
   ▼
relay（Node.js + ws）
   │  只转发：Session / FactoryGet / CRUD / BatchRequest / CcUpdatedFactory
   ▼
CC:Tweaked（SIGILS v4.3 Lua，工厂数据与持久化的权威方）
```

| 层 | 目录 | 职责 |
|---|---|---|
| 共享类型 | `packages/factory-model` | Factory / Pipe / Group / Machine 类型与结构、引用校验 |
| 协议契约 | `packages/protocol` | 消息类型、请求构造类型、批量请求约束 |
| 过滤文档 | `packages/filter-syntax` | v4.3 过滤语义与示例（仅文档级契约） |
| 中继服务 | `apps/server` | 会话、重连令牌、单编辑器配对、outbox、healthz、Origin 白名单 |
| 编辑器 | `apps/web` | 画布、检视面板、槽位编辑、建组/拆分、导入导出 |
| 测试 | `tests` | 契约测试、动作构造、协议模拟、节点渲染数据 |

---

## 四、功能清单

### 已实现

| 模块 | 能力 |
|---|---|
| 会话 | 输入 CC 生成的四位码加入；断线 3 秒重连；重连后重新 `FactoryGet`；空闲 10 分钟超时；主动断开 |
| 快照 | `FactoryGet` 后结构与引用校验；失败会明确报错而不是空白画布 |
| 实时同步 | 顺序应用 `jsondiffpatch` diff；`CcUpdatedFactory` 增量更新；手动「重新同步工厂」 |
| 结构编辑 | Pipe 增删改与过滤表达式；Machine / Group 位置保存；Item ↔ Fluid 连线隔离 |
| 管理 | Machine / Group 改名；删除 Group（由游戏端级联删 Pipe、必要时删 Machine）；删除 Machine（Batch 删除其全部 Group）；缺失外设移除；可用外设添加为机器 |
| 分组 | 从某分组拆分出新分组（一个 `BatchRequest`）；从「未分配槽位」新建分组；分组槽位整表编辑；同一机器内分组间槽位移动 |
| 画布 | 分组节点按 9 列槽位网格渲染，每块显示槽位号并按 `periphId` 上色；节点标题可折叠槽位；外设全部缺失时节点红框半透明并标注「外设缺失」 |
| 界面 | 全屏画布 + 四角浮动卡片；卡片可折叠；窄屏默认隐藏面板可一键呼出；全局中文（品牌词 SIGILS 除外）；禁用误选文字 |

### 未做（明确不在本版范围）

- 跨机器槽位迁移（上游没有原子协议，多步组合会留下半成品）。
- 液体分组槽位手工编辑（`slot = nil` 由游戏端维护）。
- 分组合并 / 跨机器合并（原 M5.3）。
- 拖拽式分组（把槽位或外设直接拖到别的机器）。
- 上入下出手柄、Minecraft 像素风格配色与字体（视觉一轮，见第八节）。

---

## 五、协议依据（以 v4.3 Lua 源码为准）

接手后逐条核对了 `controller.lua` / `factory.lua` / `machine.lua` / `filter.lua`，得到以下会直接影响实现的结论：

| 事实 | 影响 |
|---|---|
| 流体储罐分组由 `addFluidTank` 生成 `slots = {{periphId=..., slot=nil}}`，JSON 中无 `slot` 字段 | 原校验器要求整数槽位，**含储罐的工厂会被整体判非法**，已修正并加回归测试 |
| `groupAdd` 直接插入请求里的 group，不生成 ID、不查重 | ID 冲突会**静默覆盖**旧分组，前端必须自行保证唯一 |
| `groupEdit` 对任意 key 直接赋值（含 `id`、`fluid`） | 前端只允许 `nickname` / `x` / `y` / `slots`，避免破坏 map key 不变量 |
| `GroupDel` 会级联删除相关 Pipe；机器无分组时连机器一起删 | 删除机器改为批量 GroupDel，而不是直接 `MachineDel` |
| `periphDel` 会清掉该外设槽位，并把变空的分组删掉 | 槽位编辑禁止提交空数组，避免触发隐式删组 |
| `BatchRequest` 先校验连续整数键，再按 `1..n` 顺序执行 | **顺序确定**；交接文档里“用 pairs、不要假设顺序”的说法与源码不符，以源码为准 |
| 批量请求中未知类型被静默忽略，仍返回 `ok:true` | 前端对请求类型做白名单校验，不能只看 `ok` |
| 单条请求类型未知时**完全不响应** | 编辑器只能等 15 秒超时，不能靠超时判断错误类型 |
| `PeriphAdd` 的 `options` 会用 `pairs` 遍历，且能覆盖 `machine.id` / `groups` | 前端只传 `x` / `y`，不暴露任意字段 |
| CC 重连用 `SessionRejoin` + token，并同步等待确认（`ws.receive(8)`） | relay 必须先回确认再 flush outbox |
| 会话码 `Utils.randomString(4)` 只含大写字母 | relay 校验 `^[A-Z]{4}$`，不代替 CC 生成 |

对照上游仓库（`SIGILS-master`）还确认了两点实现风格：

- 官方客户端的「拆分分组」同样要求**源分组不变空**，我们的校验与之一致。
- 官方在重写槽位列表时按「槽位号 → 外设 ID」排序，我们已对齐，减少无谓 diff。

---

## 六、工作过程记录

### 第 0 步：接手与解压

- 三个 zip + 一份 docx 指令解压到工作区；docs 包内中文文件名是 UTF-8 但未打标记，用脚本按 cp437→UTF-8 还原后才正确落盘。
- 工作区整理为 `SIGILS-Web`（工程）、`SIGILS-v4.3-source`（上游 Lua）、`sigils-v4.3-deploy`（游戏端部署包）、`SIGILS-Handoff`（交接文档）。

### 第 1 步：基线审计（首轮工作）

实测结果（不是推断）：

| 检查 | 结果 |
|---|---|
| `npm install` | 官方源不可达；换镜像后 164 包成功 |
| `npx tsc --noEmit` | 通过（但只覆盖 `packages/**`，不含 apps） |
| `npx vitest run` | **5 项失败 / 18** |
| `npm run build:server` | **失败**（TS2322 类型窄化） |
| `npm run build:web` | **失败**（React Flow 11 无 `edgesDeletable` 属性） |

结论：M0–M4 **从未构建成功、从未跑通测试**。5 项失败中 4 项是测试自身把 `idFactory` 工厂函数当参数传、1 项是期望值与校验器不一致。

### 第 2 步：M4.1 基线修复

修好两处编译错误、放宽流体槽位校验、修正 5 处测试，并新增流体槽位回归测试；四项检查全部转绿。

### 第 3 步：M5.1 / M5.2（分组与槽位）

新增 `groupActions.ts`，把上游缺失的校验补在前端：ID 冲突、重复槽位、抢占兄弟分组槽位、跨机器迁移、空分组、液体分组编辑。界面加「分组槽位」「新建分组」两块。

### 第 4 步：M5.4（协议模拟）

按 `controller.lua` 语义写了内存版 CC（`tests/support/fake-cc.ts`）：staged clone → 单次保存 → 提交 → 返回 jsondiffpatch diff，并复刻了「批量里未知类型忽略」「单条未知类型不响应」「保存失败整体回滚」。用 18 项用例覆盖握手、11 类工厂消息、批量顺序、`CcUpdatedFactory`、重连、未确认请求超时。

### 第 5 步：交互缺陷修复

用户反馈「按住才出现详情、松开就没了」。根因：选中态依赖 React Flow 的 `onSelectionChange`，而工厂数据每次变化都会整体重建节点对象，新对象不带 `selected`。改为自持选中态 + 重建时回贴 `selected`，并保留本地拖动位置。

### 第 6 步：布局与可用性

改成全屏画布 + 左上（会话、缺失/可用外设）、右上（检视面板、分组槽位、新建分组）浮动卡片，底部计数与面板开关。卡片可折叠，窄屏默认收起，避免遮挡画布。

### 第 7 步：中文与可视化

- 全部界面文案中文化（品牌词 SIGILS 除外），页面标题与 `lang` 同步。
- 分组节点渲染 9 列槽位网格，按外设哈希上色，标题可折叠。
- 缺失外设的节点红框 + 半透明 + 文字标注。
- 关闭界面文字误选（`user-select: none`，输入类控件除外）。
- 修掉折叠态高度小于内容导致摘要行被裁切的问题。

### 第 8 步：交付整理

完整跑一遍 typecheck / 测试 / 双端构建，生成本文档与打包。

---

## 七、质量验证（本次交付实测）

| 检查 | 命令 | 结果 |
|---|---|---|
| 类型检查（包 + 应用 + 测试 + 服务端构建） | `npm run typecheck` | 通过 |
| 单元/契约/模拟测试 | `npx vitest run` | **54 项通过，9 个文件** |
| 浏览器端生产构建 | `npm run build:web` | 通过（JS 341 kB / gzip 111 kB） |
| 服务端构建 | `npm run build:server` | 通过 |
| 浏览器渲染与交互冒烟 | 生产构建 + 无头浏览器 | 通过：面板齐全、选中持久、折叠正常、无 React 报错、无蓝选 |
| 真实 CC:Tweaked 联机 | — | **未执行**（本机无游戏环境） |
| Minecraft / Forge / Create 实际世界 | — | **未执行** |

测试覆盖分布：协议契约 2、工厂模型 3、过滤契约 3、流体槽位 3、M4 动作 5、M5 分组/槽位 10、节点渲染数据 5、会话管理 5、协议模拟 18。

---

## 八、已知限制与风险

1. **未做真实联机验证**：所有结论来自静态检查、单元测试与协议模拟。真实外设时序、Create 动画、断线重连时序仍需进游戏确认。
2. **会话强度弱**：4 位字母约 45.7 万组合、无鉴权、relay 无速率限制。只适合内网或可信环境，公网必须 TLS 且不要暴露 3000 端口。
3. **视觉未还原**：当前是深色现代风；上游是 Minecraft GUI 灰阶 + 像素字体 + 上入下出 + 品红 Pipe。
4. **许可证待定**：上游仓库根为 GPL-3.0-or-later，`Minecraft.otf` 属 Mojang 资产不可再分发。本版**未复制**上游代码与字体；若要直接移植上游组件，本项目需按 GPL-3.0 发布。
5. **跨机器迁移缺失**：上游没有原子协议，强行组合会留下半成品，因此不提供。
6. **relay 不持久化**：进程重启后所有会话失效，属设计选择。

### 常见故障对照

| 现象 | 原因 | 处理 |
|---|---|---|
| CC 一直 `Trying to connect...` | IP/端口错、防火墙、relay 未启动 | 先访问 `http://<ip>:3000/healthz` |
| CC 报 `Failed to create session` | 用了 `localhost`，或 `wss://` 指向纯 `ws` 服务 | 改局域网 IP + `ws://` |
| 浏览器报连接错误但 relay 正常 | HTTPS 页面连 `ws://`（混合内容） | 用 `wss://` 或本地 http 页面 |
| 加入失败 `Session ID does not exist` | CC 未按 E / 已关闭会话 / 码输错 | 回终端确认当前码 |
| 连上立刻出错 | 工厂校验失败 | 看页面错误文本；检查 `factory.json` 的 slots |
| 拔设备后界面无变化 | 拔的正是 CC 联网的调制器（等于断线） | 保持 CC 在线，拔**外设那台**的调制器；或点「重新同步工厂」 |

---

## 九、联机测试清单（进游戏时逐项勾）

准备：备份 `factory.json`、用测试存档、记下主机局域网 IP、放 2–3 个箱子 + 1 个流体储罐 + 1 个 Packager。

CC 端：把 `/sigils-config.json` 的 `server` 改为 `ws://<主机IP>:3000`，重启电脑，按 E 生成四位码。

| # | 操作 | 期望 |
|---|---|---|
| 1 | 浏览器输入四位码连接 | 状态到「在线 · 已连接」，画布与游戏一致；**含储罐也能连上** |
| 2 | 改分组昵称 | 确认后才变化；`factory.json` 中 nickname 一致 |
| 3 | 连线两个分组 | 生成 Pipe；Item ↔ Fluid 被拒 |
| 4 | 保存过滤 `#仓库A` | `factory.json` 的 `pipe.filter` 一致 |
| 5 | 删除分组 | 关联 Pipe 消失；最后一个分组时机器一起消失 |
| 6 | 删除机器 | 逐组级联，无孤儿记录 |
| 7 | 插上新箱子 → 添加为机器 | 新机器 + 分组出现，available 清空 |
| 8 | 移除缺失外设 | 槽位、空分组、相关 Pipe 一并清理 |
| 9 | 从分组拆分新组 | 新建分组只含勾选槽位，源分组保留其余 |
| 10 | 编辑 / 移动槽位 | 只影响目标分组，不抢占兄弟分组槽位 |
| 11 | 两个浏览器用同一码 | 第二个提示「已有人在编辑」 |
| 12 | 断开 CC 网络（勿按 E）→ 10 秒内恢复 | 浏览器自动重连并重拉快照；超时则请求失败且不自动重发 |
| 13 | 空闲 10 分钟 | 双方收到空闲超时被断开 |
| 14 | 拔某一外设的调制器（CC 保持在线） | 该节点变红半透明，缺失外设列表出现 |

---

## 十、后续路线建议

| 优先级 | 事项 | 说明 |
|---|---|---|
| 高 | 真实联机回归 | 按第九节清单跑一遍，把结果写回 CHANGELOG |
| 高 | 视觉一轮 | 上入下出手柄、Minecraft 灰阶配色、品红 Pipe、像素字体（需先定许可证方案） |
| 中 | M5.3 分组合并 / 跨机器合并 | 需先确定 Pipe、slots、液体类型的级联语义与二次确认 |
| 中 | M6 配置可靠性 | 原子写入、损坏恢复、保存失败保护（游戏端已有部分实现，需与编辑器侧对齐） |
| 低 | M7 外设缓存与信息层 | 缓存过期、断开状态、重连一致性 |

---

## 十一、文件索引（源码）

| 文件 | 行数 | 作用 |
|---|---|---|
| `apps/web/src/App.tsx` | 474 | 画布、浮层卡片、检视面板、建组与槽位交互 |
| `apps/web/src/websocket/useSigilsConnection.ts` | 318 | 连接、心跳、重连、diff 应用、请求超时 |
| `apps/web/src/groupActions.ts` | 263 | 建组/拆分/槽位更新/槽位移动与校验 |
| `apps/web/src/factoryToFlow.ts` | 148 | Factory → 画布节点（槽位网格、缺失标记、尺寸） |
| `apps/web/src/factoryActions.ts` | 49 | 改名、删除、外设增删、连线的请求构造 |
| `apps/server/src/index.ts` | 220 | relay 主流程与消息分发 |
| `apps/server/src/session-manager.ts` | 113 | 会话、令牌、outbox、超时 |
| `packages/factory-model/src/index.ts` | 171 | 数据模型与两级校验 |
| `packages/protocol/src/index.ts` | 73 | 消息类型契约 |
| `tests/support/fake-cc.ts` | 254 | v4.3 controller 语义的内存模拟 |
| `tests/protocol-sim.test.ts` | 297 | 18 项协议模拟 |
| `docs/*.md` | 230 | 协议基线、会话服务器、浏览器会话、过滤语法、工厂操作 |

---

**一句话总结：** 这是一个与 SIGILS v4.3 协议兼容的独立 Web 编辑器，工程可构建、测试可运行、功能覆盖到分组与槽位管理；视觉还原和真实游戏内验证是下一阶段的两件事。
