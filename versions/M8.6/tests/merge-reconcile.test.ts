import { fixtureAt } from "./support/fixture";
import { describe, expect, it } from "vitest";
import type { Factory } from "../packages/factory-model/src/index";
import {
  classifyMergeOutcome,
  cloneFactory,
  deriveExpectedAfter,
  planMachineMerge,
  reconcileMachineMerge,
  trimNickname,
  validateExpectedAfter,
} from "../apps/web/src/mergeReconcile";

/** RFC v3.3 附录 A 的 BASE 夹具，与 CC tests/machineMerge.test.lua 的向量对应。 */
function baseFactory(): Factory {
  return {
    machines: {
      s1: { id: "s1", groups: ["s1:g1", "s1:g2"], nickname: "S1", x: 100, y: 100 },
      t1: { id: "t1", groups: ["t1:g1"], nickname: "T1", x: 300, y: 100 },
      ext: { id: "ext", groups: ["ext:g1"], nickname: "Ext", x: 500, y: 100 },
    },
    groups: {
      "s1:g1": { id: "s1:g1", nickname: " Inventory ", slots: [{ periphId: "chest_1", slot: 1 }, { periphId: "chest_1", slot: 2 }] },
      "s1:g2": { id: "s1:g2", nickname: "", slots: [{ periphId: "chest_1", slot: 3 }] },
      "t1:g1": { id: "t1:g1", nickname: "Inventory", slots: [{ periphId: "chest_9", slot: 1 }] },
      "ext:g1": { id: "ext:g1", nickname: "Sink", slots: [{ periphId: "barrel_2", slot: 1 }] },
    },
    pipes: { p1: { id: "p1", from: "t1:g1", to: "ext:g1" } },
    missing: {},
    available: { chest_1: true, chest_9: true, barrel_2: true },
  };
}

const request = { sourceMachineId: "s1", targetMachineId: "t1" };

describe("trimNickname (RFC 6.3.6)", () => {
  it("deletes only the six ASCII whitespace bytes", () => {
    expect(trimNickname("  Inventory \t")).toBe("Inventory");
    expect(trimNickname("\t\n\v\f\r x \r")).toBe("x");
  });
  it("keeps U+3000 and U+00A0 so they still participate in matching", () => {
    expect(trimNickname("\u3000Inventory")).toBe("\u3000Inventory");
    expect(trimNickname("\u00A0Inventory")).toBe("\u00A0Inventory");
  });
  it("keeps inner spaces", () => {
    expect(trimNickname(" Storage Room ")).toBe("Storage Room");
  });
});

describe("planMachineMerge", () => {
  it("E1: ' Inventory ' folds into 'Inventory'", () => {
    const plan = planMachineMerge(baseFactory(), "s1", "t1");
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.plan.entries).toEqual([
      { groupId: "s1:g1", disposition: "FOLDED", hostGroupId: "t1:g1" },
      { groupId: "s1:g2", disposition: "TRANSFERRED" },
    ]);
    expect(plan.plan.mergedGroups).toEqual(["t1:g1", "s1:g2"]);
    expect(plan.plan.hostSlots["t1:g1"]).toEqual([
      { periphId: "chest_9", slot: 1 },
      { periphId: "chest_1", slot: 1 },
      { periphId: "chest_1", slot: 2 },
    ]);
    expect(plan.plan.deletedGroups).toEqual(["s1:g1"]);
  });

  it("E2: two incoming groups fold into the same host in source order", () => {
    const factory = baseFactory();
    fixtureAt(factory.groups, "s1:g2").nickname = "Inventory";
    const plan = planMachineMerge(factory, "s1", "t1");
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.plan.mergedGroups).toEqual(["t1:g1"]);
    expect(fixtureAt(plan.plan.hostSlots, "t1:g1").map(slot => slot.periphId + "#" + slot.slot))
      .toEqual(["chest_9#1", "chest_1#1", "chest_1#2", "chest_1#3"]);
    expect(plan.plan.deletedGroups).toEqual(["s1:g1", "s1:g2"]);
  });

  it("E3: an incoming group with pipes is TRANSFERRED even if nicknames match", () => {
    const factory = baseFactory();
    factory.pipes.p2 = { id: "p2", from: "s1:g1", to: "ext:g1" };
    const plan = planMachineMerge(factory, "s1", "t1");
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.plan.entries.map(entry => entry.disposition)).toEqual(["TRANSFERRED", "TRANSFERRED"]);
    expect(plan.plan.mergedGroups).toEqual(["t1:g1", "s1:g1", "s1:g2"]);
  });

  it("E5: a pipe pointing into the host does not block folding", () => {
    const factory = baseFactory();
    factory.pipes.p1 = { id: "p1", from: "ext:g1", to: "t1:g1" };
    const plan = planMachineMerge(factory, "s1", "t1");
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(fixtureAt(plan.plan.entries, 0).disposition).toBe("FOLDED");
  });

  it("a blank host nickname never hosts a folded group", () => {
    const factory = baseFactory();
    fixtureAt(factory.groups, "t1:g1").nickname = " ";
    const plan = planMachineMerge(factory, "s1", "t1");
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.plan.entries.map(entry => entry.disposition)).toEqual(["TRANSFERRED", "TRANSFERRED"]);
  });

  it("rejects a slotKey conflict instead of deriving expectedAfter (E7b target spec)", () => {
    const factory = baseFactory();
    fixtureAt(factory.groups, "t1:g1").slots = [{ periphId: "chest_1", slot: 1 }];
    const plan = planMachineMerge(factory, "s1", "t1");
    expect(plan.ok).toBe(false);
    if (plan.ok) return;
    expect(plan.reason).toContain("conflicts with a slot in group");
  });
});

describe("deriveExpectedAfter + self-check", () => {
  it("passes the five 6.3.5 checks for E1", () => {
    const before = baseFactory();
    const plan = planMachineMerge(before, "s1", "t1");
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const expected = deriveExpectedAfter(before, plan.plan);
    expect(validateExpectedAfter(before, request, expected)).toEqual([]);
    expect(expected.sources).toBeNull();
    expect(expected.targetMachine.groups).toEqual(["t1:g1", "s1:g2"]);
    expect(expected.transferredGroups["s1:g2"]).toEqual(before.groups["s1:g2"]);
    expect(fixtureAt(expected.hostGroups, "t1:g1").slots).toEqual(fixtureAt(plan.plan.hostSlots, "t1:g1"));
    expect(expected.deletedGroups).toEqual(["s1:g1"]);
    expect(Object.keys(expected.pipes)).toEqual(["p1"]);
    expect(expected.missing).toEqual({});
    expect(expected.available).toEqual(before.available);
  });

  it("detects a self-inconsistent expectedAfter", () => {
    const before = baseFactory();
    const plan = planMachineMerge(before, "s1", "t1");
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const expected = deriveExpectedAfter(before, plan.plan);
    expected.targetMachine.groups.push("ghost");
    expect(validateExpectedAfter(before, request, expected).length).toBeGreaterThan(0);
  });
});

describe("classifyMergeOutcome", () => {
  function mergedNow(before: Factory) {
    const planned = planMachineMerge(before, "s1", "t1");
    expect(planned.ok).toBe(true);
    if (!planned.ok) throw new Error(planned.reason);
    const now = cloneFactory(before);
    delete now.machines.s1;
    fixtureAt(now.machines, "t1").groups = ["t1:g1", "s1:g2"];
    fixtureAt(now.groups, "t1:g1").slots = fixtureAt(planned.plan.hostSlots, "t1:g1");
    delete now.groups["s1:g1"];
    return { now, expected: deriveExpectedAfter(before, planned.plan) };
  }

  it("E1: success only when all success conditions hold", () => {
    const before = baseFactory();
    const { now, expected } = mergedNow(before);
    expect(classifyMergeOutcome(before, request, now, expected).outcome).toBe("success");
  });

  it("E1: a resurrected FOLDED group is unresolved, never success", () => {
    const before = baseFactory();
    const { now, expected } = mergedNow(before);
    now.groups["s1:g1"] = fixtureAt(before.groups, "s1:g1");
    fixtureAt(now.machines, "ext").groups.push("s1:g1");
    expect(classifyMergeOutcome(before, request, now, expected).outcome).toBe("unresolved");
  });

  it("E1: untouched factory is not_applied", () => {
    const before = baseFactory();
    const planned = planMachineMerge(before, "s1", "t1");
    expect(planned.ok).toBe(true);
    if (!planned.ok) return;
    const expected = deriveExpectedAfter(before, planned.plan);
    expect(classifyMergeOutcome(before, request, cloneFactory(before), expected).outcome).toBe("not_applied");
  });

  it("an unrelated simultaneous edit is still not_applied (scope is the affected subset)", () => {
    const before = baseFactory();
    const planned = planMachineMerge(before, "s1", "t1");
    expect(planned.ok).toBe(true);
    if (!planned.ok) return;
    const expected = deriveExpectedAfter(before, planned.plan);
    const now = cloneFactory(before);
    fixtureAt(now.groups, "ext:g1").nickname = "Other";
    expect(classifyMergeOutcome(before, request, now, expected).outcome).toBe("not_applied");
  });

  it("an edit inside the affected subset is unresolved", () => {
    const before = baseFactory();
    const planned = planMachineMerge(before, "s1", "t1");
    expect(planned.ok).toBe(true);
    if (!planned.ok) return;
    const expected = deriveExpectedAfter(before, planned.plan);
    const now = cloneFactory(before);
    fixtureAt(now.groups, "s1:g2").nickname = "Changed on the game";
    expect(classifyMergeOutcome(before, request, now, expected).outcome).toBe("unresolved");
  });

  it("a successful merge plus a peripheral change is never success", () => {
    const before = baseFactory();
    const { now, expected } = mergedNow(before);
    now.available.chest_new = true;
    expect(classifyMergeOutcome(before, request, now, expected).outcome).toBe("unresolved");
  });

  it("reconcileMachineMerge returns unresolved for request/before mismatch", () => {
    const before = baseFactory();
    const result = reconcileMachineMerge(before, { sourceMachineId: "s1", targetMachineId: "s1" }, cloneFactory(before));
    expect(result.outcome).toBe("unresolved");
    expect(result.reason).toContain("before 与请求不相容");
    expect(result.expectedAfter).toBeUndefined();
  });
});
