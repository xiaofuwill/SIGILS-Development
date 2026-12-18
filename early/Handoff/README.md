# Handoff（SIGILS DeepSeek 接管资料）

M0–M4 阶段的交接资料包，来源为桌面 `sigils独立编辑器开发系列/SIGILS-DeepSeek-开发记录与协助文档.zip` 及其解压内容。包内没有单独日期；它记录的是独立 Web 编辑器刚完成 M0–M4 时的工程状态与交接规则。

## 目录内容

- `SIGILS-DeepSeek-Handoff/`：解压后的 8 个文件（文件名已从原 ZIP 的 cp437 乱码恢复为正确中文）：
  - [00-交接说明/README-先读我.md](SIGILS-DeepSeek-Handoff/00-交接说明/README-先读我.md)
  - [00-交接说明/SIGILS-M0-M4-开发记录与当前状态.md](SIGILS-DeepSeek-Handoff/00-交接说明/SIGILS-M0-M4-开发记录与当前状态.md)
  - [00-交接说明/DeepSeek-项目接管总指令.md](SIGILS-DeepSeek-Handoff/00-交接说明/DeepSeek-项目接管总指令.md)
  - [00-交接说明/目录与文件校验.txt](SIGILS-DeepSeek-Handoff/00-交接说明/目录与文件校验.txt)
  - `01-独立编辑器基线/SIGILS-Independent-Web-Editor-M0-M4.zip`
  - `02-上游v4.3参考源码/SIGILS-v4.3-Source-and-Tests.zip`
  - [03-版本记录/README-v4.3.txt](SIGILS-DeepSeek-Handoff/03-版本记录/README-v4.3.txt)
  - [03-版本记录/SIGILS-v4.0-to-v4.3-更新说明.md](SIGILS-DeepSeek-Handoff/03-版本记录/SIGILS-v4.0-to-v4.3-更新说明.md)
- 同目录另保留原始压缩包 `SIGILS-DeepSeek-开发记录与协助文档.zip` 与交接指令文档 `建议把这份指令作为 DeepSeek 接管 SIGILS 后续开发的项目交接文档和长期系.docx`。

## 内容说明

- `README-先读我.md` 说明阅读顺序与边界：M0–M4 ZIP 是工程基线，不代表完整构建与真实联机验证；以 CC:Tweaked 为 Factory 数据与持久化唯一权威；独立服务器只做 WebSocket relay；不修改上游协议与数据语义。
- 接管指令（Markdown 与 docx）是当时给后续开发者的总指令，包含 M5 任务设想、数据模型、协议、测试与沟通规范。
- v4.0→v4.3 更新说明记录 v4.1 Local Stability、v4.2 Create 包裹地址过滤、v4.3 Create 6.0.8 专用包裹运输；当时只做本地静态检查与模拟测试，**未完成 Minecraft 游戏内实测**。对应的 v4.3 源码快照见 [CC-v4.3-Unicode](../CC-v4.3-Unicode/README.md)。

## 历史记录提示

- 交接资料中的部分协议细节是 M0–M4 时点的记录，后续已有修正。例如后续交付核对真实 CC Lua 后确认：`BatchRequest` 使用 `ipairs` 顺序执行（当时资料有“使用 pairs、顺序不定”的旧说法），单条未知类型不响应、批量未知类型被忽略，以及后续 M6.2.1/M6.2.2 引入的严格响应匹配、save-before-ack 等语义。研究历史时以对应源码与交付说明为准，不要把旧记录当作当前协议。
- 交接资料描述 M0–M4 曾完成根目录 TypeScript 检查、关键模块严格类型检查、TS/TSX 语法检查、Node 冒烟与 ZIP 完整性检查，但 `npm install` 超时，完整 Vitest、Vite 构建与真实 CC 联机未完成；后续 [Editor-M5.1-M5.4](../Editor-M5.1-M5.4/README.md) 接手时确认了这些问题并完成 M4.1 基线修复。
- 解压时按 cp437→UTF-8 恢复原 ZIP 文件名，ZIP 成员字节未改；原始 ZIP 也完整保留在 `originals/`。
- 来源与许可见仓库根 [NOTICE.md](../../NOTICE.md)、[LICENSE](../../LICENSE)；早期版本关系见 [early/README.md](../README.md)。
