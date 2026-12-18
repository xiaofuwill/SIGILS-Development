# SIGILS Independent Web Editor

Independent web editor and session server for SIGILS v4.3. The project is a compatibility-first independent editor with a React Flow graph UI and a separate WebSocket relay.

## Scope

- Replica: React Flow graph editor reproducing Machine → Group hierarchy and Group-to-Group Pipes.
- Create: filter syntax assistance for v4.3 package address Glob expressions.
- Config: validated local JSON import/export; connected restore and backup history are planned separately.

## Current status

**M0 completed:** shared Factory types, protocol message contracts, structural/reference validators, filter syntax reference, and contract tests.

**M1 prototype created:** React Flow offline canvas with Machine → Group nesting, Group-to-Group Pipe edges, Create filter helper, and validated local JSON import/export.

**M2 implemented:** independent Node.js WebSocket relay with CC-created four-character session codes, reconnect tokens, single-editor pairing, FIFO reconnect outbox, idle timeout, payload limit, optional Origin allowlist, and `/healthz`. The relay forwards existing SIGILS messages and never edits or persists Factory data.

**M3 implemented (initial live-edit slice):** browser WebSocket connection UI, four-letter Session Code pairing, `SessionJoin` → `FactoryGet`, heartbeat, automatic editor reconnect, factory validation, sequential `jsondiffpatch` delta application, and live Pipe add/edit/delete plus Machine/Group position updates. Offline import/export remains available; importing is disabled while connected to prevent accidental local snapshot replacement.

**M4 implemented (factory management slice):** Machine/Group nickname editing and safe deletion through the existing CC cascade, adding available peripherals as Machines, removing missing peripherals, and Item/Fluid Pipe compatibility checks.

**M4.1 baseline repair:** fluid tank groups (`slot = nil` in `machine.lua#addFluidTank`) are accepted again, the server and web production builds compile, and the previously failing tests were corrected.

**M5.1 / M5.2 implemented (group and slot editing):** group creation from unassigned slots, group split through a single `BatchRequest`, slot-list editing, and slot moves between groups of the same machine. Every builder enforces the checks the game side omits: ID collisions, duplicate slots, slot stealing, cross-machine moves and empty groups.

**M5.4 implemented (protocol simulation):** `tests/support/fake-cc.ts` models the v4.3 controller pipeline (staged clone, save, commit, diff) and `tests/protocol-sim.test.ts` covers the handshake, all factory messages, batch ordering, atomic save failure, `CcUpdatedFactory`, reconnect and outbox timeout.

Still pending: Cross-machine slot migration (no atomic protocol exists), group merge/split across machines, browser backup history, safe connected import reconciliation, and end-to-end testing against a running CC:Tweaked instance.

## Compatibility target

Minecraft 1.20.1 Forge, CC:Tweaked, Create 6.0.8 Fix, SIGILS v4.3.

See `docs/PROTOCOL-BASELINE.md`, `docs/SESSION-SERVER.md`, and `docs/FILTER-SYNTAX.md` before changing wire or filter behavior.

## Development

Requires Node.js 20+.

```sh
npm install
npm test
npm run typecheck
npm run dev:web
npm run dev:server
```

`npm test` runs the contract and protocol-simulation tests; `npm run typecheck` covers the shared packages, the apps, the tests and the server build; `npm run build:web` builds the browser app.

## Architecture (planned)

```text
apps/web        React + TypeScript + Vite + React Flow
apps/server     Node.js + TypeScript + ws (independent session relay; M2 implemented)
packages/*      shared protocol, factory model, filter syntax
```

The game-side SIGILS computer remains authoritative for the live Factory and its persistence. The browser must never write directly to CC's `factory.json`. Offline import/export runs only against local browser state. In live mode the browser receives the game-side Factory and sends existing mutation messages through the relay.

## License note

The upstream repository root identifies GPL-3.0-or-later while its client package declares MIT. This project currently defines compatibility contracts independently and does not copy upstream UI implementation. Before copying any upstream implementation files, resolve the applicable license for those exact files.

## M4 — Factory management actions

M4 adds live Machine / Group nickname editing and deletion, adds newly discovered peripherals as Machines, and removes missing peripherals. Deletion is delegated to the game-side API: deleting a Group removes connected Pipes and may remove its parent Machine when it was the final Group; deleting a Machine is encoded as a `BatchRequest` of `GroupDel` operations. Peripheral removal uses `PeriphDel`, allowing CC to clean up Slots, empty Groups, Pipes, and Machine references consistently.

Pipe creation now rejects connections between Item Groups and Fluid Groups. The browser does not mutate the Factory optimistically: it waits for CC confirmation and applies the returned diffs.

See `docs/FACTORY-ACTIONS.md` for operation semantics and test coverage.
