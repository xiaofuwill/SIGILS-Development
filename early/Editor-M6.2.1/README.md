# Editor-M6.2.1

2026-11-12 的稳定性补丁 **Stability & Sync Safety**，基线为 M6.2（交互功能不变，不新增 UI 功能）。来源为桌面 `sigils独立编辑器开发系列`。

> 注：这两个桌面目录没有单独保存 M6.2 交付包；M6.2.1 是归档中第一个 M6 包，M6.2 的中间状态只能从本文档与原始交付说明了解。

## 目录内容

- `SIGILS-独立编辑器-M6.2.1/`：含 [00-M6.2.1-交付说明.md](SIGILS-独立编辑器-M6.2.1/00-M6.2.1-交付说明.md)、`01-源码/SIGILS-Web`、`02-构建产物`、`03-文档`、`04-审计证据/CC-Lua`。
- `SIGILS-独立编辑器-M6.2.1.zip`：原始交付包，356,934 B。

## 本轮解决

- 响应严格匹配：envelope → reqId → respondingTo → Session → 连接代际 epoch → payload，全部通过前不改状态。
- mutation 超时 = unknown-outcome：进入 stale，不自动重试；迟到、重复或错配响应只忽略。
- stale 恢复屏障：`FactoryGet` 快照必须满足 `snapshotSeq === currentMutationSeq` 并完成结构与引用校验，才解除 stale；`FactoryGet` 单飞。
- Session/连接代际隔离：旧 Session、旧连接响应一律拒绝；切换会话主动清空旧请求。
- BatchRequest 审计：真实 CC Lua 为“顺序执行 + 单次保存 + 无回滚”，不宣称原子事务。
- 多管道删除：单条用 `PipeDel`，多条合并为一个 `BatchRequest`。

## 验证

- `npm run typecheck` 通过；
- Vitest **109 项 / 12 个文件**通过；
- `build:web`（约 350 kB / gzip 115 kB）与 `build:server` 通过；
- 生产构建 + relay + mock CC 的浏览器冒烟通过；
- **真实 CC:Tweaked / Minecraft / Create 未执行。**

来源与许可见仓库根 [NOTICE.md](../../NOTICE.md)、[LICENSE](../../LICENSE)；早期版本关系见 [early/README.md](../README.md)。
