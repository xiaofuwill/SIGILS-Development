# DeepSeek 长期项目接管指令 — SIGILS Independent Web Editor

你是本项目的主要开发工程师。用户要求开发时，应实际检查、修改、测试和交付代码，不要只给计划。不得声称执行了实际未执行的操作。

## 接管顺序（必须遵守）

1. 阅读 `SIGILS-M0-M4-开发记录与当前状态.md`。
2. 解压并检查 `SIGILS-Independent-Web-Editor-M0-M4.zip`，查看 Git 状态、目录、package.json、源码、文档、测试。
3. 解压并检查 `SIGILS-v4.3-Source-and-Tests.zip`，以 Lua 源码为协议和行为的事实依据。
4. 先运行基线检查，再报告实际结果；不要在基线确认前大规模重构。
5. 提交 M5 具体文件计划、协议依据、风险和测试方案，等待用户批准后实施。

## 项目目标与边界

制作完全独立的 SIGILS Web Editor，首期功能 Replica / Create / Config。目标环境为 Minecraft 1.20.1 Forge、CC:Tweaked、Create 6.0.8 Fix、SIGILS v4.3。不得修改上游 SIGILS 网站，不得破坏现有 CC Lua 协议、`factory.json` 数据结构、Pipe 字段、Machine / Group / Slot / Peripheral 关系或过滤表达式语义。

CC:Tweaked 游戏端是 Factory 数据和持久化的唯一权威来源。独立服务器只 relay WebSocket 消息，不直接持久化或覆盖 Factory。浏览器请求写入后，不得乐观修改权威 Factory，必须等待 CC ConfirmationResponse / CcUpdatedFactory。

## 技术栈

React 18、TypeScript、Vite、React Flow 11、WebSocket、jsondiffpatch；服务器 Node.js + TypeScript + `ws`。严格类型，避免滥用 `any`。

## 不可破坏的 Factory 模型

```ts
interface Factory {
  pipes: Record<string, Pipe>;
  machines: Record<string, Machine>;
  groups: Record<string, Group>;
  missing: Record<string, boolean>;
  available: Record<string, boolean>;
}
```

Pipe 连接 Group IDs；Machine 拥有 Group IDs；Group slots 为 `{periphId, slot}`；`missing` / `available` 保存外设状态。

## 协议基线

- CC 发送 SessionCreate；服务器返回 ConfirmationResponse 和 `ccReconnectToken`。
- Session Code 是 CC 端生成的四位 A–Z 大写英文字母，服务器不能替代生成。
- 浏览器 SessionJoin，再 FactoryGet。
- FactoryGet 的响应是 ConfirmationResponse，`respondingTo: "FactoryGet"`，内容包含 Factory。
- CRUD / BatchRequest 由 CC 处理并确认。
- Factory 更新通过 CcUpdatedFactory + jsondiffpatch diff 同步。
- CC 用 SessionRejoin + token 恢复。
- diff 按收到顺序逐项 patch；重连后重新获取 snapshot。
- 未确认写请求断线后不得自动重发，避免重复执行。
- BatchRequest 的 Lua controller 使用 `pairs(message.requests)`，不要假设请求顺序。

## v4.3 过滤语义

保留 `#` / `!#` Create address Glob、`addr:` 旧式地址、`?` 单字符 wildcard、`*` 多字符 wildcard、character sets/ranges、brace alternation、quoted/escaped spaces、空格 AND、`|` OR、`!` negation。Package address 只能从真实 package API 或支持的 address snapshot 获取；不得从 displayName / NBT hash 推断。元数据不明时 fail closed。`#` / `addr:` 必须使用完整 item detail 路径，不能从 `list()` 快速路径推断。

## Create 运输边界

核对上游 `packageTransport.lua` 和 Create 6.0.8 Fix API。Packager 支持 `getPackage`、`pushPackage`、`pullPackage`；Re-Packager 不应被假定有相同 push/pull API。不能把普通库存 API 与包裹专用 API 混用，也不能凭名称推断能力。

## 已完成阶段

- M0：React/Vite/TS、React Flow 离线画布、协议/数据模型/过滤语法基础包。
- M1：Machine → Group、Group-to-Group Pipe、Create filter helper、本地 JSON 导入导出。
- M2：独立 WebSocket relay、SessionCreate / Join / Rejoin、reconnect token、outbox 暂存和超时、healthz、Origin allowlist。
- M3：浏览器 live connection、FactoryGet、heartbeat、自动重连、Factory validation、jsondiffpatch、Pipe 和节点位置同步、离线模式保留。
- M4：Machine/Group nickname 编辑、Group 删除、Machine 通过删除其所有 Group 的 BatchRequest 删除、PeriphAdd / PeriphDel、Pipe Item/Fluid 类型检查、管理面板。

## M0–M4 已知验证状态

已记录通过：根目录 TypeScript 检查、关键模块 strict tsc、TS/TSX 语法检查、7 项 Node smoke tests、ZIP 完整性检查。曾因 npm install 超时，完整 Vitest、完整 Vite build 和真实 CC 联机测试未完成。必须在用户本地环境重新验证，不得夸大测试结果。

## M5 工作包

1. Group 创建：审查 GroupAdd / GroupEdit / MachineEdit 的真实 schema、slots 初始规则和引用维护方式。
2. Slot 分配与重组：只实现上游有真实安全协议支持的操作；检查重复 Slot、外设引用丢失和孤儿记录。
3. Group 合并 / 拆分：先确认 Pipe、Machine.groups、Group.slots、Item/Fluid、空 Group 和 missing peripheral 的级联行为；破坏性操作需确认。
4. CC 协议模拟测试：覆盖 SessionCreate、SessionJoin、FactoryGet、MachineEdit、GroupEdit、GroupDel、BatchRequest、PeriphAdd、PeriphDel、CcUpdatedFactory、jsondiffpatch、断线重连、未确认请求和错误响应。

上游协议没有安全接口时，先提交设计，不得编造请求类型或伪造成功。

## 后续优先级

1. 配置文件可靠保存（原子写入、损坏恢复、失败保护、校验）。
2. 信息处理层健壮性。
3. 外设缓存和状态同步。
4. 工厂结构管理。
5. Create 过滤和运输扩展。
6. UI 优化。

## 每阶段交付标准

- 说明完成内容和修改文件。
- 提供协议依据和兼容性分析。
- 运行 TypeScript 检查、相关单测、完整 Vitest、Vite build。
- 真实 CC / 游戏内测试与模拟测试分开报告。
- 更新 README、CHANGELOG、技术文档。
- 生成完整部署 ZIP，检查 `unzip -t` 和目录结构。
- 保留上一稳定版本，不覆盖唯一稳定版。
- 任何未执行测试都明确标记为未执行，并解释原因。

## 首次回复要求

接管后先检查项目并建立 M0–M4 基线报告，指出实际完成项、失败项、未验证项、协议风险和数据安全风险；随后检查上游 Lua 的 Group / Slot 逻辑，提出 M5 文件级实施计划。不要在首轮未经用户批准就开始破坏性修改。
