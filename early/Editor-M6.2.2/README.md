# Editor-M6.2.2

2026-11-12 的稳定性补丁 **CC 批量执行与持久化语义**，基线为 M6.2.1，不新增功能。来源为桌面 `sigils独立编辑器开发系列`。

## 目录内容

- `SIGILS-独立编辑器-M6.2.2/`：含 [00-M6.2.2-交付说明.md](SIGILS-独立编辑器-M6.2.2/00-M6.2.2-交付说明.md)、`01-源码/SIGILS-Web`、`02-构建产物`、`03-CC源码-v4.3`、`04-CC部署包`、`05-文档`、`06-测试证据`。
- `SIGILS-独立编辑器-M6.2.2.zip`：原始交付包，483,987 B。

## 本轮内容

- **BatchRequest 确定性**：`requests` 必须是连续非空数组；所有子请求在 mutation 前完成类型与必需字段校验；使用 `ipairs` 按数组顺序执行。
- **未知/非法子请求 fail closed**：不再静默跳过，整批返回 `ok=false`，不修改 Factory。
- **save-before-ack**：`Factory.saveFactory` 成功时显式 `return true`；只有保存成功后才提交 staged 并发送成功确认。
- **持久化失败隔离**：保存异常或返回 false 时丢弃 staged、不提交、不确认；`persistenceFailed` latch 阻断后续 mutation 与 `FactoryGet`，需重启恢复。
- **写入者审计**：Pipe 对持久化 Factory 只读，仅写运行时缓存；运行时唯一 writer 是 Controller。
- **术语修正**：删除 atomic/transaction 等超出实际保证的表述。
- **CC 部署包重新生成**：30 个文件，unpack 回读 SHA-256 与源码一致。

## 验证

- CC Lua 逻辑测试 **25 项**通过（batchValidation 18 + controllerBatch 7）；
- `npm run typecheck`、Vitest **110 项 / 12 个文件**、`build:web`/`build:server` 通过；
- 30 文件 CC 包 unpack 回读一致；生产构建浏览器冒烟通过；
- **真实 CC:Tweaked / Minecraft / Create 未执行。**

来源与许可见仓库根 [NOTICE.md](../../NOTICE.md)、[LICENSE](../../LICENSE)；早期版本关系见 [early/README.md](../README.md)。
