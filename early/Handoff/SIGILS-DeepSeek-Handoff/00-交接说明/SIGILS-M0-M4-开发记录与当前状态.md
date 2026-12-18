# SIGILS Independent Web Editor — M0–M4 开发记录与当前状态

**记录日期：** 2026-11-11  
**工程基线：** M0–M4  
**下一阶段：** M5  
**目标环境：** Minecraft 1.20.1 Forge、CC:Tweaked、Create 6.0.8 Fix、SIGILS v4.3

## 1. 项目目标

开发一个完全独立的 SIGILS Web Editor，首期功能范围为 Replica、Create、Config。项目必须兼容现有 SIGILS v4.3 游戏端协议和 Factory 数据结构，不修改上游网站，不把服务器变成 Factory 数据权威来源。

## 2. M0 — 项目骨架

- React 18 + TypeScript + Vite。
- React Flow 11 离线画布。
- 协议、Factory 数据模型、过滤语法基础包。
- 文档：`PROTOCOL-BASELINE.md`、`FILTER-SYNTAX.md`。

## 3. M1 — 工厂结构编辑

- Machine → Group 层级。
- Group-to-Group Pipe。
- Create 过滤器辅助功能。
- 本地 JSON 导入和导出。

## 4. M2 — 独立通信服务器

位置：`apps/server/`

- Node.js + TypeScript + `ws`。
- HTTP `/healthz` 和 `/`。
- CC 通过 SessionCreate 建立会话，生成 reconnect token。
- Session Code 格式为四位 A–Z 大写英文字母，来源于 CC，不由服务器代替生成。
- SessionJoin：一个 Session 一个 active editor。
- SessionRejoin：token 校验并替换旧 CC socket；旧 socket close handler 有身份保护。
- 服务器只 relay opaque JSON，不存储 Factory。
- CC 断线时，带 reqId 的 editor 消息最多暂存 10 秒；超时会失败响应并关闭 editor。
- 重连时先回复 SessionRejoin ConfirmationResponse，再 flush queued editor messages，以匹配 CC 同步等待确认的行为。
- 可选 Origin allowlist；无 Origin 的 CC 客户端允许连接。
- 默认配置：HOST=0.0.0.0、PORT=3000、IDLE_TIMEOUT_MS=600000、OUTBOX_TIMEOUT_MS=10000、MAX_PAYLOAD_BYTES=104857600。

## 5. M3 — 浏览器实时连接

主要文件：

- `apps/web/src/App.tsx`
- `apps/web/src/factoryToFlow.ts`
- `apps/web/src/sampleFactory.ts`
- `apps/web/src/websocket/useSigilsConnection.ts`
- `apps/web/src/style.css`
- `docs/BROWSER-SESSION.md`

功能：

- WebSocket 连接和四位大写 Session Code。
- SessionJoin → FactoryGet。
- heartbeat ping/pong。
- 3 秒自动重连；重连后重新 SessionJoin + FactoryGet snapshot。
- Factory shape/reference validation。
- jsondiffpatch 顺序应用 diff；先 clone 当前 Factory，避免 patch mutate 当前状态。
- Pipe add/edit/delete、Machine / Group position updates。
- 离线导入导出保留；live 模式禁用导入。
- 未确认的写请求断线后不自动重发，避免重复执行。
- FactoryGet 实际响应是 `ConfirmationResponse`，`respondingTo: "FactoryGet"`，包含 Factory。
- `CcUpdatedFactory` diff 数组按顺序逐项 patch。

## 6. M4 — 工厂管理操作

主要文件：

- `apps/web/src/factoryActions.ts`
- `tests/factory-actions.test.ts`
- `docs/FACTORY-ACTIONS.md`
- 更新 `apps/web/src/App.tsx`、`apps/web/src/style.css`、`apps/web/src/websocket/useSigilsConnection.ts`、`README.md`。

功能：

- Machine / Group nickname 编辑：MachineEdit、GroupEdit。
- Group 删除：GroupDel；上游负责相关 Pipe、Machine.groups 等级联清理。
- Machine 删除：使用其所有 Group 的 GroupDel 组成 BatchRequest，不直接使用 MachineDel，因为上游 MachineDel 可能只删 Machine record 而不清理 Group。
- PeriphAdd：把新发现的可用外设添加为 Machine，带初始 x/y。
- PeriphDel：移除缺失外设，由游戏端处理 Slots、空 Group、Pipes 和 Machine references。
- Pipe 连接检查：两端 Group 必须存在，fluid flag 必须一致，禁止 Item ↔ Fluid。
- 不做 optimistic Factory mutation；等待 CC ConfirmationResponse / diff。
- UI 管理面板包含 Selected Machine/Group、Available peripherals、Missing peripherals、Selected Pipe。

当前 helper 语义：

- `buildNicknameEdit` → MachineEditRequest | GroupEditRequest。
- `buildGroupDelete` → GroupDelRequest。
- `buildMachineDelete` → EditorRequest（GroupDel 或 BatchRequest）。
- `buildPeripheralAdd` → PeriphAddRequest。
- `buildPeripheralDelete` → PeriphDelRequest。
- `canConnectGroups` → Pipe 连接合法性判断。

## 7. Factory 数据模型与权威关系

```ts
interface Factory {
  pipes: Record<string, Pipe>;
  machines: Record<string, Machine>;
  groups: Record<string, Group>;
  missing: Record<string, boolean>;
  available: Record<string, boolean>;
}
```

- Pipe 连接 Group IDs。
- Machine 持有 Group IDs。
- Group slots 为 `{periphId, slot}`。
- `missing` / `available` 保存外设状态。
- CC:Tweaked 游戏端是 Factory 数据和持久化的唯一权威来源。
- 服务器只做 relay；浏览器发请求，不直接覆盖 `factory.json`。

## 8. 上游协议基线

典型流程：

1. CC 发送 SessionCreate。
2. 服务器返回 ConfirmationResponse，包含 `ccReconnectToken`。
3. 浏览器发送 SessionJoin。
4. 浏览器发送 FactoryGet。
5. CC 通过 ConfirmationResponse 返回 Factory，`respondingTo: "FactoryGet"`。
6. 浏览器发送 CRUD 或 BatchRequest。
7. CC 返回 ConfirmationResponse。
8. Factory 更新通过 CcUpdatedFactory 和 jsondiffpatch diff 同步。
9. CC 使用 SessionRejoin + token 恢复。

BatchRequest 的 controller 使用 Lua `pairs(message.requests)` 遍历，不能假设请求顺序。所有请求组合必须在实际 handler 语义下验证。

## 9. 过滤器兼容约束

v4.3 语义必须保留：

- `#`、`!#`：Create address Glob 白名单 / 黑名单。
- `addr:`：旧式地址过滤。
- `?` 单字符 wildcard；`*` 多字符 wildcard。
- character sets / ranges、brace alternation、quoted / escaped spaces。
- 空格 AND，`|` OR，`!` negation。
- package address 必须从真实 package API（例如 `itemDetail.package.getAddress()`）或支持的 address snapshot 获取。
- 不得从 displayName / NBT hash 推断 package address。
- 元数据不明时 address filter fail closed。
- `#` / `addr:` 需要完整 item detail 路径，不能从 `list()` 快速路径猜地址。

## 10. Create 运输约束

v4.3 Create 6.0.8 Fix 的 Packager 专用 API 包括 `getPackage`、`pushPackage`、`pullPackage`。Re-Packager 不应被假定拥有相同的 push/pull API。必须查看上游 `packageTransport.lua` 和实际 peripheral 实现，不能仅凭设备名称推断能力。

## 11. 已完成的验证与未完成验证

| 验证项目 | M0–M4 记录状态 |
|---|---|
| 根目录 `tsc --noEmit --pretty false` | 通过 |
| factoryActions 等关键模块 strict tsc | 通过 |
| TS / TSX `transpileModule` 语法检查 | 通过 |
| Node smoke tests（7 项断言） | 通过 |
| ZIP `unzip -t` | 通过 |
| 完整 npm install | 未完成：曾超时 |
| 完整 Vitest | 未运行：依赖未安装 |
| 完整 Vite build | 未运行：依赖未安装 |
| 真实 CC:Tweaked WebSocket 联机 | 未运行 |
| Minecraft / Forge / Create 实际世界验证 | 未运行 |

接手后必须重新执行完整验证。不能把静态类型检查或语法检查表述为完整构建通过。

## 12. M5 建议范围

### M5.1 Group 创建

先检查上游 `GroupAdd`、`GroupEdit`、`MachineEdit` 和 slots 规则，确定真实参数、初始 slots 是否允许为空、Machine 关系如何维护。协议依据未确认前不实现。

### M5.2 Slot 分配 / 重组

研究 Slot 的添加、移除、移动是否有正式协议操作；检查重复分配、外设引用丢失、Machine / Group 孤儿记录风险。上游没有安全接口时，先提交设计，不得编造请求类型。

### M5.3 Group 合并 / 拆分

确认 Pipe 连接、Machine.groups、Group.slots、Item / Fluid 类型、空 Group 和缺失外设的级联语义后再实施；破坏性操作必须二次确认。

### M5.4 协议模拟测试

至少覆盖 SessionCreate、SessionJoin、FactoryGet、MachineEdit、GroupEdit、GroupDel、BatchRequest、PeriphAdd、PeriphDel、CcUpdatedFactory、jsondiffpatch、断线重连、未确认请求和错误响应。

## 13. M6 / M7 方向

- M6：配置管理强化，重点是可靠保存、原子写入、JSON 损坏恢复、保存失败保护和配置校验。
- M7：外设缓存与信息处理层强化，重点是缓存过期、外设断开状态、重连一致性和异常恢复。

## 14. 开发与交付纪律

- 小步修改，不为方便而重写全项目。
- TypeScript 严格类型，避免滥用 `any`。
- 不用假数据掩盖协议错误，不静默吞异常。
- 保留离线模式和已有功能。
- 每阶段运行类型检查、单元测试、完整 Vitest、Vite build；无法运行要注明原因。
- 每阶段更新 README、CHANGELOG、技术文档和测试报告。
- 每阶段生成完整 ZIP，并检查压缩包结构及解压完整性。
- 保留上一稳定版本，不覆盖唯一稳定版本。
- 任何重要协议 / 数据模型修改，先给出依据和风险，等待用户批准。

## 15. 当前工程文件清单

独立编辑器基线位于 `01-独立编辑器基线/SIGILS-Independent-Web-Editor-M0-M4.zip`。上游参考源码位于 `02-上游v4.3参考源码/SIGILS-v4.3-Source-and-Tests.zip`。版本说明和 v4.3 README 位于 `03-版本记录/`。
