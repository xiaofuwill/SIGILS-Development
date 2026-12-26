import { fixtureAt } from "./support/fixture";
import { describe, expect, it } from "vitest";
import type { Factory } from "../packages/factory-model/src/index";
import {
  classifyMergeOutcome,
  cloneFactory,
  deriveExpectedAfter,
  planMachineMerge,
} from "../apps/web/src/mergeReconcile";

/**
 * E8/E9 verbatim fixtures from 附录A-测试规格-E1-E10.md A-10/A-11.
 * Each case also carries the specification's simplified "control stub"
 * (length/quantity-and-endpoints only) to show it would wrongly accept the
 * tampered terminal state; the stub is test-local and is NOT production code.
 */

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

/** E1 起始夹具：source machine 只含 s1:g1（pure FOLDED，无转移）。 */
function e1Before(): Factory {
  const before = baseFactory();
  before.machines.s1 = { ...fixtureAt(before.machines, "s1"), groups: ["s1:g1"] };
  delete before.groups["s1:g2"];
  return before;
}

const request = { sourceMachineId: "s1", targetMachineId: "t1" };

function expectedFor(before: Factory) {
  const planned = planMachineMerge(before, request.sourceMachineId, request.targetMachineId);
  if (!planned.ok) throw new Error(planned.reason);
  return deriveExpectedAfter(before, planned.plan);
}

function mergedNow(before: Factory, expected: ReturnType<typeof expectedFor>): Factory {
  const now = cloneFactory(before);
  delete now.machines.s1;
  now.machines.t1 = { ...fixtureAt(now.machines, "t1"), groups: [...expected.targetMachine.groups] };
  now.groups["t1:g1"] = { ...fixtureAt(expected.hostGroups, "t1:g1") };
  for (const groupId of expected.deletedGroups) delete now.groups[groupId];
  return now;
}

/** 附录 A A-10 对照基桩：只比较 expected 与终态的 slots 数量。 */
function naiveSlotsLengthEqual(expected: ReturnType<typeof expectedFor>, now: Factory, hostGroupId: string): boolean {
  const expectedLength = expected.hostGroups[hostGroupId]?.slots.length ?? -1;
  const actualLength = now.groups[hostGroupId]?.slots.length ?? -2;
  return expectedLength === actualLength;
}

/** 附录 A A-11 对照基桩：只比较 expected 与终态的 pipe 数量与端点。 */
function naivePipeEndpointsEqual(expected: ReturnType<typeof expectedFor>, now: Factory): boolean {
  const expectedIds = Object.keys(expected.pipes).sort();
  const nowIds = Object.keys(now.pipes).sort();
  if (expectedIds.join("|") !== nowIds.join("|")) return false;
  return expectedIds.every((id) => expected.pipes[id]?.from === now.pipes[id]?.from && expected.pipes[id]?.to === now.pipes[id]?.to);
}

describe("E8 slots 顺序错误（逐字夹具）", () => {
  it("长度相等基桩会判 success，正式判据判 unresolved", () => {
    const before = e1Before();
    const expected = expectedFor(before);
    const now = mergedNow(before, expected);
    fixtureAt(now.groups, "t1:g1").slots = [
      { periphId: "chest_9", slot: 1 },
      { periphId: "chest_1", slot: 2 },
      { periphId: "chest_1", slot: 1 },
    ];

    expect(naiveSlotsLengthEqual(expected, now, "t1:g1")).toBe(true);
    expect(classifyMergeOutcome(before, request, now, expected).outcome).toBe("unresolved");
  });
});

describe("E9 Pipe 内容变化（逐字夹具）", () => {
  it("数量与端点相同基桩会判 success，正式判据判 unresolved", () => {
    const before = e1Before();
    const expected = expectedFor(before);
    const now = mergedNow(before, expected);
    now.pipes.p1 = { ...fixtureAt(now.pipes, "p1"), nickname: "feed2" };

    expect(naivePipeEndpointsEqual(expected, now)).toBe(true);
    expect(classifyMergeOutcome(before, request, now, expected).outcome).toBe("unresolved");
  });
});
