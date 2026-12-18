# Editor-M6.2.2.2

2026-11-12 的校验加固补丁 **BatchRequest 深层字段校验**，基线为 M6.2.2，不新增功能。来源为桌面 `sigils独立编辑器开发系列`；原交付目录名为 `M6.2.3最终交付产物`，归档时统一放在 `Editor-M6.2.2.2/`，其原始名称在 `early/originals/` 中保留。

## 目录内容

- `SIGILS-独立编辑器-M6.2.2.2/`：含 [00-M6.2.2.2-交付说明.md](SIGILS-独立编辑器-M6.2.2.2/00-M6.2.2.2-交付说明.md)、`01-源码/SIGILS-Web`、`02-构建产物`、`03-CC源码-v4.3`、`04-CC部署包`、`05-文档`、`06-测试证据`。
- `SIGILS-独立编辑器-M6.2.2.2.zip`：原始完整交付包，511,630 B。

## 本轮内容

- **Edit 白名单**：`PipeEdit` 仅 `mode/nickname/filter`；`MachineEdit` 仅 `nickname/x/y`；`GroupEdit` 仅 `nickname/x/y/fluid/slots`。通过 `edits` 注入 `id/from/to/groups/machineId` 时整批拒绝。
- **Add 对象校验**：`PipeAdd.pipe`、`MachineAdd.machine`、`GroupAdd.group` 使用字段白名单；检查必填字段、连续字符串数组、槽位结构与 slot number。
- **PeriphAdd.options 白名单**：仅 `nickname/x/y`，禁止覆盖 `id/groups/periphId` 等身份/关系字段。
- **边界检查**：坐标与 slot number 拒绝 NaN/±Infinity；`mode` 仅 `natural/spread`；必需字符串拒绝空串；数组拒绝稀疏和字符串 key。
- **拒绝前置**：校验在 staged 之前完成；失败时 Factory 不变、`saveFactory` 未调用、不发送成功确认。
- **模拟层与部署包同步**：`fake-cc.ts` 的 `batchChildError` 与 Lua 契约一致并新增 `saveCount`；30 文件 CC 部署包含逐文件 SHA 一致。

## 验证

- CC Lua 校验测试 **160 条断言**、控制器时序测试 **13 项**通过；
- `typecheck` 通过，Vitest **173 项 / 13 个文件**通过，双端构建通过；
- 30 文件 CC 包逐文件一致；包 SHA-256 `75191a4f7eeebb031e7f27b68f553717f15f1fdf7f5c096d85243332e6b1e00a`；
- **本轮浏览器冒烟未执行；真实 CC:Tweaked / Minecraft / Create 未执行。**

来源与许可见仓库根 [NOTICE.md](../../NOTICE.md)、[LICENSE](../../LICENSE)；早期版本关系见 [early/README.md](../README.md)。
