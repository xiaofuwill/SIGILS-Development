# Changelog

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
