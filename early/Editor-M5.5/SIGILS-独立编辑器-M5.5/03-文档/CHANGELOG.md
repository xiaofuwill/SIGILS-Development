# Changelog

## M5.5 — 2026-11-12（缺陷收敛）

### Fixed

- 「未分配槽位」分组创建入口已移除：Factory 快照不含库存容量，候选集合恒为空，属于不可靠数据来源。界面改为「拆分分组」，必须选择现有分组作为来源；`buildGroupCreate` 保留为受校验的构造路径但不再从 UI 调用。
- `normalizeSlots` 不再静默去重：重复的 `(periphId, slot)` 直接抛出错误，避免把用户输入的错误写进槽位列表。
- 同一槽位被两个分组占用时，错误信息会指出占用者分组 ID，而不是笼统的“已属于其他 Group”。
- 折叠态分组节点高度不足导致摘要行被裁切（上一轮遗留，本次随 UI 复核一并确认）。

### Safety

- 发送前校验消息类型：顶层消息必须属于 `FactoryGet` / `SessionJoin` / `SessionClose` / `BatchRequest` / 工厂更新类型，批量请求的每个子项必须是工厂更新类型。v4.3 对未知批量类型仍返回 `ok:true`，因此不能依赖服务端报错。
- 新增 `pendingCount`：有请求在途时禁用全部写按钮并提示「等待游戏端确认」，避免连续点击造成重复写入。
- 请求超时文案改为「结果未知，请点击重新同步工厂确认」，不再暗示操作已失败。
- 删除分组 / 机器 / 外设时展示影响范围：关联管道数、将被删除的分组与机器、被清除的槽位数。

### Docs

- README 新增「运行与部署」：区分开发联调包与生产部署包，明确 relay 依赖 `ws`，列出环境变量、启动前检查与安全边界。
- 新增 `docs/M5.5-验收记录.md`，逐项记录 P0-01 至 P0-04 的处理与证据。

### Verified

| 检查 | 结果 |
|---|---|
| `npm run typecheck` | 通过 |
| `npx vitest run` | 59 项 / 9 文件通过 |
| `npm run build:web` / `npm run build:server` | 通过 |
| 浏览器冒烟（生产构建） | 通过：拆分面板提示/选项正确、按钮禁用逻辑正确、无 React 报错 |
| 真实 CC:Tweaked 联机 | **未执行**（M6 范围） |

## UI interaction pass — 2026-11-12

### Fixed

- Node and Pipe selection no longer disappears when the mouse button is released. Selection now comes from explicit `onNodeClick` / `onEdgeClick` / `onPaneClick` handlers and is re-applied to the rebuilt React Flow node objects, so the inspector stays open and Nickname / Delete actions remain reachable.
- Local drag positions are preserved when the Factory is rebuilt, instead of snapping back to the last server position.
- Added a `Resync factory` button (sends `FactoryGet`) and a top-centre status banner, so a dropped CC connection or a stale snapshot is visible instead of silently doing nothing.

### Changed

- Layout moved from a fixed header + sidebar to a full-canvas React Flow with floating cards, matching the upstream arrangement: session and peripheral cards on the left, Inspector / Group slots / Create Group on the right, counters and a panel toggle on the bottom left.
- Peripheral, Group slots and Create Group cards are collapsible; on viewports narrower than 1100 px all floating cards start hidden and can be toggled with `Show panels`.
- All interface text is now Chinese except the brand word `SIGILS`; the page title and `lang` attribute were updated as well.
- Group nodes render their slots as a 9-per-row chip grid (26 px chips, slot number inside, colour derived from `periphId`), and the header carries a fold button that collapses the grid to a one-line summary.
- Nodes whose peripherals are all missing get a red border, a translucent background and a `外设缺失` label; machines follow the same rule.
- Text selection is disabled on the app chrome (`user-select: none`), so dragging or clicking repeatedly no longer highlights labels; inputs, selects and textareas stay selectable.

### Fixed

- Collapsed group nodes were shorter than their summary line, clipping the `物品 · N 个槽位` text. `COLLAPSED_HEIGHT` now matches the rendered content.

### Not changed

- Colour palette, fonts, handle orientation (still left/right) and pipe styling are unchanged. The upstream Minecraft GUI palette, pixel font and top-input/bottom-output handles are queued for the next visual pass together with the licence decision.

## M5.1 / M5.2 / M5.4 — 2026-11-11

### M4.1 baseline repair

- `packages/factory-model`: `Slot.slot` is optional and only item groups require an integer slot number. Fluid tank groups created by `machine.lua#addFluidTank` (`slot = nil`) no longer fail `FactoryGet` validation.
- `apps/server/src/index.ts`: fixed the message-envelope narrowing error that broke `tsc -p apps/server/tsconfig.json`.
- `apps/web/src/App.tsx`: replaced the non-existent React Flow `edgesDeletable` prop with an explicit `deleteKeyCode`, which also restores edge deletion in live mode.
- `packages/protocol`: `BatchRequest.requests` is typed as `FactoryUpdateRequest[]`, matching the v4.3 controller, which only dispatches factory-update handlers inside a batch.
- `tests/factory-actions.test.ts`, `tests/factory-model.test.ts`: corrected the four `idFactory` call sites and the reference-count expectation.

### Added

- `apps/web/src/groupActions.ts`: `suggestGroupId`, `buildGroupCreate`, `buildGroupSplit`, `buildSlotUpdate`, `buildSlotTransfer` plus slot helpers. Slot lists are sorted by slot number then peripheral id, matching the upstream `CombineHandlers`.
- `apps/web/src/App.tsx`: "Group slots" panel (edit a group's slot list, move slots to a sibling group) and "Create Group" panel (create from unassigned slots or split from an existing group).
- `tests/group-actions.test.ts`: 10 cases for id generation and the validation rules.
- `tests/fluid-group.test.ts`: pins the fluid tank slot shape.
- `tests/support/fake-cc.ts`: in-memory model of the v4.3 controller pipeline (staged clone, handler, single save, commit, jsondiffpatch delta), including unknown-type handling and save rollback.
- `tests/protocol-sim.test.ts`: 18 cases covering SessionCreate, SessionJoin, FactoryGet, MachineEdit, GroupEdit, GroupDel, BatchRequest ordering, PeriphAdd, PeriphDel, CcUpdatedFactory, diff application, reconnect, unconfirmed-request timeout and error responses.
- `tsconfig.tests.json` and `npm run typecheck:tests`; `npm run typecheck` now covers packages, apps, tests and the server build.

### Verified locally

| Check | Result |
|---|---|
| `npm run typecheck` | pass |
| `npx vitest run` | pass, 49 tests in 8 files |
| `npm run build:web` | pass (Vite production build) |
| `npm run build:server` | pass |
| Real CC:Tweaked session | **not run** — no game environment available |

### Known limits

- Cross-machine slot migration is not offered: no atomic protocol exists for it.
- Fluid group slots stay read-only in the editor.
- Group merge across machines (M5.3) is still unimplemented.
- Behaviour against a real Minecraft/CC:Tweaked/Create world remains unverified.

## M0–M4 — initial engineering baseline

Initial skeleton, offline canvas, independent WebSocket relay, live session editing and factory management actions. The baseline was delivered without a successful full build or test run; see M4.1 above for the repairs.
