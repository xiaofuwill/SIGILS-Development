# SIGILS M7-UTF8 最终交付包

生成：2026-11-14（Asia/Shanghai）

## 先读这个

`00-总交付书.md` —— 根因、修复、验证、部署、回滚、未覆盖风险，一页起底。

## 目录

| 路径 | 内容 |
|---|---|
| `00-总交付书.md` | 全部结论与证据索引 |
| `M7-UTF8.0/` | 审计报告、数据链路图、最小修复提案、实施记录、实机验收报告、救援指南、Forge 更正、evidence/、probes/、tools/ |
| `M7-UTF8.4/` | 重建的部署包 `sigils-v4.3-utf8.pkg`（435,773 B）、补丁版打包器、重建记录、哈希清单 |
| `源码-修改后/CC-v4.3/` | CC Lua 源码（6 文件 +175/−6）+ 8 个 Lua 测试文件 |
| `源码-修改后/SIGILS-Web/` | Web 源码（3 文件 +129/−1），已剔除 node_modules/dist |
| `补丁/cc-utf8.patch` | 相对冻结基线的完整 diff |
| `清单-SHA256.txt` | 本包内每个文件的 SHA-256 |

## 一分钟验收

```powershell
cd 源码-修改后\CC-v4.3
python _run_lua_tests.py          # 8 文件全绿

cd ..\SIGILS-Web
npm.cmd install --registry=https://registry.npmmirror.com
npm.cmd test                      # 15 文件 / 235 用例
npm.cmd run typecheck             # exit 0
```

## 关键结论

1. 根因是 CC 侧 `textutils.serializeJSON` 缺省按 Latin-1 逐字节转义，中文每存一轮字节数翻倍；
2. 修复是 6 处序列化入口统一走 `Utils.serializeJson()`（自动带 `unicode_strings = true`）；
3. 落盘仍是**纯 ASCII** 的 `\uXXXX`，旧版 CC 可读，ASCII 数据零变化；
4. 实机（computer #192, CC:T 1.120.2）已跑完 U01–U15 生命周期；
5. Emoji（>U+FFFF）、非法 UTF-8、超 24 码点 / 72 字节：前后端双处**拒绝**；
6. `.pkg` 已重建并逐文件比对一致；顺带发现基线包 CRLF 与打包器 `package.config` 两处真缺陷。

## 边界

未改动：Relay、协议结构、Factory Schema、Session 语义、Create 地址逻辑、M6 恢复保护链。
冻结基线 `SIGILS-M6.2.2.4.4-源码候选`（167 文件 / 2,688,947 B）全程未被修改。
