# Editor-M6.2.2.4.2

2026-11-13 的数据完整性补丁 **PeriphAdd/PeriphDel 完整性**，基线为 M6.2.2.4.1。来源为桌面 `sigils独立编辑器开发系列`。

## 目录内容

- `SIGILS-独立编辑器-M6.2.2.4.2/`：含 [00-M6.2.2.4.2-交付说明.md](SIGILS-独立编辑器-M6.2.2.4.2/00-M6.2.2.4.2-交付说明.md)、`01-源码/SIGILS-Web`、`02-构建产物`、`03-CC源码-v4.3`、`04-CC部署包`、`05-文档`、`06-测试证据`；专项矩阵见 [M6.2.2.4.2-验收报告.md](SIGILS-独立编辑器-M6.2.2.4.2/05-文档/M6.2.2.4.2-验收报告.md) 与 [M6.2.2.4.2-专项矩阵结果.md](SIGILS-独立编辑器-M6.2.2.4.2/05-文档/M6.2.2.4.2-专项矩阵结果.md)。
- `SIGILS-独立编辑器-M6.2.2.4.2.zip`：原始完整交付包，584,477 B。
- `SIGILS-M6.2.2.4.2-补丁.zip`：原始补丁包，96,092 B。

## 本轮内容

- 调查自动 Group ID 规则：chest → `${periphId}:g1`；generic → 每槽 `${periphId}:g${slotNbr}`；fluidtank → `${periphId}:fluids`。
- `PeriphAdd` 在 staged clone 上执行真实 `Factory.periphAdd`，对比执行前后已有 Group 表引用；自动派生 ID 若覆盖已有 Group，则整条拒绝。
- `PeriphDel` 新增 `collectPeriphDelScope`，按真实删除路径收集关联的 Group、Machine、Pipe；`validateFactoryReferences` 新增 `affectedMachineIds`。
- 历史脏数据若落入受影响对象，按 fail closed 拒绝；单条与批量一致。

## 验证

- CC Lua 测试 **247 + 52 + 6 + 9** 通过；
- `typecheck`、Vitest **223 项 / 13 个文件**、双端构建通过；
- PA-01…07、PD-01…12、RG-01…09 专项矩阵通过；
- 30 文件 CC 包逐文件一致；包 SHA-256 `2ba36a9e065ceb18c9cb2e4ce9944d864e8a47def7bc34869c0bc5948496a23d`；
- **浏览器冒烟未执行；真实 CC:Tweaked / Minecraft / Create 未执行。**

来源与许可见仓库根 [NOTICE.md](../../NOTICE.md)、[LICENSE](../../LICENSE)；早期版本关系见 [early/README.md](../README.md)。
