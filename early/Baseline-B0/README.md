# Baseline-B0

SIGILS 基础基准包 B0（开发基线冻结包），建立于 2026-11-13，冻结基准版本为 **M6.2.2.4.3**。它不是新功能版本，而是后续开发共同起点的快照；来源为桌面 `sigils独立编辑器开发系列`。

## 目录内容

- `SIGILS 基础基准包 B0.zip`：原始外层交付包（15 个文件之一，按原样保留）。
- `SIGILS-基础基准包-B0/`：解压后的基准包，包含：
  - [README.md](SIGILS-基础基准包-B0/README.md) 与 `00-基准包说明.md`～`09-后续开发启动模板.md`；
  - `SHA256-MANIFEST.md`；
  - `baseline-artifacts/`：`SIGILS-M6.2.2.4.3-异常保护修复交付包.zip` 与 [M6.2.2.4.3-测试结果报告.md](SIGILS-基础基准包-B0/baseline-artifacts/M6.2.2.4.3-测试结果报告.md)。

## 冻结范围

基准文档 [00-基准包说明.md](SIGILS-基础基准包-B0/00-基准包说明.md) 说明冻结：M6 已交付的 Web/CC 源码与 `.pkg`；Factory 数据结构与对象关系；WebSocket 消息、Session 与请求响应语义；CC 为 Factory 唯一权威与持久化责任方的原则；Replica/Create/Config 既有范围；以及 M6.2.2.4.3 的 PeriphAdd/PeriphDel 完整性保护与异常拒绝语义。

**未被证明**（原包明确列出）：目标 CC:T Cobalt 运行时无差异、Minecraft 1.20.1 Forge + Create 6.0.8 Fix 全链路、浏览器真实连接/编辑/重连冒烟、断电或磁盘写入失败故障注入。B0 存档时状态为“自动化与交付一致性通过；游戏实机和浏览器冒烟待验证”。

## 验证记录

B0 内的 [M6.2.2.4.3 测试结果报告](SIGILS-基础基准包-B0/baseline-artifacts/M6.2.2.4.3-测试结果报告.md)（测试日期 2026-11-13）记录了对 M6.2.2.4.3 修复包的独立验证：

- Lua 4 个测试文件：batchValidation 251 断言、controllerBatch 54 项、filterCompatibility 6 项、packageTransport 9 项，全部通过；
- Web：`typecheck`、13 个文件 223 项 Vitest、`build:web`、`build:server` 通过；与交付包内 Web 源码逐文件一致；
- ZIP 完整性与 30 文件 `.pkg` 逐文件一致性通过；
- **浏览器冒烟、CC:T Cobalt、Minecraft/Forge/Create 实机、断电/文件系统故障注入未执行**。

这解释了 [Editor-M6.2.2.4.3](../Editor-M6.2.2.4.3/README.md) 交付时未运行 Lua 测试、随后基准包测试报告确认其通过的关系。

## 使用边界

- B0 是 M6 阶段冻结包，不是最终实机验收；不能把自动化结果当作真机通过。
- 后续阶段的协议与数据格式变化（M7.3-Lab 起）以对应版本文档为准。来源与许可见仓库根 [NOTICE.md](../../NOTICE.md)、[LICENSE](../../LICENSE)；早期版本关系见 [early/README.md](../README.md)。
