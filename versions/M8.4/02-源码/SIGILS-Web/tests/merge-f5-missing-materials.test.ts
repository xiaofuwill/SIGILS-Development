import { fixtureAt } from "./support/fixture";
import { describe, expect, it } from "vitest";
import type { Factory } from "../packages/factory-model/src/index";
import {
  cloneFactory,
  deriveExpectedAfter,
  planMachineMerge,
  reconcileMachineMerge,
} from "../apps/web/src/mergeReconcile";

/**
 * F5（RFC v3.3 §6.3.7 / 附录 A A-13）：核实材料缺失或推导不可得时必须
 * unresolved，绝不能 success / not_applied。夹具与 tests/merge-reconcile-g2.test.ts 相同。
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

const request = { sourceMachineId: "s1", targetMachineId: "t1" };

/** E1 before：BASE 去掉 s1:g2。 */
function e1Before(): Factory {
  const before = baseFactory();
  fixtureAt(before.machines, "s1").groups.splice(1, 1);
  delete before.groups["s1:g2"];
  return before;
}

/** E1 合并后的真实当前快照（模拟 CC 已提交）。 */
function e1Merged(): Factory {
  const before = e1Before();
  const planned = planMachineMerge(before, request.sourceMachineId, request.targetMachineId);
  if (!planned.ok) throw new Error(planned.reason);
  const expected = deriveExpectedAfter(before, planned.plan);
  const now = structuredClone(before);
  now.machines["t1"] = structuredClone(expected.targetMachine);
  for (const [groupId, group] of Object.entries(expected.hostGroups)) {
    now.groups[groupId] = structuredClone(group);
  }
  for (const groupId of expected.deletedGroups) delete now.groups[groupId];
  delete now.machines["s1"];
  return now;
}

describe("F5 核实材料缺失（RFC §6.3.7 门槛 A/B）", () => {
  it("before 缺失时 unresolved：即使当前状态恰好等于合并终态", () => {
    const result = reconcileMachineMerge(undefined, request, e1Merged());
    expect(result.outcome).toBe("unresolved");
    expect(result.reason).toContain("缺少可信 before");
    expect(result.outcome).not.toBe("success");
    expect(result.outcome).not.toBe("not_applied");
  });

  it("before 不可信（缺少组记录，推导不可得）时 unresolved，不得判成功", () => {
    const broken = e1Before();
    delete broken.groups["s1:g1"];
    const result = reconcileMachineMerge(broken, request, e1Merged());
    expect(result.outcome).toBe("unresolved");
    expect(result.reason).toContain("不相容");
    expect(result.outcome).not.toBe("success");
  });

  it("推导不可得时即使当前状态与 before 相同，也不得判 not_applied", () => {
    const broken = e1Before();
    delete broken.groups["s1:g1"];
    const result = reconcileMachineMerge(broken, request, cloneFactory(broken));
    expect(result.outcome).toBe("unresolved");
    expect(result.outcome).not.toBe("not_applied");
  });

  it("对照：可信 before + 合并终态仍判 success（证明上面的 unresolved 是材料门槛而非一律拒绝）", () => {
    const result = reconcileMachineMerge(e1Before(), request, e1Merged());
    expect(result.outcome).toBe("success");
  });
});
