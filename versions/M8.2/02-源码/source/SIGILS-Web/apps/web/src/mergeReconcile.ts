import type {
  Factory,
  Group,
  Machine,
  PeriphMap,
  Pipe,
  Slot,
} from "../../../packages/factory-model/src/index";

/**
 * Machine-merge reconciliation for RFC v3.3 §6.3 / §6.3.5 / §6.3.6 (B-01 方案 1).
 *
 * The Web editor never trusts "the source machine disappeared" as proof of a
 * merge: on a timeout it derives the expected post-merge structure from the
 * trusted before snapshot by mirroring CC's Plan, then classifies the fresh
 * FactoryGet snapshot as success / not_applied / unresolved.
 *
 * This module is deliberately dependency-free (type-only imports) so the same
 * vectors can run under Node and vitest. It mirrors the Lua implementation in
 * sigils/nickname.lua, sigils/machineMergePlan.lua and sigils/factory.lua.
 */

/** RFC §6.3.6: trim only ASCII 0x20 0x09 0x0A 0x0B 0x0C 0x0D, never String.trim(). */
const ASCII_TRIM = /^[\u0020\u0009\u000A\u000B\u000C\u000D]+|[\u0020\u0009\u000A\u000B\u000C\u000D]+$/g;

export function trimNickname(value: string): string {
  return value.replace(ASCII_TRIM, "");
}

/** trimNickname plus the "empty means absent" rule used for host matching. */
export function matchableNickname(group: Group | undefined): string | null {
  if (!group || typeof group.nickname !== "string") return null;
  const trimmed = trimNickname(group.nickname);
  return trimmed.length === 0 ? null : trimmed;
}

/** Appendix B-3: periphId#slot, or periphId#fluid for tank-style slots. */
export function slotKey(slot: Slot): string {
  return slot.slot === undefined ? `${slot.periphId}#fluid` : `${slot.periphId}#${slot.slot}`;
}

function cloneGroup(group: Group): Group {
  return { ...group, slots: group.slots.map(slot => ({ ...slot })) };
}

function cloneMachine(machine: Machine): Machine {
  return { ...machine, groups: [...machine.groups] };
}

function clonePipe(pipe: Pipe): Pipe {
  return { ...pipe };
}

function clonePeriphMap(map: PeriphMap): PeriphMap {
  return { ...map };
}

/** Private copy of a complete factory; never mutated by reconciliation. */
export function cloneFactory(factory: Factory): Factory {
  const groups: Record<string, Group> = {};
  for (const [id, group] of Object.entries(factory.groups)) groups[id] = cloneGroup(group);
  const machines: Record<string, Machine> = {};
  for (const [id, machine] of Object.entries(factory.machines)) machines[id] = cloneMachine(machine);
  const pipes: Record<string, Pipe> = {};
  for (const [id, pipe] of Object.entries(factory.pipes)) pipes[id] = clonePipe(pipe);
  return {
    groups,
    machines,
    pipes,
    ...(factory.distributions && { distributions: structuredClone(factory.distributions) }),
    missing: clonePeriphMap(factory.missing),
    available: clonePeriphMap(factory.available),
  };
}

export type MergeDisposition = "FOLDED" | "TRANSFERRED";

export interface MergePlanEntry {
  groupId: string;
  disposition: MergeDisposition;
  hostGroupId?: string;
}

export interface MergePlan {
  sourceMachineId: string;
  targetMachineId: string;
  entries: MergePlanEntry[];
  /** Target machine's expected group order: T.groups ++ TRANSFERRED (S order). */
  mergedGroups: string[];
  /** Folded host group IDs in first-appearance order. */
  hostOrder: string[];
  /** Expected final slots per host: oldHost.slots ++ incoming.slots. */
  hostSlots: Record<string, Slot[]>;
  transferred: string[];
  deletedGroups: string[];
}

export type PlanResult = { ok: true; plan: MergePlan } | { ok: false; reason: string };

function duplicateValues(values: string[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) duplicates.add(value);
    seen.add(value);
  }
  return [...duplicates];
}

function groupHasPipes(factory: Factory, groupId: string): boolean {
  return Object.values(factory.pipes).some(pipe => pipe.from === groupId || pipe.to === groupId);
}

/**
 * Mirror of CC's Plan (factory.lua#machineMerge + findHostGroup, RFC §2/§2.1).
 * Read-only; returns a typed failure when the request cannot be planned against
 * this before snapshot (which maps to unresolved("before 与请求不相容")).
 */
export function planMachineMerge(before: Factory, sourceMachineId: string, targetMachineId: string): PlanResult {
  if (sourceMachineId === targetMachineId) return { ok: false, reason: "cannot merge a machine into itself" };
  const source = before.machines[sourceMachineId];
  if (!source) return { ok: false, reason: `source machine not found: ${sourceMachineId}` };
  const target = before.machines[targetMachineId];
  if (!target) return { ok: false, reason: `target machine not found: ${targetMachineId}` };
  if (source.groups.length === 0) return { ok: false, reason: `source machine owns no groups: ${sourceMachineId}` };
  const duplicates = duplicateValues(target.groups);
  if (duplicates.length > 0) {
    return { ok: false, reason: `target machine lists group twice: ${duplicates[0]}` };
  }
  for (const groupId of [...source.groups, ...target.groups]) {
    if (!before.groups[groupId]) return { ok: false, reason: `group not found in before snapshot: ${groupId}` };
  }

  const entries: MergePlanEntry[] = [];
  const hostOrder: string[] = [];
  const hostSlots: Record<string, Slot[]> = {};
  const hostKeys: Record<string, Set<string>> = {};
  const transferred: string[] = [];
  const deletedGroups: string[] = [];

  const ensureHost = (hostGroupId: string): { slots: Slot[]; keys: Set<string> } | null => {
    let slots = hostSlots[hostGroupId];
    if (!slots) {
      const host = before.groups[hostGroupId];
      if (!host) return null;
      slots = host.slots.map(slot => ({ ...slot }));
      hostSlots[hostGroupId] = slots;
      hostKeys[hostGroupId] = new Set(slots.map(slotKey));
      hostOrder.push(hostGroupId);
    }
    const keys = hostKeys[hostGroupId];
    if (!keys) return null;
    return { slots, keys };
  };

  for (const incomingId of source.groups) {
    const incoming = before.groups[incomingId];
    if (!incoming) return { ok: false, reason: `group not found in before snapshot: ${incomingId}` };
    let hostGroupId: string | undefined;
    if (!groupHasPipes(before, incomingId)) {
      const incomingNormalized = matchableNickname(incoming);
      if (incomingNormalized !== null) {
        const incomingFluid = incoming.fluid === true;
        for (const candidateId of target.groups) {
          const candidate = before.groups[candidateId];
          if (!candidate) continue;
          const candidateNormalized = matchableNickname(candidate);
          if (candidateNormalized === null) continue;
          if (candidateNormalized !== incomingNormalized) continue;
          if ((candidate.fluid === true) !== incomingFluid) continue;
          hostGroupId = candidateId;
          break;
        }
      }
    }

    if (hostGroupId === undefined) {
      entries.push({ groupId: incomingId, disposition: "TRANSFERRED" });
      transferred.push(incomingId);
      continue;
    }

    // RFC §6.3.6 step 3: a slotKey collision means CC must reject before commit;
    // the derivation must not fabricate an expectedAfter for it.
    const hostState = ensureHost(hostGroupId);
    if (!hostState) return { ok: false, reason: `group not found in before snapshot: ${hostGroupId}` };
    for (const slot of incoming.slots) {
      const key = slotKey(slot);
      if (hostState.keys.has(key)) {
        return { ok: false, reason: `slot ${key} in group ${incomingId} conflicts with a slot in group ${hostGroupId}` };
      }
      hostState.keys.add(key);
      hostState.slots.push({ ...slot });
    }
    entries.push({ groupId: incomingId, disposition: "FOLDED", hostGroupId });
    deletedGroups.push(incomingId);
  }

  const mergedGroups = [...target.groups, ...transferred];
  return {
    ok: true,
    plan: {
      sourceMachineId,
      targetMachineId,
      entries,
      mergedGroups,
      hostOrder,
      hostSlots,
      transferred,
      deletedGroups,
    },
  };
}

/** RFC §6.3.5 expectedAfter (only the affected subset, plus full pipes/missing/available maps). */
export interface ExpectedAfter {
  sources: null;
  targetMachine: Machine;
  transferredGroups: Record<string, Group>;
  hostGroups: Record<string, Group>;
  deletedGroups: string[];
  pipes: Record<string, Pipe>;
  missing: PeriphMap;
  available: PeriphMap;
}

export function deriveExpectedAfter(before: Factory, plan: MergePlan): ExpectedAfter {
  const target = before.machines[plan.targetMachineId];
  if (!target) throw new Error(`target machine not found in before snapshot: ${plan.targetMachineId}`);
  const transferredGroups: Record<string, Group> = {};
  for (const groupId of plan.transferred) {
    const group = before.groups[groupId];
    if (!group) throw new Error(`transferred group not found in before snapshot: ${groupId}`);
    transferredGroups[groupId] = cloneGroup(group);
  }
  const hostGroups: Record<string, Group> = {};
  for (const hostId of plan.hostOrder) {
    const hostGroup = before.groups[hostId];
    const slots = plan.hostSlots[hostId];
    if (!hostGroup) throw new Error(`host group not found in before snapshot: ${hostId}`);
    if (!slots) throw new Error(`host slots missing from plan: ${hostId}`);
    // Match Capacity.mergeEdits: ownership moves only with complete ordered blocks.
    const contributing=[hostGroup,...plan.entries.filter(e=>e.hostGroupId===hostId).map(e=>before.groups[e.groupId]!)];
    const full: Record<string,number> = Object.create(null);
    const blocks = (items: Slot[]) => {
      const counts=new Map<string,number>(); let previous='';
      for(const s of items){
        const id=s.periphId, n=counts.get(id)??0;
        counts.set(id,n<0 || (previous!==id && n>0) || s.slot!==n+1 || Object.keys(s).length!==2 ? -1 : n+1);
        previous=id;
      }
      return counts;
    };
    const combined=blocks(slots);
    for(const g of contributing) if(g.autoFull){
      const own=blocks(g.slots);
      for(const [id,n] of Object.entries(g.autoFull)) if(n>0 && own.get(id)===n && combined.get(id)===n) full[id]=n;
    }
    hostGroups[hostId] = {
      ...cloneGroup(hostGroup),
      ...(!hostGroup.fluid && contributing.some(g=>g.autoFull) ? {autoFull:{...full}} : {}),
      slots: slots.map(slot => ({ ...slot })),
    };
  }
  const pipes: Record<string, Pipe> = {};
  for (const [id, pipe] of Object.entries(before.pipes)) pipes[id] = clonePipe(pipe);
  return {
    sources: null,
    targetMachine: { ...cloneMachine(target), groups: [...plan.mergedGroups] },
    transferredGroups,
    hostGroups,
    deletedGroups: [...plan.deletedGroups],
    pipes,
    missing: clonePeriphMap(before.missing),
    available: clonePeriphMap(before.available),
  };
}

function deepEqual(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (left === null || right === null) return false;
  if (typeof left !== typeof right) return false;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right)) return false;
    if (left.length !== right.length) return false;
    return left.every((item, index) => deepEqual(item, right[index]));
  }
  if (typeof left === "object" && typeof right === "object") {
    const leftKeys = Object.keys(left as Record<string, unknown>).sort();
    const rightKeys = Object.keys(right as Record<string, unknown>).sort();
    if (!deepEqual(leftKeys, rightKeys)) return false;
    return leftKeys.every(key => deepEqual(
      (left as Record<string, unknown>)[key],
      (right as Record<string, unknown>)[key],
    ));
  }
  return false;
}

function machineIdentity(machine: Machine | undefined): Record<string, unknown> | null {
  if (!machine) return null;
  const identity: Record<string, unknown> = { id: machine.id };
  if (machine.nickname !== undefined) identity.nickname = machine.nickname;
  if (machine.x !== undefined) identity.x = machine.x;
  if (machine.y !== undefined) identity.y = machine.y;
  return identity;
}

/** RFC §6.3.5 门槛 B: all five checks must hold or expectedAfter is invalid. */
export function validateExpectedAfter(before: Factory, request: { sourceMachineId: string; targetMachineId: string }, expected: ExpectedAfter): string[] {
  const issues: string[] = [];
  if (expected.sources !== null) issues.push("sources must be absent");
  if (expected.targetMachine.id !== request.targetMachineId) {
    issues.push(`targetMachine.id ${expected.targetMachine.id} != ${request.targetMachineId}`);
  }
  if (!Array.isArray(expected.targetMachine.groups) || expected.targetMachine.groups.some(id => typeof id !== "string")) {
    issues.push("targetMachine.groups must be a group-id array");
  } else {
    for (const groupId of expected.targetMachine.groups) {
      if (!before.groups[groupId] && !(groupId in expected.transferredGroups)) {
        issues.push(`targetMachine.groups references unknown group ${groupId}`);
      }
    }
  }

  const transferredKeys = Object.keys(expected.transferredGroups);
  const hostKeys = Object.keys(expected.hostGroups);
  for (const key of transferredKeys) if (key in expected.hostGroups) issues.push(`group ${key} is both transferred and host`);
  for (const key of hostKeys) if (key in expected.transferredGroups) issues.push(`group ${key} is both host and transferred`);
  for (const groupId of [...transferredKeys, ...hostKeys]) {
    const count = expected.targetMachine.groups.filter(id => id === groupId).length;
    if (count !== 1) issues.push(`group ${groupId} appears ${count} times in targetMachine.groups`);
  }

  const source = before.machines[request.sourceMachineId];
  const sourceGroups = source ? source.groups : [];
  for (const groupId of expected.deletedGroups) {
    if (!sourceGroups.includes(groupId)) issues.push(`deleted group ${groupId} is not on the source machine`);
    if (groupId in expected.transferredGroups || groupId in expected.hostGroups) {
      issues.push(`deleted group ${groupId} is also transferred/host`);
    }
  }

  if (!deepEqual(expected.pipes, before.pipes)) issues.push("expected pipes differ from before");
  return issues;
}

/** Structural + referential integrity, enough for the RFC §6.3 门槛 C. */
export function factoryIntegrityIssues(factory: Factory): string[] {
  const issues: string[] = [];
  const ownerByGroup = new Map<string, string>();
  for (const key of ["pipes", "machines", "groups", "missing", "available"] as const) {
    const value = factory[key];
    if (!value || typeof value !== "object" || Array.isArray(value)) issues.push(`${key} must be an object map`);
  }
  if (issues.length > 0) return issues;

  for (const [machineId, machine] of Object.entries(factory.machines)) {
    if (machine.id !== machineId) issues.push(`machines.${machineId}.id mismatch`);
    if (!Array.isArray(machine.groups) || machine.groups.some(groupId => typeof groupId !== "string")) {
      issues.push(`machines.${machineId}.groups must be a group-id array`);
      continue;
    }
    for (const groupId of machine.groups) {
      if (!factory.groups[groupId]) issues.push(`machines.${machineId}.groups references missing group ${groupId}`);
      const previous = ownerByGroup.get(groupId);
      if (previous !== undefined) issues.push(`group ${groupId} is owned by both ${previous} and ${machineId}`);
      else ownerByGroup.set(groupId, machineId);
    }
  }
  for (const [groupId, group] of Object.entries(factory.groups)) {
    if (group.id !== groupId) issues.push(`groups.${groupId}.id mismatch`);
    if (!Array.isArray(group.slots) || group.slots.some(slot => !slot || typeof slot.periphId !== "string")) {
      issues.push(`groups.${groupId}.slots must be an array of slots with periphId`);
    }
    if (!ownerByGroup.has(groupId)) issues.push(`group ${groupId} is not owned by any machine`);
  }
  for (const [pipeId, pipe] of Object.entries(factory.pipes)) {
    if (pipe.id !== pipeId) issues.push(`pipes.${pipeId}.id mismatch`);
    if (!factory.groups[pipe.from]) issues.push(`pipes.${pipeId}.from references missing group ${pipe.from}`);
    if (!factory.groups[pipe.to]) issues.push(`pipes.${pipeId}.to references missing group ${pipe.to}`);
  }
  return issues;
}

function periphMapsEqual(left: PeriphMap, right: PeriphMap): boolean {
  return deepEqual(left, right);
}

function isMachineReferenceFree(factory: Factory, groupId: string): boolean {
  return !Object.values(factory.machines).some(machine => machine.groups.includes(groupId));
}

function ownerCount(factory: Factory, groupId: string): number {
  return Object.values(factory.machines).filter(machine => machine.groups.includes(groupId)).length;
}

export type MergeOutcome = "success" | "not_applied" | "unresolved";

export interface MergeReconcileResult {
  outcome: MergeOutcome;
  reason: string;
  expectedAfter?: ExpectedAfter;
}

/**
 * RFC §6.3 resolve(): material gates first, then mutually exclusive branches.
 * All inputs must already be complete FactoryGet snapshots.
 */
export function classifyMergeOutcome(
  before: Factory | null | undefined,
  request: { sourceMachineId: string; targetMachineId: string },
  now: Factory | null | undefined,
  expected: ExpectedAfter,
): MergeReconcileResult {
  if (!before) return { outcome: "unresolved", reason: "缺少可信 before" };
  if (!now) return { outcome: "unresolved", reason: "无权威当前快照" };

  if (!deepEqual(before.distributions ?? {}, now.distributions ?? {}))
    return { outcome: 'unresolved', reason: '合并前后分配组不一致', expectedAfter: expected };
  const nowIssues = factoryIntegrityIssues(now);
  if (nowIssues.length > 0) {
    return { outcome: "unresolved", reason: `当前快照完整性失败：${nowIssues[0]}`, expectedAfter: expected };
  }
  if (!periphMapsEqual(before.missing, now.missing) || !periphMapsEqual(before.available, now.available)) {
    return { outcome: "unresolved", reason: "外部外设变化（missing/available 不稳定）", expectedAfter: expected };
  }

  const sourceId = request.sourceMachineId;
  const targetId = request.targetMachineId;
  const targetNow = now.machines[targetId];
  const targetBefore = before.machines[targetId];
  const sourceBefore = before.machines[sourceId];
  if (!targetBefore || !sourceBefore) {
    return { outcome: "unresolved", reason: "before 与请求不相容", expectedAfter: expected };
  }

  // Branch 1: success — every condition must hold.
  let success = true;
  if (now.machines[sourceId]) success = false;
  if (success && !deepEqual(machineIdentity(targetNow), machineIdentity(expected.targetMachine))) success = false;
  if (success && !deepEqual(targetNow?.groups, expected.targetMachine.groups)) success = false;
  if (success) {
    for (const groupId of Object.keys(expected.transferredGroups)) {
      if (!deepEqual(now.groups[groupId], before.groups[groupId])) { success = false; break; }
      if (ownerCount(now, groupId) !== 1 || !targetNow?.groups.includes(groupId)) { success = false; break; }
    }
  }
  if (success) {
    for (const groupId of expected.deletedGroups) {
      if (now.groups[groupId] || !isMachineReferenceFree(now, groupId)) { success = false; break; }
    }
  }
  if (success) {
    for (const hostId of Object.keys(expected.hostGroups)) {
      if (!deepEqual(now.groups[hostId], expected.hostGroups[hostId])) { success = false; break; }
    }
  }
  if (success && !deepEqual(now.pipes, before.pipes)) success = false;
  if (success) {
    if (!periphMapsEqual(before.missing, now.missing) || !periphMapsEqual(before.available, now.available)) success = false;
  }
  if (success) return { outcome: "success", reason: "合并结果与 expectedAfter 一致", expectedAfter: expected };

  // Branch 2: not_applied — the affected subset still equals before.
  const affectedGroups = new Set<string>();
  for (const groupId of [...sourceBefore.groups, ...targetBefore.groups]) affectedGroups.add(groupId);
  for (const machineId of [sourceId, targetId]) {
    for (const groupId of now.machines[machineId]?.groups ?? []) affectedGroups.add(groupId);
  }
  let notApplied = deepEqual(now.machines[sourceId], before.machines[sourceId])
    && deepEqual(now.machines[targetId], before.machines[targetId]);
  if (notApplied) {
    for (const groupId of affectedGroups) {
      if (!deepEqual(now.groups[groupId], before.groups[groupId])) { notApplied = false; break; }
    }
  }
  if (notApplied && !deepEqual(now.pipes, before.pipes)) notApplied = false;
  if (notApplied) return { outcome: "not_applied", reason: "当前工厂与请求前一致", expectedAfter: expected };

  return { outcome: "unresolved", reason: "当前状态与 before / expectedAfter 均不一致", expectedAfter: expected };
}

/** Convenience entry: plan + derive + self-check + classify. */
export function reconcileMachineMerge(
  before: Factory | null | undefined,
  request: { sourceMachineId: string; targetMachineId: string },
  now: Factory | null | undefined,
): MergeReconcileResult {
  if (!before) return { outcome: "unresolved", reason: "缺少可信 before" };
  const planned = planMachineMerge(before, request.sourceMachineId, request.targetMachineId);
  if (!planned.ok) return { outcome: "unresolved", reason: `before 与请求不相容：${planned.reason}` };
  const expected = deriveExpectedAfter(before, planned.plan);
  const issues = validateExpectedAfter(before, request, expected);
  if (issues.length > 0) return { outcome: "unresolved", reason: `expectedAfter 无效：${issues[0]}` };
  return classifyMergeOutcome(before, request, now, expected);
}
