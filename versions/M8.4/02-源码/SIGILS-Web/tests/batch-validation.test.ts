import { fixtureAt } from "./support/fixture";
import { describe, expect, it } from "vitest";
import type { Factory } from "../packages/factory-model/src/index";
import { batchChildError, emptyFactory, FakeCc, groupIntegrityError, type WireMessage } from "./support/fake-cc";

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
    ["GroupEdit", { type: "GroupEdit", groupId: "g1", edits: { x: 1, y: 2, fluid: true, slots: [{ periphId: "c1" }] } }],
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
    ["GroupAdd unknown field", { type: "GroupAdd", machineId: "m1", group: { id: "g1", slots: [{ periphId: "c1", slot: 1 }], machine: "m1" } }],
    ["GroupAdd empty id", { type: "GroupAdd", machineId: "m1", group: { id: "", slots: [{ periphId: "c1", slot: 1 }] } }],
    ["GroupAdd missing machineId", { type: "GroupAdd", group: { id: "g1", slots: [{ periphId: "c1", slot: 1 }] } }],
    ["GroupAdd empty machineId", { type: "GroupAdd", machineId: "", group: { id: "g1", slots: [{ periphId: "c1", slot: 1 }] } }],
    ["GroupAdd numeric machineId", { type: "GroupAdd", machineId: 5, group: { id: "g1", slots: [{ periphId: "c1", slot: 1 }] } }],
    ["GroupAdd empty slots", { type: "GroupAdd", machineId: "m1", group: { id: "g1", slots: [] } }],
    ["GroupAdd item slot missing number", { type: "GroupAdd", machineId: "m1", group: { id: "g1", slots: [{ periphId: "c1" }] } }],
    ["GroupAdd duplicate slot", { type: "GroupAdd", machineId: "m1", group: { id: "g1", slots: [{ periphId: "c1", slot: 1 }, { periphId: "c1", slot: 1 }] } }],
    ["GroupAdd sparse slots", { type: "GroupAdd", machineId: "m1", group: { id: "g1", slots: sparseSlots() } }],
    ["GroupAdd slot unknown field", { type: "GroupAdd", machineId: "m1", group: { id: "g1", slots: [{ periphId: "c1", slot: 1, id: "x" }] } }],
    ["GroupAdd empty periphId", { type: "GroupAdd", machineId: "m1", group: { id: "g1", slots: [{ periphId: "", slot: 1 }] } }],
    ["GroupAdd zero slot", { type: "GroupAdd", machineId: "m1", group: { id: "g1", slots: [{ periphId: "c1", slot: 0 }] } }],
    ["GroupAdd fractional slot", { type: "GroupAdd", machineId: "m1", group: { id: "g1", slots: [{ periphId: "c1", slot: 1.5 }] } }],
    ["GroupAdd non-boolean fluid", { type: "GroupAdd", machineId: "m1", group: { id: "g1", slots: [{ periphId: "c1", slot: 1 }], fluid: "yes" } }],
    ["GroupEdit id injection", { type: "GroupEdit", groupId: "g1", edits: { id: "g2" } }],
    ["GroupEdit ownership injection", { type: "GroupEdit", groupId: "g1", edits: { machineId: "m1" } }],
    ["GroupEdit empty slots", { type: "GroupEdit", groupId: "g1", edits: { slots: [] } }],
    ["GroupEdit item slot missing number", { type: "GroupEdit", groupId: "g1", edits: { fluid: false, slots: [{ periphId: "c1" }] } }],
    ["GroupEdit duplicate slot", { type: "GroupEdit", groupId: "g1", edits: { slots: [{ periphId: "c1", slot: 1 }, { periphId: "c1", slot: 1 }] } }],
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
      expect(batchChildError(child)).toMatch(/unsupported|required|requires|must|type|array|holes|duplicates/);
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
    expect(fixtureAt(cc.factory.groups, "minecraft:chest_0:g1").nickname).toBe("Main");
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

describe("Group integrity matrix", () => {
  const send = (cc: FakeCc, request: object): void => {
    cc.receive(request as unknown as WireMessage);
  };

  it("G-05: GroupAdd to an existing Machine links both sides", () => {
    const cc = new FakeCc({ factory: fixture() });
    send(cc, {
      type: "GroupAdd", reqId: "g-5", machineId: "minecraft:chest_0",
      group: { id: "minecraft:chest_0:g2", slots: [chest(3)] },
    });

    expect(cc.lastSent?.ok).toBe(true);
    expect(cc.saveCount).toBe(1);
    expect(cc.factory.groups["minecraft:chest_0:g2"]).toBeDefined();
    expect(fixtureAt(cc.factory.machines, "minecraft:chest_0").groups).toEqual([
      "minecraft:chest_0:g1", "minecraft:chest_0:g2",
    ]);
  });

  it("G-04: GroupAdd to an unknown Machine is rejected before mutation", () => {
    const cc = new FakeCc({ factory: fixture() });
    const before = structuredClone(cc.factory);
    send(cc, {
      type: "GroupAdd", reqId: "g-4", machineId: "missing",
      group: { id: "missing:g2", slots: [chest(1)] },
    });

    expect(cc.lastSent?.ok).toBe(false);
    expect(String(cc.lastSent?.message)).toContain("machine not found");
    expect(cc.saveCount).toBe(0);
    expect(cc.factory).toEqual(before);
  });

  it("G-07/G-08: empty slots are rejected for GroupAdd and GroupEdit", () => {
    const cc = new FakeCc({ factory: fixture() });
    const before = structuredClone(cc.factory);

    send(cc, { type: "GroupAdd", reqId: "g-7", machineId: "minecraft:chest_0", group: { id: "g2", slots: [] } });
    expect(cc.lastSent?.ok).toBe(false);
    expect(String(cc.lastSent?.message)).toContain("must not be empty");

    send(cc, { type: "GroupEdit", reqId: "g-8", groupId: "minecraft:chest_0:g1", edits: { slots: [] } });
    expect(cc.lastSent?.ok).toBe(false);
    expect(String(cc.lastSent?.message)).toContain("must not be empty");

    expect(cc.saveCount).toBe(0);
    expect(cc.factory).toEqual(before);
  });

  it("G-09: a slot already owned by another group is rejected", () => {
    const cc = new FakeCc({ factory: fixture() });
    const before = structuredClone(cc.factory);
    send(cc, {
      type: "GroupAdd", reqId: "g-9", machineId: "minecraft:chest_0",
      group: { id: "minecraft:chest_0:g2", slots: [chest(1)] },
    });

    expect(cc.lastSent?.ok).toBe(false);
    expect(String(cc.lastSent?.message)).toContain("referenced by both");
    expect(cc.saveCount).toBe(0);
    expect(cc.factory).toEqual(before);
  });

  it("G-10/G-11: same peripheral with another slot and another peripheral with the same number are accepted", () => {
    const cc = new FakeCc({ factory: fixture() });
    sendBatch(cc, [
      {
        type: "GroupAdd", reqId: "g-10", machineId: "minecraft:chest_0",
        group: { id: "minecraft:chest_0:g2", slots: [chest(3), { periphId: "minecraft:chest_1", slot: 1 }] },
      },
    ]);

    expect(cc.lastSent?.ok).toBe(true);
    expect(cc.saveCount).toBe(1);
  });

  it("G-12: a fluid group without slot numbers is accepted", () => {
    const cc = new FakeCc({ factory: fixture() });
    send(cc, {
      type: "GroupAdd", reqId: "g-12", machineId: "minecraft:chest_0",
      group: { id: "minecraft:chest_0:fluids", fluid: true, slots: [{ periphId: "minecraft:tank_0" }] },
    });

    expect(cc.lastSent?.ok).toBe(true);
    expect(cc.saveCount).toBe(1);
  });

  it("G-13: an item group slot without a number is rejected", () => {
    const cc = new FakeCc({ factory: fixture() });
    send(cc, {
      type: "GroupAdd", reqId: "g-13", machineId: "minecraft:chest_0",
      group: { id: "minecraft:chest_0:g2", slots: [{ periphId: "minecraft:chest_0" }] },
    });

    expect(cc.lastSent?.ok).toBe(false);
    expect(String(cc.lastSent?.message)).toContain("slot is required for item groups");
    expect(cc.saveCount).toBe(0);
  });

  it("G-14/G-15/G-16/G-17: an invalid later child rejects the whole batch", () => {
    const cc = new FakeCc({ factory: fixture() });
    const before = structuredClone(cc.factory);
    sendBatch(cc, [
      { type: "GroupEdit", reqId: "c1", groupId: "minecraft:chest_0:g1", edits: { nickname: "Renamed" } },
      {
        type: "GroupAdd", reqId: "c2", machineId: "minecraft:chest_0",
        group: { id: "minecraft:chest_0:g2", slots: [chest(1)] },
      },
    ]);

    expect(cc.lastSent?.ok).toBe(false);
    expect(String(cc.lastSent?.message)).toContain("referenced by both");
    expect(cc.saveCount).toBe(0);
    expect(cc.sent.filter(message => message.ok === true)).toHaveLength(0);
    expect(cc.factory).toEqual(before);
  });

  it("split-like batch allows temporary overlap when the final state is clean", () => {
    const cc = new FakeCc({ factory: fixture() });
    sendBatch(cc, [
      {
        type: "GroupAdd", reqId: "c1", machineId: "minecraft:chest_0",
        group: { id: "minecraft:chest_0:g2", slots: [chest(2)] },
      },
      {
        type: "GroupEdit", reqId: "c2", groupId: "minecraft:chest_0:g1",
        edits: { slots: [chest(1)] },
      },
    ]);

    expect(cc.lastSent?.ok).toBe(true);
    expect(cc.saveCount).toBe(1);
    expect(fixtureAt(cc.factory.groups, "minecraft:chest_0:g1").slots).toEqual([chest(1)]);
    expect(fixtureAt(cc.factory.groups, "minecraft:chest_0:g2").slots).toEqual([chest(2)]);
  });

  it("G-18/G-19: single and batch entry report the same Group error", () => {
    const malformedAdd = {
      type: "GroupAdd", reqId: "g-18", machineId: "minecraft:chest_0",
      group: { id: "minecraft:chest_0:g2", slots: [] },
    };
    const malformedEdit = {
      type: "GroupEdit", reqId: "g-19", groupId: "minecraft:chest_0:g1", edits: { slots: [] },
    };

    for (const malformed of [malformedAdd, malformedEdit]) {
      const single = new FakeCc({ factory: fixture() });
      send(single, malformed);
      const batch = new FakeCc({ factory: fixture() });
      sendBatch(batch, [malformed]);

      expect(single.lastSent?.ok).toBe(false);
      expect(batch.lastSent?.ok).toBe(false);
      expect(batch.lastSent?.message).toBe(single.lastSent?.message);
      expect(single.saveCount).toBe(0);
      expect(batch.saveCount).toBe(0);
    }
  });

  it("a valid request after a rejected one still works", () => {
    const cc = new FakeCc({ factory: fixture() });
    send(cc, {
      type: "GroupAdd", reqId: "bad", machineId: "missing",
      group: { id: "missing:g", slots: [chest(1)] },
    });
    expect(cc.lastSent?.ok).toBe(false);

    send(cc, {
      type: "GroupAdd", reqId: "good", machineId: "minecraft:chest_0",
      group: { id: "minecraft:chest_0:g2", slots: [chest(3)] },
    });
    expect(cc.lastSent?.ok).toBe(true);
    expect(cc.saveCount).toBe(1);
  });
});

describe("M6.2.2.4.1 Factory integrity matrix", () => {
  const send = (cc: FakeCc, request: object): void => {
    cc.receive(request as unknown as WireMessage);
  };

  function matrixFactory(): Factory {
    const factory = fixture();
    const fluidGroupId = "minecraft:chest_0:fluids";
    const secondGroupId = "minecraft:chest_0:g2";
    factory.groups[fluidGroupId] = { id: fluidGroupId, fluid: true, slots: [{ periphId: "minecraft:tank_0" }] };
    factory.groups[secondGroupId] = { id: secondGroupId, slots: [chest(3)] };
    fixtureAt(factory.machines, "minecraft:chest_0").groups.push(secondGroupId, fluidGroupId);
    factory.groups["unowned:g4"] = { id: "unowned:g4", slots: [{ periphId: "minecraft:barrel_4", slot: 1 }] };
    factory.machines["empty:m3"] = { id: "empty:m3", groups: [] };
    factory.pipes["pipe:2"] = { id: "pipe:2", from: "minecraft:chest_0:g1", to: "minecraft:chest_0:g1" };
    return factory;
  }

  const fluidGroup = "minecraft:chest_0:fluids";
  const itemGroup = "minecraft:chest_0:g1";
  const secondGroup = "minecraft:chest_0:g2";

  it("F-01: fluid -> item without slots is rejected", () => {
    expect(groupIntegrityError(
      { type: "GroupEdit", groupId: fluidGroup, edits: { fluid: false } },
      matrixFactory(),
    )).toContain("slot is required for item groups");
  });

  it("F-02: fluid -> item with legal slots is accepted", () => {
    expect(groupIntegrityError(
      { type: "GroupEdit", groupId: fluidGroup, edits: { fluid: false, slots: [{ periphId: "minecraft:tank_0", slot: 1 }] } },
      matrixFactory(),
    )).toBeNull();
  });

  it("F-03: item -> fluid with fluid slots is accepted", () => {
    expect(groupIntegrityError(
      { type: "GroupEdit", groupId: itemGroup, edits: { fluid: true, slots: [{ periphId: "minecraft:chest_0" }] } },
      matrixFactory(),
    )).toBeNull();
  });

  it("F-04: item nickname keeps the original legal slots", () => {
    expect(groupIntegrityError(
      { type: "GroupEdit", groupId: itemGroup, edits: { nickname: "Main" } },
      matrixFactory(),
    )).toBeNull();
  });

  it("F-05: GroupEdit target must exist", () => {
    expect(groupIntegrityError(
      { type: "GroupEdit", groupId: "missing", edits: { nickname: "x" } },
      matrixFactory(),
    )).toContain("group not found");
  });

  it("F-06/F-07: existing empty or duplicate slot lists are rejected even without edits.slots", () => {
    const empty = matrixFactory();
    empty.groups["minecraft:chest_0:empty"] = { id: "minecraft:chest_0:empty", slots: [] };
    fixtureAt(empty.machines, "minecraft:chest_0").groups.push("minecraft:chest_0:empty");
    expect(groupIntegrityError(
      { type: "GroupEdit", groupId: "minecraft:chest_0:empty", edits: { nickname: "x" } }, empty,
    )).toContain("must not be empty");

    const duplicate = matrixFactory();
    duplicate.groups["minecraft:chest_0:dup"] = {
      id: "minecraft:chest_0:dup",
      slots: [{ periphId: "minecraft:chest_0", slot: 1 }, { periphId: "minecraft:chest_0", slot: 1 }],
    };
    fixtureAt(duplicate.machines, "minecraft:chest_0").groups.push("minecraft:chest_0:dup");
    expect(groupIntegrityError(
      { type: "GroupEdit", groupId: "minecraft:chest_0:dup", edits: { nickname: "x" } }, duplicate,
    )).toContain("duplicates slot");
  });

  it("I-01/I-02: GroupAdd rejects an existing id and accepts a new id", () => {
    const factory = matrixFactory();
    expect(groupIntegrityError(
      { type: "GroupAdd", machineId: "minecraft:chest_0", group: { id: itemGroup, slots: [chest(9)] } }, factory,
    )).toContain("group id already exists");
    expect(groupIntegrityError(
      { type: "GroupAdd", machineId: "minecraft:chest_0", group: { id: "minecraft:chest_0:new", slots: [chest(9)] } }, factory,
    )).toBeNull();
  });

  it("I-03/I-05/I-06: multiple owners are rejected for GroupEdit and GroupDel", () => {
    const factory = matrixFactory();
    fixtureAt(factory.machines, "empty:m3").groups.push(itemGroup);
    expect(groupIntegrityError(
      { type: "GroupEdit", groupId: itemGroup, edits: { nickname: "x" } }, factory,
    )).toContain("exactly one owner");
    expect(groupIntegrityError(
      { type: "GroupDel", groupId: itemGroup }, factory,
    )).toContain("exactly one owner");
  });

  it("I-04: duplicate group ids inside machine.groups are rejected", () => {
    const factory = matrixFactory();
    fixtureAt(factory.machines, "minecraft:chest_0").groups.push(itemGroup);
    expect(groupIntegrityError(
      { type: "GroupEdit", groupId: itemGroup, edits: { nickname: "x" } }, factory,
    )).toContain("lists group twice");
  });

  it("P-01/P-02: PipeAdd rejects missing endpoints", () => {
    expect(groupIntegrityError(
      { type: "PipeAdd", pipe: { id: "p3", from: "missing", to: itemGroup } }, matrixFactory(),
    )).toContain("from group not found");
    expect(groupIntegrityError(
      { type: "PipeAdd", pipe: { id: "p3", from: itemGroup, to: "missing" } }, matrixFactory(),
    )).toContain("to group not found");
  });

  it("P-03: PipeAdd rejects Item/Fluid mixing", () => {
    expect(groupIntegrityError(
      { type: "PipeAdd", pipe: { id: "p3", from: itemGroup, to: fluidGroup } }, matrixFactory(),
    )).toContain("same fluid type");
  });

  it("P-04/P-05: PipeAdd rejects duplicate ids and accepts compatible endpoints", () => {
    const factory = matrixFactory();
    expect(groupIntegrityError(
      { type: "PipeAdd", pipe: { id: "pipe:1", from: itemGroup, to: secondGroup } }, factory,
    )).toContain("pipe id already exists");
    expect(groupIntegrityError(
      { type: "PipeAdd", pipe: { id: "pipe:3", from: itemGroup, to: secondGroup } }, factory,
    )).toBeNull();
    expect(groupIntegrityError(
      { type: "PipeAdd", pipe: { id: "pipe:3", from: itemGroup, to: itemGroup } }, factory,
    )).toBeNull();
  });

  it("A-01/A-05: MachineAdd and PeriphAdd reject existing ids", () => {
    const factory = matrixFactory();
    expect(groupIntegrityError(
      { type: "MachineAdd", machine: { id: "minecraft:chest_0", groups: [] } }, factory,
    )).toContain("machine id already exists");
    expect(groupIntegrityError(
      { type: "PeriphAdd", periphId: "minecraft:chest_0" }, factory,
    )).toContain("machine id already exists");
    expect(groupIntegrityError(
      { type: "PeriphAdd", periphId: "minecraft:chest_9" }, factory,
    )).toBeNull();
  });

  it("M-01/M-02/M-03/M-04: MachineAdd group reference semantics", () => {
    const factory = matrixFactory();
    expect(groupIntegrityError(
      { type: "MachineAdd", machine: { id: "m4", groups: ["missing"] } }, factory,
    )).toContain("references missing group");
    expect(groupIntegrityError(
      { type: "MachineAdd", machine: { id: "m4", groups: [itemGroup] } }, factory,
    )).toContain("already owned by");
    expect(groupIntegrityError(
      { type: "MachineAdd", machine: { id: "m4", groups: ["unowned:g4", "unowned:g4"] } }, factory,
    )).toContain("lists group twice");
    expect(groupIntegrityError(
      { type: "MachineAdd", machine: { id: "m4", groups: [] } }, factory,
    )).toBeNull();
    expect(groupIntegrityError(
      { type: "MachineAdd", machine: { id: "m4", groups: ["unowned:g4"] } }, factory,
    )).toBeNull();
  });

  it("D-01/D-02: MachineDel rejects non-empty groups and accepts an empty machine", () => {
    const factory = matrixFactory();
    expect(groupIntegrityError(
      { type: "MachineDel", machineId: "minecraft:chest_0" }, factory,
    )).toContain("still owns groups");
    expect(groupIntegrityError(
      { type: "MachineDel", machineId: "empty:m3" }, factory,
    )).toBeNull();
  });

  it("T-01/T-02/T-03: rejected requests do not save and do not block later work", () => {
    const cc = new FakeCc({ factory: matrixFactory() });
    const before = structuredClone(cc.factory);

    send(cc, { type: "PipeAdd", reqId: "bad", pipe: { id: "p3", from: "missing", to: itemGroup } });
    expect(cc.lastSent?.ok).toBe(false);
    expect(cc.saveCount).toBe(0);
    expect(cc.factory).toEqual(before);

    sendBatch(cc, [
      { type: "PipeAdd", reqId: "c1", pipe: { id: "p3", from: itemGroup, to: secondGroup } },
      { type: "PipeAdd", reqId: "c2", pipe: { id: "p3", from: itemGroup, to: secondGroup } },
    ]);
    expect(cc.lastSent?.ok).toBe(false);
    expect(cc.saveCount).toBe(0);
    expect(cc.factory).toEqual(before);

    send(cc, { type: "PipeAdd", reqId: "good", pipe: { id: "p4", from: itemGroup, to: secondGroup } });
    expect(cc.lastSent?.ok).toBe(true);
    expect(cc.saveCount).toBe(1);
    expect(cc.factory.pipes.p4).toBeDefined();
  });

  it("merge batch remains valid", () => {
    const cc = new FakeCc({ factory: matrixFactory() });
    sendBatch(cc, [
      {
        type: "GroupEdit", reqId: "c1", groupId: itemGroup,
        edits: { slots: [chest(1), chest(2), chest(3)] },
      },
      { type: "GroupDel", reqId: "c2", groupId: secondGroup },
    ]);
    expect(cc.lastSent?.ok).toBe(true);
    expect(cc.saveCount).toBe(1);
    expect(fixtureAt(cc.factory.groups, itemGroup).slots).toHaveLength(3);
    expect(cc.factory.groups[secondGroup]).toBeUndefined();
  });
});

describe("M6.2.2.4.2 PeriphAdd / PeriphDel integrity", () => {
  const send = (cc: FakeCc, request: object): void => {
    cc.receive(request as unknown as WireMessage);
  };

  function conflictFactory(): Factory {
    const factory = emptyFactory();
    factory.machines.m1 = { id: "m1", groups: ["c9:g1"] };
    factory.groups["c9:g1"] = { id: "c9:g1", slots: [{ periphId: "old", slot: 1 }] };
    return factory;
  }

  function periphDelFactory(): Factory {
    const factory = emptyFactory();
    factory.machines.m1 = { id: "m1", groups: ["g1"] };
    factory.groups.g1 = {
      id: "g1",
      slots: [{ periphId: "c1", slot: 1 }, { periphId: "c2", slot: 2 }],
    };
    factory.missing.c1 = true;
    return factory;
  }

  it("PA-01/PA-02: derived Machine or Group id conflict is rejected", () => {
    const machineConflict = new FakeCc({
      factory: { ...emptyFactory(), machines: { c9: { id: "c9", groups: [] } } },
      inventories: { c9: 1 },
    });
    send(machineConflict, { type: "PeriphAdd", reqId: "pa1", periphId: "c9" });
    expect(machineConflict.lastSent?.ok).toBe(false);
    expect(String(machineConflict.lastSent?.message)).toContain("machine id already exists");

    const groupConflict = new FakeCc({ factory: conflictFactory(), inventories: { c9: 1 } });
    const before = structuredClone(groupConflict.factory);
    send(groupConflict, { type: "PeriphAdd", reqId: "pa2", periphId: "c9" });
    expect(groupConflict.lastSent?.ok).toBe(false);
    expect(String(groupConflict.lastSent?.message)).toContain("overwrite group id: c9:g1");
    expect(groupConflict.saveCount).toBe(0);
    expect(groupConflict.factory).toEqual(before);
    expect(fixtureAt(groupConflict.factory.groups, "c9:g1").slots).toEqual([{ periphId: "old", slot: 1 }]);
  });

  it("PA-03: a later generated Group conflict rejects the whole request", () => {
    const factory = emptyFactory();
    factory.machines.m1 = { id: "m1", groups: ["shared:g"] };
    factory.groups["shared:g"] = { id: "shared:g", slots: [{ periphId: "old", slot: 1 }] };
    const cc = new FakeCc({ factory, groupPlans: { c9: ["c9:g1", "shared:g"] } });

    send(cc, { type: "PeriphAdd", reqId: "pa3", periphId: "c9" });
    expect(cc.lastSent?.ok).toBe(false);
    expect(cc.saveCount).toBe(0);
    expect(cc.factory.groups["c9:g1"]).toBeUndefined();
    expect(fixtureAt(cc.factory.groups, "shared:g").slots).toEqual([{ periphId: "old", slot: 1 }]);
  });

  it("PA-04: all generated Group ids free is accepted", () => {
    const cc = new FakeCc({ factory: emptyFactory(), groupPlans: { c9: ["c9:g1", "c9:g2"] } });
    send(cc, { type: "PeriphAdd", reqId: "pa4", periphId: "c9" });
    expect(cc.lastSent?.ok).toBe(true);
    expect(cc.saveCount).toBe(1);
    expect(fixtureAt(cc.factory.machines, "c9").groups).toEqual(["c9:g1", "c9:g2"]);
  });

  it("PA-05: two PeriphAdd in one batch sharing a Group id are rejected", () => {
    const cc = new FakeCc({
      factory: emptyFactory(),
      groupPlans: { c9: ["shared:g"], c10: ["shared:g"] },
    });
    sendBatch(cc, [
      { type: "PeriphAdd", reqId: "c1", periphId: "c9" },
      { type: "PeriphAdd", reqId: "c2", periphId: "c10" },
    ]);
    expect(cc.lastSent?.ok).toBe(false);
    expect(String(cc.lastSent?.message)).toContain("overwrite group id: shared:g");
    expect(cc.saveCount).toBe(0);
    expect(cc.factory.machines.c9).toBeUndefined();
    expect(cc.factory.machines.c10).toBeUndefined();
  });

  it("PA-06: a rejected PeriphAdd does not block a later valid one", () => {
    const cc = new FakeCc({ factory: conflictFactory(), inventories: { c9: 1, c10: 1 } });
    send(cc, { type: "PeriphAdd", reqId: "bad", periphId: "c9" });
    expect(cc.lastSent?.ok).toBe(false);
    send(cc, { type: "PeriphAdd", reqId: "good", periphId: "c10" });
    expect(cc.lastSent?.ok).toBe(true);
    expect(cc.saveCount).toBe(1);
    expect(cc.factory.machines.c10).toBeDefined();
  });

  it("PA-07: single and batch report the same conflict", () => {
    const single = new FakeCc({ factory: conflictFactory(), inventories: { c9: 1 } });
    send(single, { type: "PeriphAdd", reqId: "pa7a", periphId: "c9" });
    const batch = new FakeCc({ factory: conflictFactory(), inventories: { c9: 1 } });
    sendBatch(batch, [{ type: "PeriphAdd", reqId: "pa7b", periphId: "c9" }]);

    expect(single.lastSent?.ok).toBe(false);
    expect(batch.lastSent?.ok).toBe(false);
    expect(String(batch.lastSent?.message)).toContain("request 1 (PeriphAdd)");
    expect(String(batch.lastSent?.message)).toContain(String(single.lastSent?.message));
  });

  it("PD-01: normal deletion keeps remaining slots and saves", () => {
    const cc = new FakeCc({ factory: periphDelFactory() });
    send(cc, { type: "PeriphDel", reqId: "pd1", periphId: "c1" });
    expect(cc.lastSent?.ok).toBe(true);
    expect(cc.saveCount).toBe(1);
    expect(fixtureAt(cc.factory.groups, "g1").slots).toEqual([{ periphId: "c2", slot: 2 }]);
    expect(cc.factory.missing.c1).toBeUndefined();
  });

  it("PD-02: deleting the last slot cascades Group, Pipe and Machine", () => {
    const factory = emptyFactory();
    factory.machines.m1 = { id: "m1", groups: ["g1"] };
    factory.groups.g1 = { id: "g1", slots: [{ periphId: "c1", slot: 1 }] };
    factory.pipes.p1 = { id: "p1", from: "g1", to: "g1" };
    const cc = new FakeCc({ factory });

    send(cc, { type: "PeriphDel", reqId: "pd2", periphId: "c1" });
    expect(cc.lastSent?.ok).toBe(true);
    expect(cc.factory.groups.g1).toBeUndefined();
    expect(cc.factory.pipes.p1).toBeUndefined();
    expect(cc.factory.machines.m1).toBeUndefined();
  });

  it("PD-03/PD-04: multiple owners or duplicate machine.groups are rejected", () => {
    const multi = new FakeCc({ factory: periphDelFactory() });
    multi.factory.machines.m2 = { id: "m2", groups: ["g1"] };
    send(multi, { type: "PeriphDel", reqId: "pd3", periphId: "c1" });
    expect(multi.lastSent?.ok).toBe(false);
    expect(String(multi.lastSent?.message)).toContain("exactly one owner");

    const duplicate = new FakeCc({ factory: periphDelFactory() });
    fixtureAt(duplicate.factory.machines, "m1").groups = ["g1", "g1"];
    send(duplicate, { type: "PeriphDel", reqId: "pd4", periphId: "c1" });
    expect(duplicate.lastSent?.ok).toBe(false);
    expect(String(duplicate.lastSent?.message)).toContain("lists group twice");
  });

  it("PD-05/PD-06: retained Pipe with a bad endpoint or mixed type is rejected", () => {
    const dangling = new FakeCc({ factory: periphDelFactory() });
    dangling.factory.pipes.pBad = { id: "pBad", from: "g1", to: "missing" };
    send(dangling, { type: "PeriphDel", reqId: "pd5", periphId: "c1" });
    expect(dangling.lastSent?.ok).toBe(false);
    expect(String(dangling.lastSent?.message)).toContain("to group not found");

    const mixed = new FakeCc({ factory: periphDelFactory() });
    mixed.factory.groups.g2 = { id: "g2", fluid: true, slots: [{ periphId: "tank" }] };
    fixtureAt(mixed.factory.machines, "m1").groups.push("g2");
    mixed.factory.pipes.pBad = { id: "pBad", from: "g1", to: "g2" };
    send(mixed, { type: "PeriphDel", reqId: "pd6", periphId: "c1" });
    expect(mixed.lastSent?.ok).toBe(false);
    expect(String(mixed.lastSent?.message)).toContain("same fluid type");
  });

  it("PD-07: duplicate slots left by deletion are rejected", () => {
    const cc = new FakeCc({ factory: periphDelFactory() });
    fixtureAt(cc.factory.groups, "g1").slots = [
      { periphId: "c1", slot: 1 },
      { periphId: "c2", slot: 2 },
      { periphId: "c2", slot: 2 },
    ];
    send(cc, { type: "PeriphDel", reqId: "pd7", periphId: "c1" });
    expect(cc.lastSent?.ok).toBe(false);
    expect(String(cc.lastSent?.message)).toContain("referenced by both");
  });

  it("PD-09: untouched historical dirty data is not scanned or repaired", () => {
    const cc = new FakeCc({ factory: periphDelFactory() });
    cc.factory.machines.mX = { id: "mX", groups: ["gone"] };
    send(cc, { type: "PeriphDel", reqId: "pd9", periphId: "c1" });
    expect(cc.lastSent?.ok).toBe(true);
    expect(cc.saveCount).toBe(1);
    expect(cc.factory.machines.mX.groups).toEqual(["gone"]);
  });

  it("PD-10: single and batch report the same reference error", () => {
    const single = new FakeCc({ factory: periphDelFactory() });
    single.factory.pipes.pBad = { id: "pBad", from: "g1", to: "missing" };
    send(single, { type: "PeriphDel", reqId: "pd10a", periphId: "c1" });

    const batch = new FakeCc({ factory: periphDelFactory() });
    batch.factory.pipes.pBad = { id: "pBad", from: "g1", to: "missing" };
    sendBatch(batch, [{ type: "PeriphDel", reqId: "pd10b", periphId: "c1" }]);

    expect(single.lastSent?.ok).toBe(false);
    expect(batch.lastSent?.ok).toBe(false);
    expect(batch.lastSent?.message).toBe(single.lastSent?.message);
  });

  it("PD-11/PD-12: batch PeriphDel accepts complete state and rejects incomplete state", () => {
    const complete = new FakeCc({ factory: periphDelFactory() });
    sendBatch(complete, [{ type: "PeriphDel", reqId: "c1", periphId: "c1" }]);
    expect(complete.lastSent?.ok).toBe(true);
    expect(complete.saveCount).toBe(1);

    const incomplete = new FakeCc({ factory: periphDelFactory() });
    incomplete.factory.pipes.pBad = { id: "pBad", from: "g1", to: "missing" };
    sendBatch(incomplete, [{ type: "PeriphDel", reqId: "c1", periphId: "c1" }]);
    expect(incomplete.lastSent?.ok).toBe(false);
    expect(incomplete.saveCount).toBe(0);
  });
});
