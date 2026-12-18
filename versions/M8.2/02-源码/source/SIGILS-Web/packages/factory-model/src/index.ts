/**
 * Wire-compatible model copied from the public SIGILS server type contract.
 * Do not add editor-only or runtime-only fields to Factory without a protocol
 * version negotiation: CC:Tweaked persists this exact shape as factory.json.
 */
export type DistributionId = string;
export type PipeId = string;
export const DISTRIBUTION_MODES = ['roundRobin', 'equal', 'weighted', 'balance', 'overflow'] as const;
export type DistributionMode = typeof DISTRIBUTION_MODES[number];
export interface DistributionMember { pipeId: PipeId; weight: number }
/** The map key is the only group identity. Member order is significant. */
export interface Distribution {
  name: string;
  mode: DistributionMode;
  enabled: boolean;
  limit: number;
  intervalTicks: number;
  members: DistributionMember[];
}
export type DistributionMap = Record<DistributionId, Distribution>;
export type PeriphId = string;
export type GroupId = string;
export type MachineId = string;

export type PipeMode = "natural" | "spread";

export interface Pipe {
  id: PipeId;
  from: GroupId;
  to: GroupId;
  mode?: PipeMode;
  nickname?: string;
  filter?: string;
  /** M7.4 controller fields. Missing values mean on / normal / unlimited. */
  enabled?: boolean;
  priority?: number;
  limit?: number;
  /** M8.0 item pipes only. Missing or zero thresholds/intervals are off. */
  stockItem?: string;
  refillBelow?: number;
  refillTo?: number;
  reserve?: number;
  intervalTicks?: number;
}

const policyNumbers = { refillBelow: '补货启动值', refillTo: '补货目标值', reserve: '来源保留量', intervalTicks: '运输间隔' };
type PipeControls = Partial<Record<'enabled' | 'priority' | 'limit' | 'stockItem' | keyof typeof policyNumbers, unknown>>;

export function pipeControlError(p: PipeControls): string | null {
  if (p.enabled !== undefined && typeof p.enabled !== 'boolean') return '启用状态须为布尔值。';
  if (p.priority !== undefined && (typeof p.priority !== 'number' || !Number.isInteger(p.priority) || Math.abs(p.priority) > 1000))
    return '优先级须为整数，范围 -1000 到 1000。';
  if (p.limit !== undefined && (typeof p.limit !== 'number' || !Number.isInteger(p.limit) || p.limit < 0 || p.limit > 2147483647))
    return '单次数量须为整数，范围 0 到 2147483647。';
  if (p.stockItem !== undefined && (typeof p.stockItem !== 'string' || p.stockItem.length > 256 ||
      (p.stockItem !== '' && !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(p.stockItem))))
    return '计数物品须为小写注册 ID（如 minecraft:iron_ingot），最多 256 个 ASCII 字符。';
  for (const key of Object.keys(policyNumbers) as (keyof typeof policyNumbers)[]) {
    const n = p[key];
    if (n !== undefined && (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > 2147483647))
      return policyNumbers[key] + '须为整数，范围 0 到 2147483647。';
  }
  const below = Number(p.refillBelow ?? 0), to = Number(p.refillTo ?? 0);
  if ((below || to) && !(below >= 1 && below < to)) return '补货启动值须至少为 1 且小于目标值；关闭时两者须均为 0。';
  if ((below || p.reserve) && !p.stockItem) return '启用目标补货或来源保留时须指定计数物品。';
  return null;
}

/**
 * A slot on a peripheral. Fluid tank groups created by `machine.lua#addFluidTank`
 * carry `slot = nil`, which disappears from factory.json, so `slot` is optional.
 */
export interface Slot {
  periphId: PeriphId;
  slot?: number;
}

export interface Group {
  id: GroupId;
  slots: Slot[];
  /** Controller-owned; user slot edits never infer automatic ownership. */
  autoFull?: Record<PeriphId,number>;
  nickname?: string;
  x?: number;
  y?: number;
  fluid?: boolean;
}

// Snapshots carry wired peripheral names, not device methods or package metadata.
export function isPackageGroup(group: Group): boolean {
  return group.slots.some(slot => /^(?:create[:_])?(?:re[_-]?)?packager(?:_\d+)?$/i.test(slot.periphId));
}

export interface Machine {
  id: MachineId;
  groups: GroupId[];
  nickname?: string;
  x?: number;
  y?: number;
}

/** Lua-style ID -> boolean maps, not arrays. */
export type PeriphMap = Record<PeriphId, boolean>;
export type PipeMap = Record<PipeId, Pipe>;
export type GroupMap = Record<GroupId, Group>;
export type MachineMap = Record<MachineId, Machine>;

/** Expanded editor projection. Wire and disk use the independent V2 model. */
export interface Factory {
  /** Omitted only by local fixtures without groups. V2 snapshots carry the map. */
  distributions?: DistributionMap;
  pipes: PipeMap;
  machines: MachineMap;
  groups: GroupMap;
  missing: PeriphMap;
  available: PeriphMap;
}

export const EMPTY_FACTORY: Factory = {
  distributions: {},
  pipes: {},
  machines: {},
  groups: {},
  missing: {},
  available: {},
};

export type FactoryMapName = keyof Factory;

export interface FactoryValidationIssue {
  path: string;
  message: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function isDistributionId(id: unknown): id is DistributionId {
  return typeof id === 'string' && id.length > 0 && !['_t', '__proto__', 'constructor', 'prototype'].includes(id);
}

function integerIn(value: unknown, min: number, max: number): boolean {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

/** Shared by snapshots and full-replacement add/edit requests. */
export function distributionError(value: unknown): string | null {
  if (!isRecord(value) || Object.keys(value).some(key => !['name','mode','enabled','limit','intervalTicks','members'].includes(key)))
    return '分配组格式错误或含未知字段。';
  if (typeof value.name !== 'string' || !value.name.length) return '须指定分配组名称。';
  // CC nickname encoding: at most 24 BMP codepoints (therefore <= 72 UTF-8 bytes).
  if (value.name.length > 24 || /[\uD800-\uDFFF]/.test(value.name)) return '分配组名称最多 24 个 BMP 字符。';
  if (!DISTRIBUTION_MODES.some(mode => mode === value.mode)) return '无效的分配模式。';
  if (typeof value.enabled !== 'boolean') return '分配组启用状态须为布尔值。';
  if (!integerIn(value.limit, 0, 2147483647)) return '分配组上限须为整数，范围 0 到 2147483647。';
  if (!integerIn(value.intervalTicks, 0, 72000)) return '分配组间隔须为整数，范围 0 到 72000。';
  if (!Array.isArray(value.members) || value.members.length < 2 || value.members.length > 64)
    return '分配组须有 2 到 64 个有序成员。';
  const ids = new Set<string>();
  for (const member of value.members) {
    if (!isRecord(member) || Object.keys(member).some(key => key !== 'pipeId' && key !== 'weight') ||
        typeof member.pipeId !== 'string' || !member.pipeId) return '分配组成员须指定管道 ID 和权重。';
    if (!integerIn(member.weight, 1, 10000)) return member.pipeId + ' 权重须为整数，范围 1 到 10000。';
    if (ids.has(member.pipeId)) return '分配组成员重复：' + member.pipeId;
    ids.add(member.pipeId);
  }
  return null;
}

/** Structural validation only. Referential integrity is checked separately. */
export function validateFactoryShape(value: unknown): FactoryValidationIssue[] {
  const issues: FactoryValidationIssue[] = [];
  if (!isRecord(value)) return [{ path: "$", message: "Factory must be an object" }];

  for (const key of ["pipes", "machines", "groups", "missing", "available"] as const) {
    if (!isRecord(value[key])) issues.push({ path: key, message: `Expected an object map for ${key}` });
  }
  if (issues.length) return issues;

  if (value.distributions !== undefined) {
    if (!isRecord(value.distributions)) issues.push({ path: 'distributions', message: 'Expected an object map for distributions' });
    else for (const [id, raw] of Object.entries(value.distributions)) {
      const problem = isDistributionId(id) ? distributionError(raw) : '无效的分配组 ID。';
      if (problem) issues.push({ path: 'distributions.' + id, message: problem });
    }
  }

  const pipes = value.pipes as Record<string, unknown>;
  for (const [id, raw] of Object.entries(pipes)) {
    const path = `pipes.${id}`;
    if (!isRecord(raw)) { issues.push({ path, message: "Pipe must be an object" }); continue; }
    if (raw.id !== id) issues.push({ path: `${path}.id`, message: "Pipe map key must equal pipe.id" });
    if (typeof raw.from !== "string") issues.push({ path: `${path}.from`, message: "Expected group ID string" });
    if (typeof raw.to !== "string") issues.push({ path: `${path}.to`, message: "Expected group ID string" });
    if (raw.mode !== undefined && raw.mode !== "natural" && raw.mode !== "spread") issues.push({ path: `${path}.mode`, message: "Unsupported pipe mode" });
    if (raw.nickname !== undefined && typeof raw.nickname !== "string") issues.push({ path: `${path}.nickname`, message: "Expected string" });
    const problem = pipeControlError(raw);
    if (problem) issues.push({ path, message: problem });
    if (raw.filter !== undefined && typeof raw.filter !== "string") issues.push({ path: `${path}.filter`, message: "Expected string" });
  }

  const groups = value.groups as Record<string, unknown>;
  for (const [id, raw] of Object.entries(groups)) {
    const path = `groups.${id}`;
    if (!isRecord(raw)) { issues.push({ path, message: "Group must be an object" }); continue; }
    if (raw.id !== id) issues.push({ path: `${path}.id`, message: "Group map key must equal group.id" });
    if (!Array.isArray(raw.slots)) issues.push({ path: `${path}.slots`, message: "Expected slot array" });
    else {
      const fluidGroup = raw.fluid === true;
      raw.slots.forEach((slot, index) => {
        const slotPath = `${path}.slots[${index}]`;
        if (!isRecord(slot) || typeof slot.periphId !== "string") {
          issues.push({ path: slotPath, message: "Slot requires a string periphId" });
          return;
        }
        // Fluid tank groups hold one peripheral-level slot without a slot number.
        if (slot.slot === undefined) {
          if (!fluidGroup) issues.push({ path: slotPath, message: "Item group slot requires an integer slot number" });
          return;
        }
        if (!Number.isInteger(slot.slot)) issues.push({ path: slotPath, message: "Slot number must be an integer" });
      });
    }
    for (const field of ["x", "y"] as const) if (raw[field] !== undefined && typeof raw[field] !== "number") issues.push({ path: `${path}.${field}`, message: "Expected number" });
    if (raw.fluid !== undefined && typeof raw.fluid !== "boolean") issues.push({ path: `${path}.fluid`, message: "Expected boolean" });
    if (raw.nickname !== undefined && typeof raw.nickname !== "string") issues.push({ path: `${path}.nickname`, message: "Expected string" });
  }

  const machines = value.machines as Record<string, unknown>;
  for (const [id, raw] of Object.entries(machines)) {
    const path = `machines.${id}`;
    if (!isRecord(raw)) { issues.push({ path, message: "Machine must be an object" }); continue; }
    if (raw.id !== id) issues.push({ path: `${path}.id`, message: "Machine map key must equal machine.id" });
    if (!Array.isArray(raw.groups) || !raw.groups.every((v) => typeof v === "string")) issues.push({ path: `${path}.groups`, message: "Expected group ID array" });
    for (const field of ["x", "y"] as const) if (raw[field] !== undefined && typeof raw[field] !== "number") issues.push({ path: `${path}.${field}`, message: "Expected number" });
    if (raw.nickname !== undefined && typeof raw.nickname !== "string") issues.push({ path: `${path}.nickname`, message: "Expected string" });
  }

  for (const key of ["missing", "available"] as const) {
    for (const [id, flag] of Object.entries(value[key] as Record<string, unknown>)) {
      if (typeof flag !== "boolean") issues.push({ path: `${key}.${id}`, message: "Expected boolean" });
    }
  }
  return issues;
}

/** Cross-reference validation; does not mutate or repair the input. */
export function validateFactoryReferences(factory: Factory): FactoryValidationIssue[] {
  const issues: FactoryValidationIssue[] = [];
  const parentByGroup = new Map<string, string>();

  for (const [machineId, machine] of Object.entries(factory.machines)) {
    for (const groupId of machine.groups) {
      if (!factory.groups[groupId]) issues.push({ path: `machines.${machineId}.groups`, message: `References missing group ${groupId}` });
      const previous = parentByGroup.get(groupId);
      if (parentByGroup.has(groupId)) issues.push({ path: `machines.${machineId}.groups`, message: `Group ${groupId} is also owned by machine ${previous}` });
      else parentByGroup.set(groupId, machineId);
    }
  }

  for (const groupId of Object.keys(factory.groups)) {
    if (!parentByGroup.has(groupId)) issues.push({ path: `groups.${groupId}`, message: "Group is not owned by any machine" });
  }

  // Classify each shared endpoint at most once, including large shared sources.
  const itemGroups = new Map<Group, boolean>();
  function isItem(group: Group): boolean {
    if (!itemGroups.has(group)) itemGroups.set(group, !group.fluid && group.slots.length > 0 && !isPackageGroup(group));
    return itemGroups.get(group)!;
  }
  for (const [pipeId, pipe] of Object.entries(factory.pipes)) {
    const from = factory.groups[pipe.from], to = factory.groups[pipe.to];
    if ((pipe.stockItem || pipe.refillBelow || pipe.refillTo || pipe.reserve || pipe.intervalTicks) &&
        from && to && Object.prototype.hasOwnProperty.call(factory.groups, pipe.from) &&
        Object.prototype.hasOwnProperty.call(factory.groups, pipe.to) && (!isItem(from) || !isItem(to))) {
      issues.push({ path: 'pipes.' + pipeId, message: '智能物流仅支持普通物品管道，不支持流体或包裹。' });
    }
    if (!Object.prototype.hasOwnProperty.call(factory.groups, pipe.from)) issues.push({ path: `pipes.${pipeId}.from`, message: `References missing group ${pipe.from}` });
    if (!Object.prototype.hasOwnProperty.call(factory.groups, pipe.to)) issues.push({ path: `pipes.${pipeId}.to`, message: `References missing group ${pipe.to}` });
  }
  const membership = new Map<PipeId, DistributionId>();
  for (const [id, distribution] of Object.entries(factory.distributions ?? {})) {
    const targets = new Set<GroupId>();
    let first: Pipe | undefined;
    for (const [index, { pipeId }] of distribution.members.entries()) {
      const path = 'distributions.' + id + '.members[' + index + '].pipeId';
      const problem = (message: string) => issues.push({ path, message: pipeId + '：' + message });
      if (membership.has(pipeId)) problem('已属于分配组 ' + membership.get(pipeId));
      else membership.set(pipeId, id);
      const pipe = factory.pipes[pipeId];
      if (!pipe || !Object.prototype.hasOwnProperty.call(factory.pipes, pipeId)) { problem('管道不存在。'); continue; }
      const from = factory.groups[pipe.from], to = factory.groups[pipe.to];
      if (!from || !to || !Object.prototype.hasOwnProperty.call(factory.groups, pipe.from) ||
          !Object.prototype.hasOwnProperty.call(factory.groups, pipe.to) || !isItem(from) || !isItem(to))
        problem('分配组仅支持有效的普通物品管道。');
      first ??= pipe;
      if (first.from !== pipe.from) problem('同组来源须相同。');
      if ((first.priority ?? 0) !== (pipe.priority ?? 0)) problem('同组优先级须相同。');
      if ((first.stockItem ?? '') !== (pipe.stockItem ?? '') || (first.reserve ?? 0) !== (pipe.reserve ?? 0))
        problem('同组计数物品和来源保留量须相同。');
      if (pipe.from === pipe.to || targets.has(pipe.to)) problem('目标不能与来源或同组其他目标重复。');
      targets.add(pipe.to);
      if (distribution.mode === 'balance' && (!pipe.stockItem || !pipe.refillBelow || !pipe.refillTo))
        problem('库存均衡须启用补货。');
    }
  }
  return issues;
}
