# M4 Factory actions

## Supported live operations

| UI action | Protocol request | Authority / side effects |
|---|---|---|
| Rename Machine | `MachineEdit` | CC updates the Machine nickname and returns a diff |
| Rename Group | `GroupEdit` | CC updates the Group nickname and returns a diff |
| Delete Group | `GroupDel` | CC deletes connected Pipes, removes the Group from its owner, and deletes the Machine if that was its final Group |
| Delete Machine | `BatchRequest` containing one `GroupDel` for every owned Group | The same CC cascade is used for every Group; the last deletion removes the Machine |
| Add available peripheral | `PeriphAdd` | CC creates a Machine and its Groups from the peripheral, using supplied initial x/y coordinates |
| Remove missing peripheral | `PeriphDel` | CC removes the peripheral's missing marker and Slots; empty Groups and dependent Pipes / Machines are cleaned up by the game-side implementation |
| Create Pipe | `PipeAdd` | Only Group-to-Group connections are accepted; Item and Fluid Groups cannot be mixed |
| Delete Pipe | `PipeDel` | CC deletes the Pipe |
| Edit Pipe filter | `PipeEdit` | CC stores the filter expression without browser-side reinterpretation |

## Deletion safety

The browser deliberately does not send `MachineDel` directly. In the game-side factory implementation, `MachineDel` removes only the Machine record; it does not cascade through the Machine's Groups. The supported safe path is to delete each Group in order. `GroupDel` performs the actual cascade and deletes the owning Machine when its last Group disappears.

Similarly, the browser uses `PeriphDel` rather than trying to edit Group slot arrays itself. CC owns peripheral-to-slot cleanup and can keep the factory references consistent.

## Synchronization rules

- No optimistic Factory mutation: the browser waits for CC's `ConfirmationResponse` and applies the returned `jsondiffpatch` deltas.
- Machine deletion uses a single `BatchRequest` containing one `GroupDel` for every owned Group. The final state does not depend on request iteration order.
- Request IDs are generated independently for the outer batch and each nested request.
- A failed request is surfaced in the connection notice; no automatic retry is attempted.
- Live import remains disabled. Export reads the latest browser snapshot.

## Validation

`tests/factory-actions.test.ts` covers request construction, batched Machine deletion, peripheral actions, and Item / Fluid connection compatibility. The helper module was type-checked independently and exercised with Node smoke assertions. Full Vite / React Flow type-check and Vitest execution remain pending dependency installation.
