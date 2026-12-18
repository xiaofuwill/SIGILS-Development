# Editor-M6.2.2.4.3

2026-11-13 的修复包 **异常保护修复**，基线为 M6.2.2.4.2，范围限于 `collectPeriphDelScope()` 与 Controller 的异常保护，不改协议、持久化或部署配置。来源为桌面 `sigils独立编辑器开发系列`。

## 目录内容与命名说明

- `SIGILS-M6.2.2.4.3-异常保护修复交付包/`：9 个文件，含 [README.md](SIGILS-M6.2.2.4.3-异常保护修复交付包/README.md)、[M6.2.2.4.3-修复说明.md](SIGILS-M6.2.2.4.3-异常保护修复交付包/M6.2.2.4.3-修复说明.md)、[M6.2.2.4.3-部署包一致性.md](SIGILS-M6.2.2.4.3-异常保护修复交付包/M6.2.2.4.3-部署包一致性.md)、完整工程 ZIP、补丁 ZIP、`sigils-v4.3-deploy/` 3 文件与 SHA-256 清单。
- `source/`：从该完整工程 ZIP 解压的工程（165 文件）。**其唯一顶层目录仍叫 `SIGILS-独立编辑器-M6.2.2.4.2/`，文档也是 .4.2，但源码已含 .4.3 修复**：以文件内容与校验和为准，不能按目录后缀判断版本。这一点在 [Baseline-B0 的独立测试报告](../Baseline-B0/SIGILS-基础基准包-B0/baseline-artifacts/M6.2.2.4.3-测试结果报告.md) 中也被明确记录。
- `source-patch/`：从补丁 ZIP 解压的 9 个文件，见 [source-patch/README.md](source-patch/README.md)；包含 diff 与待替换文件。
- 两个原始 ZIP 位于交付包目录内（`SIGILS-独立编辑器-M6.2.2.4.3.zip`、`SIGILS-M6.2.2.4.3-补丁.zip`）。本版本目录没有另外复制一份 ZIP。

## 本轮内容

- `collectPeriphDelScope()` 显式校验：`factory.groups` / `machines` / `pipes` 为表；Group 为表且 `slots` 为连续数组；Slot 为表且含非空 `periphId`；Machine 为表且 `groups` 为连续数组、成员为非空 Group ID；Pipe 为表且 `from/to` 为非空 Group ID。
- 数据异常时给出明确错误，不再跳过。
- `controller.lua#collectScope()` 对 scope collector 使用 `pcall`；单条与 Batch 收集失败都拒绝处理，不保存、不提交、不发送成功确认。
- 新增 BatchValidation 4 条断言与 Controller 2 条拒绝路径用例。

## 验证状态

- **交付当时的环境没有 Lua/LuaJIT/Cobalt/lupa，所以交付包没有声称执行 Lua 测试**；包内要求目标环境运行 `lua tests/batchValidation.test.lua` 与 `lua tests/controllerBatch.test.lua`。
- 归档中的 [Baseline-B0 独立测试报告](../Baseline-B0/SIGILS-基础基准包-B0/baseline-artifacts/M6.2.2.4.3-测试结果报告.md)（2026-11-13）记录了后续验证：Lua 4 个测试文件通过（batchValidation 251 assertions、controllerBatch 54 passed、filterCompatibility 6、packageTransport 9），Web `typecheck`、13 文件 **223 项** Vitest、双端构建通过，30 文件 pkg 与交付包 Web 78 文件逐文件一致。
- **仍未执行**：CC:T Cobalt、Minecraft/Forge/Create 实机、浏览器冒烟、断电/文件系统故障注入。

来源与许可见仓库根 [NOTICE.md](../../NOTICE.md)、[LICENSE](../../LICENSE)；早期版本关系见 [early/README.md](../README.md)。
