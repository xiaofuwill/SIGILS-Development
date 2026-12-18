# Editor-M6.2.2.4.1

2026-11-13 的数据完整性补丁 **Factory 数据完整性补强**，基线为 M6.2.2.4，不新增协议或功能。来源为桌面 `sigils独立编辑器开发系列`。

## 目录内容

- `SIGILS-独立编辑器-M6.2.2.4.1/`：含 [00-M6.2.2.4.1-交付说明.md](SIGILS-独立编辑器-M6.2.2.4.1/00-M6.2.2.4.1-交付说明.md)、`01-源码/SIGILS-Web`、`02-构建产物`、`03-CC源码-v4.3`、`04-CC部署包`、`05-文档`、`06-测试证据`；专项矩阵见 [M6.2.2.4.1-验收报告.md](SIGILS-独立编辑器-M6.2.2.4.1/05-文档/M6.2.2.4.1-验收报告.md) 与 [M6.2.2.4.1-专项矩阵结果.md](SIGILS-独立编辑器-M6.2.2.4.1/05-文档/M6.2.2.4.1-专项矩阵结果.md)。
- `SIGILS-独立编辑器-M6.2.2.4.1.zip`：原始完整交付包，561,736 B。
- `SIGILS-M6.2.2.4.1-补丁.zip`：原始补丁包，89,955 B。

## 本轮内容

- `GroupEdit` 即使不含 `slots`，也按最终 `fluid` 与 `slots` 组合校验；`fluid` 由 true 改为 false 且原槽位无编号时拒绝。
- `GroupAdd` / `MachineAdd` / `PipeAdd` / `PeriphAdd` 派生 ID 必须唯一。
- Group 的 owner 恰好一个；检测 `machine.groups` 内部重复。
- `PipeAdd` 校验端点 Group 存在，且 Item/Fluid 类型一致。
- `MachineAdd` 校验引用的 Group 存在、无重复、未被其他 Machine 占用；允许空 `groups`。
- `MachineDel` 仍有 groups 时拒绝。
- Batch 最终引用完整性；单条与批量共用校验；失败不保存、不提交、不确认。

## 验证

- CC Lua 测试 **240 + 35 + 6 + 9** 通过；
- `typecheck`、Vitest **209 项 / 13 个文件**、双端构建通过；
- 30 文件 CC 包逐文件一致；包 SHA-256 `20ba280fc0acbefec90fb27982c0c9ffc8c77ec3668a0f40038e5fbc3666bb43`；
- **浏览器冒烟未执行；真实 CC:Tweaked / Minecraft / Create 未执行。**

来源与许可见仓库根 [NOTICE.md](../../NOTICE.md)、[LICENSE](../../LICENSE)；早期版本关系见 [early/README.md](../README.md)。
