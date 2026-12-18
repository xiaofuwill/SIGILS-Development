# CC-v3

早期 CC Lua 迭代快照，来自桌面 `sigils系列`。包内没有交付说明、版本变更记录或测试结果；目录名与 ZIP 名称中的 v3 来自作者自己的迭代记录。

## 目录内容

- `sigils-v3/`：解压后的源码，25 个文件。含 `startup.lua`、`.sigils/sigils.lua` 与 `.sigils/sigils/` 下的 controller、factory、filter、machine、pipe、PipeGraph、websocket、pipeModes、machines 等模块，以及 `sigils-config.dist.json`。
- `sigils-v3.zip`：源码压缩包，36,174 B，30 个 ZIP 条目，条目时间 2026-08-03～2026-09-24。
- `sigilsV3部署包/`：`sigils-v3.pkg`（458,339 B）、`sigils-v3-packager.lua`、`startup.lua`。
- `sigilsV3压缩.zip`：原始压缩包，63,037 B，4 个 ZIP 条目。

原始 ZIP 与解压前的文件名在 `early/originals/` 中另有逐字节副本；版本识别以内容为准。

## 使用边界

- 本目录没有自动化测试、构建或真机验收记录，不能推断功能通过或可用于实际世界。
- 这是 v4.3 及之后版本之前的早期代码，不应与高版本部署包、网页或工厂存档混用。
- 来源与许可见仓库根 [NOTICE.md](../../NOTICE.md)、[LICENSE](../../LICENSE)；早期版本关系见 [early/README.md](../README.md)。
