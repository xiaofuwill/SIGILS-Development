# CC-v4.3-Unicode

CC v4.3 的早期源码快照，来自桌面 `sigils系列`。ZIP 条目时间为 2026-11-11；目录名中的 “Unicode” 指该批源码资料的保存名称，**不代表已经包含 2026-11-14 的 M7-UTF8 中文序列化修复**（见 [Editor-M7-UTF8](../Editor-M7-UTF8/README.md)）。

## 目录内容

- `SIGILS-v4.3-Unicode-Source/`：解压后的源码，36 个文件。
  - `startup.lua`、`.sigils/sigils.lua`；
  - `.sigils/sigils/` 下的 controller、factory、filter、glob、machine、pipe、PipeGraph、PeripheralCache、concurrencyPool、websocket、pipeModes、machines、logging、utils、sigils-config.dist.json 等模块；
  - `.sigils/backup-factory.lua`；
  - `tests/` 下 4 个 Lua 测试文件（controller、factory_transaction、package_filter、peripheral_cache）与 `tests/runtime_config/factory.json` 及其 `.bak`；
  - `SIGILS-v4.2-Create-Package-Filtering-README.txt`：原始根目录说明仍是 v4.2 的地址过滤说明（历史文件）。
- `SIGILS-v4.3-Unicode-Source.zip`：源码压缩包，61,731 B，42 个 ZIP 条目。

本目录没有部署 `.pkg` 或启动用配置；部署测试版另见 [CC-v4.3-test-deployments](../CC-v4.3-test-deployments/README.md)。

## 版本内容（据交接资料记录）

[Handoff 更新说明](../Handoff/SIGILS-DeepSeek-Handoff/03-版本记录/SIGILS-v4.0-to-v4.3-更新说明.md) 与 [README-v4.3.txt](../Handoff/SIGILS-DeepSeek-Handoff/03-版本记录/README-v4.3.txt) 记录了该阶段的能力：

- v4.2：Create 包裹地址过滤（`#`、`!#`、空地址 `#`、`addr:` 旧式匹配，以及 Glob 通配）；
- v4.3：Create 6.0.8 专用包裹运输（Packager 的 `pushPackage`/`pullPackage`，Packager 与 Re-Packager 的能力差异，包裹地址缓存 512 项），不把不支持的设备方向退化为普通物品搬运；
- 原更新说明记载当时完成了 Lua 5.4 语法检查与模拟测试，**尚未完成 Minecraft 游戏内实测**；本目录没有附带本次归档重新运行的测试日志。

## 使用边界

- 本快照尚未包含 M7-UTF8 的 `unicode_strings` 统一序列化修复；涉及中文名称的持久化行为以 [Editor-M7-UTF8](../Editor-M7-UTF8/README.md) 为准。
- 与后续 M6 编辑器/M7.x 包不保证协议或存档兼容，不要混用。
- 来源与许可见仓库根 [NOTICE.md](../../NOTICE.md)、[LICENSE](../../LICENSE)；早期版本关系见 [early/README.md](../README.md)。
