# Editor-M5.1-M5.4

2026-11-12 的交付：**M5.1 / M5.2 / M5.4 + 交互与中文界面改版**，是独立 Web 编辑器第一个完成依赖安装、类型检查、测试与双端构建的交付。来源为桌面 `sigils独立编辑器开发系列`。

## 目录内容

- `SIGILS-Web/`：独立工程快照（约 44 个源码/配置文件、约 3.4k 行，不含 `node_modules`）。
- `SIGILS-独立编辑器-交付包/`：正式交付目录，含 [00-交付说明.md](SIGILS-独立编辑器-交付包/00-交付说明.md)、`01-源码/SIGILS-Web`、`02-构建产物/{web-dist,server-dist}`、`03-文档/{CHANGELOG.md,M5-基线报告与实施方案.md}`。
- `SIGILS-独立编辑器-11月12日交付包.zip`（233,811 B）与 `SIGILS-Web-M5.1-M5.2-M5.4.zip`（82,264 B）：原始交付与工程压缩包。

## 本版内容

- **M4.1 基线修复**：修复两处编译错误（服务端 TS2322、Web 端 React Flow 11 的 `edgesDeletable`）、放宽流体槽位校验（`slot = nil`）、修正 5 处测试；四项检查转绿。
- **M5.1 / M5.2 分组与槽位**：新增 `groupActions.ts`，在前端校验 ID 冲突、重复槽位、抢占兄弟分组槽位、跨机器迁移、空分组、液体分组编辑；界面加入“分组槽位”“新建分组”；支持拆分分组、整表编辑、同机分组间移动。
- **M5.4 协议模拟**：`tests/support/fake-cc.ts` 按 `controller.lua` 语义模拟 staged clone → 单次保存 → 提交 → 返回 diff，覆盖握手、11 类工厂消息、批量顺序、`CcUpdatedFactory`、重连与未确认超时（18 项用例）。
- **交互与界面**：选中态自持并保留本地拖动位置；全屏画布 + 四角浮动卡片，可折叠、窄屏默认收起；全局中文（品牌词 SIGILS 除外）；分组节点 9 列槽位网格、按 `periphId` 上色；缺失外设红框半透明并标注。
- **真实上游核对**：BatchRequest 用 `ipairs` 顺序确定；单条未知类型不响应、未知批量类型被忽略仍 `ok:true`；`PeriphAdd.options` 可覆盖 `id/groups`，前端只传 `x/y`；重连 `SessionRejoin` 必须先确认再 flush outbox。

## 验证

- `npm run typecheck` 通过；
- Vitest **54 项 / 9 个文件**通过；
- `npm run build:web`（JS 341 kB / gzip 111 kB）与 `npm run build:server` 通过；
- 生产构建 + 无头浏览器冒烟通过（面板、选中、折叠等）；
- **真实 CC:Tweaked / Minecraft / Create 未执行。**

## 未做与边界

- 明确未做：跨机器槽位迁移、液体分组槽位手工编辑、分组合并/跨机器合并（原 M5.3）、拖拽分组、像素风格等。
- 该交付仍包含“从未分配槽位新建分组”的入口，后来在 [Editor-M5.5](../Editor-M5.5/README.md) 作为 P0-01 移除。
- 来源与许可见仓库根 [NOTICE.md](../../NOTICE.md)、[LICENSE](../../LICENSE)；早期版本关系见 [early/README.md](../README.md)。
