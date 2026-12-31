import { fixtureAt } from "./support/fixture";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Factory } from "../packages/factory-model/src/index";
import { cloneFactory, reconcileMachineMerge } from "../apps/web/src/mergeReconcile";
import { FactorySyncGuard } from "../apps/web/src/websocket/syncGuard";
import {
  matchPending,
  readConfirmationEnvelope,
  validateSnapshotCoverage,
  validateSuccessPayload,
  type ConfirmationEnvelope,
} from "../apps/web/src/websocket/responseGuard";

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

/** E1 合并成功后的终态：CC 已提交但响应丢失时，FactoryGet 应返回该状态。 */
function mergedNow(before: Factory): Factory {
  const now = cloneFactory(before);
  delete now.machines.s1;
  fixtureAt(now.machines, "t1").groups = ["t1:g1", "s1:g2"];
  fixtureAt(now.groups, "t1:g1").slots = [
    { periphId: "chest_9", slot: 1 },
    { periphId: "chest_1", slot: 1 },
    { periphId: "chest_1", slot: 2 },
  ];
  delete now.groups["s1:g1"];
  return now;
}

function envelope(reqId: string, respondingTo: string, extra: Record<string, unknown> = {}): ConfirmationEnvelope {
  return { type: "ConfirmationResponse", reqId, respondingTo, ok: true, ...extra };
}

const context = { sessionCode: "session-a", epoch: 7, mutationSeq: 1 };

function assertWritesFrozen(guard: FactorySyncGuard) {
  expect(guard.stale()).toBe(true);
  expect(() => guard.begin("write-after-freeze", { type: "MachineMerge" })).toThrow(/冻结|不可信/);
}

function source(relative: string): string {
  return readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8");
}

describe("G4 响应丢失：提交成功但响应未到达", () => {
  it("mutation 超时 → 结果未知、写入冻结、不自动重试", () => {
    const guard = new FactorySyncGuard();
    expect(guard.begin("mm-1", { type: "MachineMerge" })).toBe("mutation");
    const timedOut = guard.noteTimeout("mm-1");
    expect(timedOut?.kind).toBe("mutation");
    expect(guard.stale()).toBe(true);
    expect(guard.staleReason()).toContain("超时");
    expect(guard.pendingCount()).toBe(0);
    assertWritesFrozen(guard);
  });

  it("迟到的 MachineMerge 响应无法结算或解除 stale", () => {
    const guard = new FactorySyncGuard();
    guard.begin("mm-1", { type: "MachineMerge" });
    guard.noteTimeout("mm-1");
    const late = envelope("mm-1", "MachineMerge", { ok: true, diff: [] });
    const matched = matchPending(undefined, late, context);
    expect(matched.ok).toBe(false);
    if (!matched.ok) expect(matched.reason).toContain("未知 reqId");
    expect(guard.finish("mm-1")).toBeNull();
    expect(guard.stale()).toBe(true);
    assertWritesFrozen(guard);
  });

  it("核实只发 FactoryGet；返回已提交终态 → success 并解除冻结", () => {
    const before = baseFactory();
    const guard = new FactorySyncGuard();
    guard.begin("mm-1", { type: "MachineMerge" });
    guard.noteTimeout("mm-1");

    const verifyType = "FactoryGet";
    const verifyReqId = "fg-1";
    expect(guard.begin(verifyReqId, { type: verifyType })).toBe("read");

    const snapshot = mergedNow(before);
    const response = envelope(verifyReqId, verifyType, { factory: snapshot });
    const read = readConfirmationEnvelope(response);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    const payload = validateSuccessPayload(verifyType, read.value);
    expect(payload.ok).toBe(true);
    expect(validateSnapshotCoverage(1, 1).ok).toBe(true);
    guard.finish(verifyReqId);

    const result = reconcileMachineMerge(before, request, snapshot);
    expect(result.outcome).toBe("success");
    guard.clearStale();
    expect(guard.stale()).toBe(false);
    expect(guard.begin("mm-2", { type: "MachineMerge" })).toBe("mutation");
  });

  it("核实快照仍是请求前状态 → not_applied；只有用户显式重试才产生新写入", () => {
    const before = baseFactory();
    const guard = new FactorySyncGuard();
    guard.begin("mm-1", { type: "MachineMerge" });
    guard.noteTimeout("mm-1");

    const verifyReqId = "fg-1";
    guard.begin(verifyReqId, { type: "FactoryGet" });
    guard.finish(verifyReqId);
    guard.clearStale();
    expect(guard.pendingCount()).toBe(0);

    const result = reconcileMachineMerge(before, request, cloneFactory(before));
    expect(result.outcome).toBe("not_applied");
    expect(guard.pendingCount()).toBe(0);
    expect(guard.begin("mm-retry", { type: "MachineMerge" })).toBe("mutation");
    expect(guard.pendingCount()).toBe(1);
  });

  it("核实快照有受影响子集漂移 → unresolved，App 层 markStale 冻结写入", () => {
    const before = baseFactory();
    const guard = new FactorySyncGuard();
    guard.begin("mm-1", { type: "MachineMerge" });
    guard.noteTimeout("mm-1");

    const verifyReqId = "fg-1";
    guard.begin(verifyReqId, { type: "FactoryGet" });
    guard.finish(verifyReqId);
    guard.clearStale();
    expect(guard.stale()).toBe(false);

    const drifted = cloneFactory(before);
    fixtureAt(drifted.groups, "s1:g2").nickname = "edited after the merge attempt";
    const result = reconcileMachineMerge(before, request, drifted);
    expect(result.outcome).toBe("unresolved");
    expect(result.reason).toContain("不一致");

    guard.markStale("机器合并结果无法判定，等待人工核对");
    expect(guard.staleReason()).toContain("无法判定");
    assertWritesFrozen(guard);
  });

  it("确认对话框提交期间不能产生第二个 mutation", () => {
    const guard = new FactorySyncGuard();
    guard.begin("mm-1", { type: "MachineMerge" });
    expect(() => guard.begin("mm-2", { type: "MachineMerge" })).toThrow(/已有写入请求等待/);
    expect(guard.pendingCount()).toBe(1);
  });

  it("FactoryGet 失败：保持冻结，不自动重试", () => {
    const guard = new FactorySyncGuard();
    guard.begin("mm-1", { type: "MachineMerge" });
    guard.noteTimeout("mm-1");

    const verifyReqId = "fg-1";
    guard.begin(verifyReqId, { type: "FactoryGet" });
    const response = envelope(verifyReqId, "FactoryGet", { ok: false, message: "save failed" });
    const read = readConfirmationEnvelope(response);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.value.ok).toBe(false);
    guard.finish(verifyReqId);
    guard.markStale("工厂快照请求失败：save failed");
    expect(guard.pendingCount()).toBe(0);
    assertWritesFrozen(guard);
  });

  it("FactoryGet 超时：冻结保持，释放单飞名额，不自动重试", () => {
    const guard = new FactorySyncGuard();
    guard.begin("mm-1", { type: "MachineMerge" });
    guard.noteTimeout("mm-1");

    guard.begin("fg-1", { type: "FactoryGet" });
    const timedOut = guard.noteTimeout("fg-1");
    expect(timedOut?.kind).toBe("read");
    expect(guard.stale()).toBe(true);
    expect(guard.staleReason()).toContain("全量同步请求超时");
    expect(guard.pendingCount()).toBe(0);
    assertWritesFrozen(guard);
  });

  it("断线/重连不清除 stale；只有完整快照才能恢复", () => {
    const guard = new FactorySyncGuard();
    guard.begin("mm-1", { type: "MachineMerge" });
    expect(guard.noteConnectionLost()).toBe(true);
    expect(guard.stale()).toBe(true);
    expect(guard.staleReason()).toContain("连接中断");
    expect(guard.noteConnectionLost()).toBe(false);
    expect(guard.stale()).toBe(true);
    assertWritesFrozen(guard);

    guard.begin("fg-1", { type: "FactoryGet" });
    guard.finish("fg-1");
    guard.clearStale();
    expect(guard.stale()).toBe(false);
  });

  it("before 是冻结克隆：后续实时工厂变化不会就地修改它", () => {
    const live = baseFactory();
    const before = cloneFactory(live);
    const beforeSnapshot = JSON.stringify(before);

    fixtureAt(live.machines, "t1").groups = ["t1:g1", "s1:g2"];
    fixtureAt(live.groups, "t1:g1").slots.push({ periphId: "chest_1", slot: 1 });
    fixtureAt(live.pipes, "p1").to = "s1:g1";
    live.available.chest_1 = false;

    expect(JSON.stringify(before)).toBe(beforeSnapshot);
    expect(before).not.toBe(live);
    expect(before.groups["t1:g1"]).not.toBe(live.groups["t1:g1"]);
    expect(reconcileMachineMerge(before, request, live).outcome).toBe("unresolved");
  });
});

describe("G4 接线静态断言（App/连接层；运行时 UI 未执行）", () => {
  const app = source("../apps/web/src/App.tsx");
  const hook = source("../apps/web/src/websocket/useSigilsConnection.ts");
  const verification = source("../apps/web/src/useMachineMergeVerification.ts");

  it("请求超时常量为 15s，超时回调不重发请求", () => {
    expect(hook).toContain("const REQUEST_TIMEOUT_MS = 15000;");
    const start = hook.indexOf("const timer = window.setTimeout(() => {");
    const end = hook.indexOf("}, REQUEST_TIMEOUT_MS);", start);
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
    const callback = hook.slice(start, end);
    expect(callback).not.toContain("sendRequest(");
    expect(callback).toContain("noteTimeout(reqId)");
  });

  it("machine-merge 超时分支只发 FactoryGet，不重发 MachineMerge", () => {
    const start = verification.indexOf("result.timedOut && confirmation.kind === \"machine-merge\"");
    const end = verification.indexOf("return;", start);
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
    const branch = verification.slice(start, end);
    expect(branch).toContain("sendRequest({ type: \"FactoryGet\" }, snapshot =>");
    expect(branch).not.toMatch(/type:\s*['"]MachineMerge['"]/);
    expect(branch).not.toContain("buildMachineMerge");
  });

  it("发送前克隆 before，并记录 mergeRequest；App 接线核实 hook 与三态文案", () => {
    expect(app).toContain("const beforeFactory = cloneFactory(activeFactory);");
    expect(app).toContain("mergeRequest: current.kind ===");
    expect(app).toContain("useMachineMergeVerification({");
    expect(verification).toContain("机器合并结果无法判定，等待人工核对");
    expect(verification).toContain("reconciliation.outcome === \"not_applied\"");
    expect(verification).toContain("reconciliation.outcome === \"success\"");
    expect(verification).toContain("无法判定合并是否执行");
  });

  it("FactoryGet 失败路径在连接层标记 stale；clearStale 只在覆盖屏障之后", () => {
    expect(hook).toContain("工厂快照请求失败：");
    const clearIndex = hook.indexOf("guardRef.current.clearStale()");
    const coverageIndex = hook.indexOf("validateSnapshotCoverage(record.mutationSeq");
    expect(coverageIndex).toBeGreaterThan(0);
    expect(clearIndex).toBeGreaterThan(coverageIndex);
  });
});
