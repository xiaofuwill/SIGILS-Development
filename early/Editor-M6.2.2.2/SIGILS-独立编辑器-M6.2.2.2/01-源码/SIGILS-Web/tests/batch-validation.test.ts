import { describe, expect, it } from "vitest";
import type { Factory } from "../packages/factory-model/src/index";
import { batchChildError, emptyFactory, FakeCc, type WireMessage } from "./support/fake-cc";

/**
 * Deep BatchRequest field validation, mirroring `sigils/batchValidation.lua`.
 *
 * These tests only prove the TypeScript model matches the Lua contract. They do
 * not stand in for a real CC:Tweaked runtime check.
 */

const chest = (slot: number) => ({ periphId: "minecraft:chest_0", slot });

/** JSON cannot produce these, but the validator must still reject holes. */
function sparseSlots(): Array<{ periphId: string }> {
  const slots: Array<{ periphId: string }> = [{ periphId: "c1" }];
  slots[2] = { periphId: "c2" };
  return slots;
}

function sparseGroups(): string[] {
  const groups: string[] = ["g1"];
  groups[2] = "g3";
  return groups;
}

function fixture(): Factory {
  return {
    machines: {
      "minecraft:chest_0": { id: "minecraft:chest_0", groups: ["minecraft:chest_0:g1"], x: 10, y: 20 },
    },
    groups: {
      "minecraft:chest_0:g1": { id: "minecraft:chest_0:g1", nickname: "Inventory", slots: [chest(1), chest(2)] },
    },
    pipes: {
      "pipe:1": { id: "pipe:1", from: "minecraft:chest_0:g1", to: "minecraft:chest_0:g1", filter: "" },
    },
    missing: {},
    available: {},
  };
}

function sendBatch(cc: FakeCc, requests: unknown[]): void {
  cc.receive({ type: "BatchRequest", reqId: "batch-1", requests } as unknown as WireMessage);
}

describe("batchChildError accepts legal mutation shapes", () => {
  const validChildren: Array<[string, unknown]> = [
    ["PipeAdd", { type: "PipeAdd", pipe: { id: "p1", from: "g1", to: "g2", filter: "", mode: "natural" } }],
    ["PipeEdit", { type: "PipeEdit", pipeId: "p1", edits: { nickname: "", filter: "ores", mode: "spread" } }],
    ["PipeDel", { type: "PipeDel", pipeId: "p1" }],
    ["MachineAdd", { type: "MachineAdd", machine: { id: "m1", groups: ["g1"], nickname: "Smelter", x: 0, y: -1.5 } }],
    ["MachineEdit", { type: "MachineEdit", machineId: "m1", edits: { nickname: "Smelter", x: 1, y: 2 } }],
    ["MachineDel", { type: "MachineDel", machineId: "m1" }],
    ["GroupAdd", { type: "GroupAdd", machineId: "m1", group: { id: "g1", slots: [{ periphId: "c1", slot: 1 }], fluid: false } }],
    ["GroupEdit", { type: "GroupEdit", groupId: "g1", edits: { x: 1, y: 2, fluid: true, slots: [] } }],
    ["GroupDel", { type: "GroupDel", groupId: "g1" }],
    ["PeriphAdd", { type: "PeriphAdd", periphId: "c1", options: { nickname: "Storage", x: 1, y: 2 } }],
    ["PeriphDel", { type: "PeriphDel", periphId: "c1" }],
  ];

  for (const [label, child] of validChildren) {
    it(`accepts ${label}`, () => {
      expect(batchChildError(child)).toBeNull();
    });
  }

  it("accepts PeriphAdd without options", () => {
    expect(batchChildError({ type: "PeriphAdd", periphId: "c1" })).toBeNull();
  });
});

describe("batchChildError rejects unknown or misplaced fields", () => {
  const rejected: Array<[string, unknown]> = [
    ["unknown child type", { type: "GroupMerge", groupId: "g1" }],
    ["read in batch", { type: "FactoryGet", reqId: "x" }],
    ["child without type", { pipeId: "p1" }],
    ["non-object child", "nope"],
    ["unknown top-level key", { type: "PipeDel", pipeId: "p1", extra: true }],
    ["empty reqId", { type: "PipeDel", pipeId: "p1", reqId: "" }],
    ["PipeAdd unknown field", { type: "PipeAdd", pipe: { id: "p1", from: "g1", to: "g2", groups: [] } }],
    ["PipeAdd bad mode", { type: "PipeAdd", pipe: { id: "p1", from: "g1", to: "g2", mode: "turbo" } }],
    ["PipeEdit id injection", { type: "PipeEdit", pipeId: "p1", edits: { id: "p2" } }],
    ["PipeEdit from injection", { type: "PipeEdit", pipeId: "p1", edits: { from: "g9" } }],
    ["PipeEdit to injection", { type: "PipeEdit", pipeId: "p1", edits: { to: "g9" } }],
    ["MachineAdd unknown field", { type: "MachineAdd", machine: { id: "m1", groups: [], fluid: true } }],
    ["MachineAdd sparse groups", { type: "MachineAdd", machine: { id: "m1", groups: sparseGroups() } }],
    ["MachineAdd non-string group", { type: "MachineAdd", machine: { id: "m1", groups: ["g1", 5] } }],
    ["MachineEdit id injection", { type: "MachineEdit", machineId: "m1", edits: { id: "m2" } }],
    ["MachineEdit groups injection", { type: "MachineEdit", machineId: "m1", edits: { groups: ["g2"] } }],
    ["MachineEdit NaN x", { type: "MachineEdit", machineId: "m1", edits: { x: Number.NaN } }],
    ["MachineEdit infinite y", { type: "MachineEdit", machineId: "m1", edits: { y: Number.POSITIVE_INFINITY } }],
    ["GroupAdd unknown field", { type: "GroupAdd", group: { id: "g1", slots: [], machine: "m1" } }],
    ["GroupAdd empty id", { type: "GroupAdd", group: { id: "", slots: [] } }],
    ["GroupAdd sparse slots", { type: "GroupAdd", group: { id: "g1", slots: sparseSlots() } }],
    ["GroupAdd slot unknown field", { type: "GroupAdd", group: { id: "g1", slots: [{ periphId: "c1", id: "x" }] } }],
    ["GroupAdd empty periphId", { type: "GroupAdd", group: { id: "g1", slots: [{ periphId: "" }] } }],
    ["GroupAdd zero slot", { type: "GroupAdd", group: { id: "g1", slots: [{ periphId: "c1", slot: 0 }] } }],
    ["GroupAdd fractional slot", { type: "GroupAdd", group: { id: "g1", slots: [{ periphId: "c1", slot: 1.5 }] } }],
    ["GroupAdd non-boolean fluid", { type: "GroupAdd", group: { id: "g1", slots: [], fluid: "yes" } }],
    ["GroupAdd numeric machineId", { type: "GroupAdd", group: { id: "g1", slots: [] }, machineId: 5 }],
    ["GroupEdit id injection", { type: "GroupEdit", groupId: "g1", edits: { id: "g2" } }],
    ["GroupEdit ownership injection", { type: "GroupEdit", groupId: "g1", edits: { machineId: "m1" } }],
    ["GroupEdit sparse slots", { type: "GroupEdit", groupId: "g1", edits: { slots: sparseSlots() } }],
    ["GroupEdit negative slot", { type: "GroupEdit", groupId: "g1", edits: { slots: [{ periphId: "c1", slot: -1 }] } }],
    ["GroupEdit non-boolean fluid", { type: "GroupEdit", groupId: "g1", edits: { fluid: 1 } }],
    ["GroupEdit NaN x", { type: "GroupEdit", groupId: "g1", edits: { x: Number.NaN } }],
    ["PeriphAdd options non-object", { type: "PeriphAdd", periphId: "c1", options: "x" }],
    ["PeriphAdd id injection", { type: "PeriphAdd", periphId: "c1", options: { id: "m2" } }],
    ["PeriphAdd groups injection", { type: "PeriphAdd", periphId: "c1", options: { groups: ["g1"] } }],
    ["PeriphAdd identity injection", { type: "PeriphAdd", periphId: "c1", options: { periphId: "c2" } }],
    ["PeriphAdd numeric nickname", { type: "PeriphAdd", periphId: "c1", options: { nickname: 5 } }],
    ["PeriphAdd infinite x", { type: "PeriphAdd", periphId: "c1", options: { x: Number.POSITIVE_INFINITY } }],
    ["PipeDel missing id", { type: "PipeDel" }],
    ["MachineDel empty id", { type: "MachineDel", machineId: "" }],
    ["GroupDel numeric id", { type: "GroupDel", groupId: 7 }],
    ["PeriphDel non-string id", { type: "PeriphDel", periphId: {} }],
  ];

  for (const [label, child] of rejected) {
    it(`rejects ${label}`, () => {
      expect(batchChildError(child)).toMatch(/unsupported|required|requires|must|type|array|holes/);
    });
  }
});

describe("FakeCc rejects invalid batches before execution", () => {
  it("executes a fully valid batch and saves once", () => {
    const cc = new FakeCc({ factory: fixture() });
    sendBatch(cc, [
      { type: "PipeDel", reqId: "c1", pipeId: "pipe:1" },
      { type: "GroupEdit", reqId: "c2", groupId: "minecraft:chest_0:g1", edits: { nickname: "Main" } },
    ]);

    expect(cc.lastSent?.ok).toBe(true);
    expect(cc.saveCount).toBe(1);
    expect(cc.factory.pipes["pipe:1"]).toBeUndefined();
    expect(cc.factory.groups["minecraft:chest_0:g1"].nickname).toBe("Main");
  });

  it("rejects a deep field error before any child runs", () => {
    const cc = new FakeCc({ factory: fixture() });
    const before = structuredClone(cc.factory);

    sendBatch(cc, [
      { type: "PipeDel", reqId: "c1", pipeId: "pipe:1" },
      { type: "PipeEdit", reqId: "c2", pipeId: "pipe:1", edits: { id: "pipe:9" } },
    ]);

    expect(cc.lastSent?.ok).toBe(false);
    expect(String(cc.lastSent?.message)).toContain("unsupported field: id");
    expect(cc.saveCount).toBe(0);
    expect(cc.sent.filter(message => message.ok === true)).toHaveLength(0);
    expect(cc.factory).toEqual(before);
  });

  it("rejects relationship-field injection in MachineEdit", () => {
    const cc = new FakeCc({ factory: fixture() });
    const before = structuredClone(cc.factory);

    sendBatch(cc, [
      { type: "MachineEdit", reqId: "c1", machineId: "minecraft:chest_0", edits: { groups: ["g9"] } },
    ]);

    expect(cc.lastSent?.ok).toBe(false);
    expect(cc.saveCount).toBe(0);
    expect(cc.factory).toEqual(before);
  });

  it("rejects sparse GroupEdit slots", () => {
    const cc = new FakeCc({ factory: fixture() });
    const sparse = [{ periphId: "minecraft:chest_0", slot: 1 }] as Array<{ periphId: string; slot?: number }>;
    sparse[3] = { periphId: "minecraft:chest_0", slot: 2 };
    const before = structuredClone(cc.factory);

    sendBatch(cc, [
      { type: "GroupEdit", reqId: "c1", groupId: "minecraft:chest_0:g1", edits: { slots: sparse } },
    ]);

    expect(cc.lastSent?.ok).toBe(false);
    expect(String(cc.lastSent?.message)).toContain("holes");
    expect(cc.saveCount).toBe(0);
    expect(cc.factory).toEqual(before);
  });

  it("rejects PeriphAdd options that override identity or groups", () => {
    const cc = new FakeCc({ factory: fixture() });
    const before = structuredClone(cc.factory);

    sendBatch(cc, [
      { type: "PeriphAdd", reqId: "c1", periphId: "c9", options: { id: "m9", groups: ["g9"] } },
    ]);

    expect(cc.lastSent?.ok).toBe(false);
    expect(cc.saveCount).toBe(0);
    expect(cc.factory).toEqual(before);
  });

  it("rejects NaN coordinates", () => {
    const cc = new FakeCc({ factory: fixture() });
    const before = structuredClone(cc.factory);

    sendBatch(cc, [
      { type: "MachineEdit", reqId: "c1", machineId: "minecraft:chest_0", edits: { x: Number.NaN } },
    ]);

    expect(cc.lastSent?.ok).toBe(false);
    expect(cc.saveCount).toBe(0);
    expect(cc.factory).toEqual(before);
  });

  it("rejects empty and non-array request lists", () => {
    const cc = new FakeCc({ factory: fixture() });
    const before = structuredClone(cc.factory);

    sendBatch(cc, []);
    expect(cc.lastSent?.ok).toBe(false);
    sendBatch(cc, "nope" as unknown as unknown[]);
    expect(cc.lastSent?.ok).toBe(false);

    expect(cc.saveCount).toBe(0);
    expect(cc.factory).toEqual(before);
  });

  it("accepts PeriphAdd placement options", () => {
    const cc = new FakeCc({ factory: emptyFactory(), inventories: { c1: 1 } });
    sendBatch(cc, [
      { type: "PeriphAdd", reqId: "c1", periphId: "c1", options: { nickname: "Storage", x: 4, y: 8 } },
    ]);

    expect(cc.lastSent?.ok).toBe(true);
    expect(cc.saveCount).toBe(1);
    expect(cc.factory.machines.c1).toMatchObject({ id: "c1", nickname: "Storage", x: 4, y: 8 });
  });
});
