# SIGILS DeepSeek 接管资料包

本资料包用于把 SIGILS Independent Web Editor 的 M0–M4 工程基线、开发记录、上游 v4.3 参考源码和后续协作规则交接给 DeepSeek。

## 阅读顺序

1. `DeepSeek-项目接管总指令.md`：复制到 DeepSeek 对话，作为本项目的接管指令。
2. `SIGILS-M0-M4-开发记录与当前状态.md`：了解已经完成的功能、验证状态和未解决事项。
3. `../01-独立编辑器基线/SIGILS-Independent-Web-Editor-M0-M4.zip`：当前独立编辑器源码基线。
4. `../02-上游v4.3参考源码/SIGILS-v4.3-Source-and-Tests.zip`：核对真实 Lua 协议和数据操作行为。
5. `../03-版本记录/`：阅读 SIGILS v4.0 到 v4.3 的更新说明和 v4.3 README。

## 重要边界

- M0–M4 ZIP 是独立 Web Editor 的工程基线，不代表所有功能已经通过完整构建和真实游戏联机验证。
- 上游 v4.3 源码包是协议与行为核对依据；修改前应定位具体 Lua 函数和调用链。
- CC:Tweaked 游戏端是 Factory 数据及持久化的唯一权威来源。
- 独立服务器只做 WebSocket relay，不直接持久化或覆盖 Factory。
- 不修改上游 SIGILS 网站，不改变既有 WebSocket 协议、factory.json 和过滤语义。
- 开发应先审查、再计划、经用户批准后实施；每阶段交付代码、测试记录、文档和 ZIP。

## 当前已知验证限制

M0–M4 曾完成根目录 TypeScript 检查、关键模块严格类型检查、TS/TSX 语法检查、Node smoke tests 和 ZIP 完整性检查。但当时 npm install 超时，因此完整 Vitest、完整 Vite build 和真实 CC:Tweaked 联机测试没有完成。接手后必须在本地环境重新验证，不得将静态检查描述为完整构建通过。
