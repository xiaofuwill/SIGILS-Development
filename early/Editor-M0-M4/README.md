# Editor-M0-M4

独立 Web 编辑器与中继的 **M0–M4** 工程快照，来自桌面 `sigils独立编辑器开发系列`。具体日期未单独记录；它对应的交接资料见 [Handoff](../Handoff/README.md)，后续 M5 交付（2026-11-12）回顾了接手时的实际状态。

## 目录内容

- `SIGILS-Web/`：解压后的完整工程（React 18 + TypeScript + Vite + React Flow 11；npm workspaces；含 `packages/factory-model`、`packages/filter-syntax`、`packages/protocol`、`apps/web`、`apps/server`、`tests`、`docs`）。见 [SIGILS-Web/README.md](SIGILS-Web/README.md)。
- `SIGILS-Independent-Web-Editor-M0-M4.zip`：原始工程压缩包，45,185 B。

## 内容（据工程 README 与交接记录）

- **M0**：共享 Factory 类型、协议消息契约、结构与引用校验器、过滤语法参考与契约测试。
- **M1**：React Flow 离线画布，Machine → Group 层级、Group 到 Group 的 Pipe、Create 过滤辅助、带校验的本地 JSON 导入导出。
- **M2**：独立 Node.js WebSocket relay：CC 生成的四位会话码、reconnect token、单编辑器配对、FIFO 重连 outbox、空闲超时、载荷限制、可选 Origin 白名单、`/healthz`；只转发消息，不编辑或持久化 Factory。
- **M3**：浏览器实时连接、四位码配对、`SessionJoin` → `FactoryGet`、心跳、自动重连、工厂校验、顺序应用 `jsondiffpatch` 增量，以及在线管道增改删与机器/分组位置保存；连接时禁用本地导入。
- **M4**：Machine/Group 改名与通过 CC 级联安全删除、把可用外设添加为 Machine、移除缺失外设、Item/Fluid 管道兼容性检查。

当时仍待办：手工 Group 创建/槽位重分配 UI、浏览器备份历史、在线安全导入协调、与真实 CC:Tweaked 的端到端测试。目标环境为 Minecraft 1.20.1 Forge、CC:Tweaked、Create 6.0.8 Fix、SIGILS v4.3；Node.js 20+。

## 验证状态与使用边界

- **这个包不是“已构建、已测试”的基线**：交接记录说明当时只完成根目录 TypeScript 检查、关键模块严格类型检查、TS/TSX 语法检查、Node 冒烟测试与 ZIP 完整性检查；`npm install` 超时，完整 Vitest、Vite 构建与真实 CC 联机都没有完成。
- 后续 [Editor-M5.1-M5.4](../Editor-M5.1-M5.4/README.md) 接手时实测确认：当时 `tsc` 只覆盖 `packages/**`、Vitest 5 项失败/18、`build:server` 与 `build:web` 失败；这些在 M5 交付中的 M4.1 修复。因此本目录的 M0–M4 包应作为历史基线，而不是可直接运行的版本。
- 交接资料中旧协议描述（如 BatchRequest 顺序）与后续以真实 Lua 源码为准的结论不同，详见 [Handoff](../Handoff/README.md)。
- 来源与许可见仓库根 [NOTICE.md](../../NOTICE.md)、[LICENSE](../../LICENSE)；早期版本关系见 [early/README.md](../README.md)。
