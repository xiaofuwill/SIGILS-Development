# Editor-M7-UTF8

2026-11-14 的 UTF-8 数据救援与序列化修复交付，是 M6.2.2.4.3 冻结基线之后的首个专项修复。来源为桌面 `sigils独立编辑器开发系列`；原始目录中的“M7-UTF8 sigils部署包”为空，真正内容在交付包内。

## 目录内容

- `SIGILS-M7-UTF8/`：解压后的完整交付包（166 文件）。入口为 [README-最终交付包.md](SIGILS-M7-UTF8/README-最终交付包.md)，总览见 [00-总交付书.md](SIGILS-M7-UTF8/00-总交付书.md)。
  - `M7-UTF8.0/`：审计报告、数据链路图、最小修复提案、实施记录、实机验收报告（`M7-UTF8.3-实机验收报告.md`）、Forge 基线记录更正、损坏数据救援指南、evidence、probes、tools。
  - `M7-UTF8.4/`：`sigils-v4.3-utf8.pkg`（435,773 B）、补丁版打包器、部署包重建记录与哈希清单。
  - `源码-修改后/`：`CC-v4.3`（6 文件改动 +175/−6，另含 8 个 Lua 测试）与 `SIGILS-Web`（3 文件 +129/−1，已剔除 `node_modules/dist`）。
  - `补丁/cc-utf8.patch`；根 `清单-SHA256.txt`。
- `SIGILS-M7-UTF8-最终交付包.zip`：原始总交付压缩包，2,172,878 B。

## 本轮内容

- **根因**：CC 侧 `textutils.serializeJSON` 缺省按 Latin-1 逐字节转义，导致中文每保存一轮字节数翻倍。
- **修复**：6 处序列化入口统一走 `Utils.serializeJson()`（`unicode_strings=true`）；落盘保持纯 ASCII 的 `\uXXXX`，旧版 CC 仍可读取，纯 ASCII 数据零变化。
- 长度与编码边界由前后端双重拒绝：Emoji（> U+FFFF）、非法 UTF-8、超过 24 码点或 72 字节。
- `.pkg` 重建后逐文件一致；过程中发现并处理基线包 CRLF 与打包器 `package.config` 两处缺陷。
- **未改**：Relay、协议、Factory Schema、Session、Create 地址、M6 恢复链。

## 验证

- CC：`python _run_lua_tests.py`，8 个 Lua 测试文件全绿；
- Web：`npm test` **15 个文件 / 235 个用例**通过，`typecheck` 通过；
- **真实游戏内验证**：在实机 computer #192、CC:Tweaked 1.120.2 上完成 U01–U15 的 UTF-8 生命周期测试，详见 [M7-UTF8.3-实机验收报告.md](SIGILS-M7-UTF8/M7-UTF8.0/M7-UTF8.3-实机验收报告.md)；该实机只覆盖 UTF-8 生命周期，不等于完整物流验收。
- 冻结基线“SIGILS-M6.2.2.4.4-源码候选”（167 文件，2,688,947 B）全程未修改。

来源与许可见仓库根 [NOTICE.md](../../NOTICE.md)、[LICENSE](../../LICENSE)；早期版本关系见 [early/README.md](../README.md)。
