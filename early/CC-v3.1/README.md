# CC-v3.1

早期 CC Lua 优化版快照，来自桌面 `sigils系列`。目录与 ZIP 名为 `sigils-optimized-v3.1`；包内没有交付说明或验证记录。

## 目录内容

- `sigils-optimized-v3.1/`：桌面原目录副本，25 个文件，目录结构与 [CC-v3](../CC-v3/README.md) 相同（`startup.lua`、`.sigils/sigils.lua`、`.sigils/sigils/*`、`sigils-config.dist.json`）。
- `sigils-optimized-v3.1.zip`：源码压缩包，37,693 B，30 个 ZIP 条目（含目录条目），条目时间 2026-08-03～2026-09-14。

归档核对发现：ZIP 内有 26 个文件，比桌面目录副本多一个 `.sigils/installer.lua`；其余 25 个文件逐字节一致。归档保留原 ZIP 与桌面原目录，未补入或改动任何一方。

## 与 CC-v3 的差异

归档时按文件逐字节比较，两者 25 个文件中仅 3 个不同：

- `.sigils/sigils/ItemDetailAndLimitCache.lua`
- `.sigils/sigils/pipe.lua`
- `.sigils/sigils/pipeModes/spread.lua`

原包没有说明这些差异的具体内容、优化方向或验证结论；本归档不据此推断 v3.1 一定更新或更优。两版 ZIP 均完整保留，可自行对照。

## 使用边界

- 无自动化测试、真机验收或兼容性记录；不要用于当前部署。
- 来源与许可见仓库根 [NOTICE.md](../../NOTICE.md)、[LICENSE](../../LICENSE)；早期版本关系见 [early/README.md](../README.md)。
