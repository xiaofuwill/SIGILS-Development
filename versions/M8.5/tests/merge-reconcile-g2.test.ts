import { fixtureAt } from "./support/fixture";
import { describe, expect, it } from "vitest";
import type { Factory } from "../packages/factory-model/src/index";
import {
  classifyMergeOutcome,
  cloneFactory,
  deriveExpectedAfter,
  factoryIntegrityIssues,
  planMachineMerge,
  reconcileMachineMerge,
  validateExpectedAfter,
} from "../apps/web/src/mergeReconcile";

/** 与 tests/merge-reconcile.test.ts 相同的 BASE 夹具（RFC v3.3 附录 A）。 */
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

function expectedFor(before: Factory) {
  const planned = planMachineMerge(before, request.sourceMachineId, request.targetMachineId);
  if (!planned.ok) throw new Error(planned.reason);
  return deriveExpectedAfter(before, planned.plan);
}

/** E1 合并成功后的真实终态。 */
function mergedNow(before: Factory): Factory {
  const expected = expectedFor(before);
  const now = cloneFactory(before);
  delete now.machines.s1;
  now.machines.t1 = { ...fixtureAt(now.machines, "t1"), groups: [...expected.targetMachine.groups] };
  now.groups["t1:g1"] = { ...fixtureAt(expected.hostGroups, "t1:g1") };
  for (const groupId of expected.deletedGroups) delete now.groups[groupId];
  return now;
}

function snapshot(factory: Factory): string {
  return JSON.stringify(factory);
}

describe("G2 deepEqual 语义（经 classify 可观测）", () => {
  it("对象键序无关：机器/字段插入顺序打乱仍可 success", () => {
    const before = baseFactory();
    const expected = expectedFor(before);
    const now = mergedNow(before);

    // 反转 machines/groups 的键插入顺序，并反转 t1 字段顺序。
    const reversedMachines: Factory["machines"] = {};
    for (const [id, machine] of Object.entries(now.machines).reverse()) reversedMachines[id] = machine;
    now.machines = reversedMachines;
    const reversedGroups: Factory["groups"] = {};
    for (const [id, group] of Object.entries(now.groups).reverse()) reversedGroups[id] = group;
    now.groups = reversedGroups;
    const t1 = now.machines.t1 as unknown as Record<string, unknown>;
    const entries = Object.entries(t1).reverse();
    for (const key of Object.keys(t1)) delete t1[key];
    for (const [key, value] of entries) t1[key] = value;

    expect(classifyMergeOutcome(before, request, now, expected).outcome).toBe("success");
  });

  it("数组顺序敏感：targetMachine.groups 顺序颠倒即 unresolved", () => {
    const before = baseFactory();
    const expected = expectedFor(before);
    const now = mergedNow(before);
    fixtureAt(now.machines, "t1").groups.reverse();
    expect(factoryIntegrityIssues(now)).toEqual([]);
    expect(classifyMergeOutcome(before, request, now, expected).outcome).toBe("unresolved");
  });

  it("缺省 vs 显式 undefined 有区别：显式 filter: undefined 使 pipes 不再相等", () => {
    const before = baseFactory();
    const expected = expectedFor(before);
    const now = mergedNow(before);
    (now.pipes.p1 as unknown as Record<string, unknown>).filter = undefined;
    expect(classifyMergeOutcome(before, request, now, expected).outcome).toBe("unresolved");
  });

  it("输入不变性：classify/reconcile 不修改 before 与 now", () => {
    const before = baseFactory();
    const now = mergedNow(before);
    const beforeSnapshot = snapshot(before);
    const nowSnapshot = snapshot(now);
    expect(reconcileMachineMerge(before, request, now).outcome).toBe("success");
    expect(snapshot(before)).toBe(beforeSnapshot);
    expect(snapshot(now)).toBe(nowSnapshot);
  });
});

describe("G2 三态负向：不完整/错误终态", () => {
  it("源机器消失但 host slots 错 → unresolved（弱判据会误判 success）", () => {
    const before = baseFactory();
    const expected = expectedFor(before);
    const now = mergedNow(before);
    fixtureAt(now.groups, "t1:g1").slots.pop();
    expect(factoryIntegrityIssues(now)).toEqual([]);
    const naiveSuccess = (snapshotNow: Factory) => snapshotNow.machines.s1 === undefined;
    expect(naiveSuccess(now)).toBe(true);
    expect(classifyMergeOutcome(before, request, now, expected).outcome).toBe("unresolved");
  });

  it("host 的非 slots 字段变化（nickname）→ unresolved", () => {
    const before = baseFactory();
    const expected = expectedFor(before);
    const now = mergedNow(before);
    fixtureAt(now.groups, "t1:g1").nickname = "Inventory (renamed on the game)";
    expect(factoryIntegrityIssues(now)).toEqual([]);
    expect(classifyMergeOutcome(before, request, now, expected).outcome).toBe("unresolved");
  });

  it("转移组自身字段变化 → unresolved", () => {
    const before = baseFactory();
    const expected = expectedFor(before);
    const now = mergedNow(before);
    fixtureAt(now.groups, "s1:g2").nickname = "changed after transfer";
    expect(factoryIntegrityIssues(now)).toEqual([]);
    expect(classifyMergeOutcome(before, request, now, expected).outcome).toBe("unresolved");
  });

  it("转移组 owner 错（在 ext 而非 t1）→ unresolved", () => {
    const before = baseFactory();
    const expected = expectedFor(before);
    const now = mergedNow(before);
    const target = fixtureAt(now.machines, "t1");
    target.groups = target.groups.filter(id => id !== "s1:g2");
    fixtureAt(now.machines, "ext").groups.push("s1:g2");
    expect(factoryIntegrityIssues(now)).toEqual([]);
    expect(classifyMergeOutcome(before, request, now, expected).outcome).toBe("unresolved");
  });

  it("被删除组重新出现且被其它机器引用 → unresolved（不是 success）", () => {
    const before = baseFactory();
    const expected = expectedFor(before);
    const now = mergedNow(before);
    now.groups["s1:g1"] = fixtureAt(cloneFactory(before).groups, "s1:g1");
    fixtureAt(now.machines, "ext").groups.push("s1:g1");
    expect(factoryIntegrityIssues(now)).toEqual([]);
    expect(classifyMergeOutcome(before, request, now, expected).outcome).toBe("unresolved");
  });

  it("Pipe 内容变化（E9）→ unresolved", () => {
    const before = baseFactory();
    const expected = expectedFor(before);
    const now = mergedNow(before);
    fixtureAt(now.pipes, "p1").mode = "spread";
    expect(factoryIntegrityIssues(now)).toEqual([]);
    expect(classifyMergeOutcome(before, request, now, expected).outcome).toBe("unresolved");
  });

  it("missing 外部映射变化 → unresolved", () => {
    const before = baseFactory();
    const expected = expectedFor(before);
    const now = mergedNow(before);
    now.missing.chest_1 = true;
    expect(classifyMergeOutcome(before, request, now, expected).outcome).toBe("unresolved");
  });

  it("derivation/自检失败：不合法 expectedAfter 被 validateExpectedAfter 拒绝", () => {
    const before = baseFactory();
    const expected = expectedFor(before);
    const bad: typeof expected = JSON.parse(JSON.stringify(expected));
    bad.targetMachine.groups.push("ghost");
    expect(validateExpectedAfter(before, request, bad).length).toBeGreaterThan(0);
  });
});

describe("G2 门槛 A/C：before 与当前快照不可用", () => {
  it("before 缺失 → unresolved（门槛 A）", () => {
    expect(classifyMergeOutcome(undefined, request, baseFactory(), expectedFor(baseFactory())).outcome).toBe("unresolved");
    expect(reconcileMachineMerge(null, request, baseFactory()).outcome).toBe("unresolved");
    expect(reconcileMachineMerge(null, request, baseFactory()).reason).toContain("缺少可信 before");
  });

  it("当前快照缺失 → unresolved（门槛 C）", () => {
    const before = baseFactory();
    expect(classifyMergeOutcome(before, request, null, expectedFor(before)).outcome).toBe("unresolved");
    expect(reconcileMachineMerge(before, request, null).reason).toContain("无权威当前快照");
  });

  it("当前快照引用不完整 → unresolved（完整性失败先于三态分支）", () => {
    const before = baseFactory();
    const expected = expectedFor(before);
    const now = cloneFactory(before);
    delete now.groups["s1:g2"];
    expect(factoryIntegrityIssues(now).length).toBeGreaterThan(0);
    const result = classifyMergeOutcome(before, request, now, expected);
    expect(result.outcome).toBe("unresolved");
    expect(result.reason).toContain("当前快照完整性失败");
  });

  it("not_applied 只依赖受影响子集：无效 expectedAfter 也不影响该分支判定", () => {
    const before = baseFactory();
    const expected = expectedFor(before);
    expected.targetMachine.groups.push("ghost");
    const result = classifyMergeOutcome(before, request, cloneFactory(before), expected);
    expect(result.outcome).toBe("not_applied");
  });
});
