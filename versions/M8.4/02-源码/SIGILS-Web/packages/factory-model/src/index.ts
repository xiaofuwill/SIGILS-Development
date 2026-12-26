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
  /** Required exactly when members use itemRules. Independent of member order. */
  itemOrder?: string[];
}
export type DistributionMap = Record<DistributionId, Distribution>;
export type PeriphId = string;
export type GroupId = string;
export type MachineId = string;

export const PIPE_MODES = ['natural', 'spread', 'container'] as const;
export type PipeMode = typeof PIPE_MODES[number];

export const ITEM_CONDITION_OPS = ['lt', 'le', 'eq', 'ne', 'ge', 'gt'] as const;
export interface ItemCondition {
  side: 'source' | 'target';
  itemId: string;
  op: typeof ITEM_CONDITION_OPS[number];
  value: number;
}
export interface ItemRule {
  itemId: string;
  enabled: boolean;
  refillBelow: number;
  refillTo: number;
  reserve: number;
  limit: number;
  match: 'all' | 'any';
  conditions: ItemCondition[];
}

export interface Pipe {
  id: PipeId;
  from: GroupId;
  to: GroupId;
  mode?: PipeMode;
  /** Per physical destination, cumulative receipts per round; required in container mode. */
  perContainerLimit?: number;
  /** Rotate the starting destination (default true in container mode). */
  rotate?: boolean;
  /** Skip known missing destinations only; stock thresholds force strict checks. */
  skipOffline?: boolean;
  recipeId?: string;
  recipeRatio?: number;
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
  /** Ordered, complete rules. Absence selects legacy transport. */
  itemRules?: ItemRule[];
}

const policyNumbers = { refillBelow: '补货启动值', refillTo: '补货目标值', reserve: '来源保留量', intervalTicks: '运输间隔' };
type PipeControls = Partial<Record<'mode' | 'perContainerLimit' | 'rotate' | 'skipOffline' | 'recipeId' | 'recipeRatio' | 'filter' | 'enabled' | 'priority' | 'limit' | 'stockItem' | 'itemRules' | keyof typeof policyNumbers, unknown>>;

export function itemId(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 256 && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(value);
}

function denseList(value: unknown, min: number, max: number): value is unknown[] {
  if (!Array.isArray(value) || value.length < min || value.length > max) return false;
  const keys = Object.keys(value);
  return keys.length === value.length && keys.every((key, i) => key === String(i));
}

function fieldError(data: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) if (!Object.prototype.hasOwnProperty.call(data, key)) return '缺少字段 ' + key;
  for (const key of Object.keys(data)) if (!keys.includes(key)) return '未知字段 ' + key;
  return null;
}

/** Never coerce or default rule data, including disabled rows and zero thresholds. */
export function itemRulesError(value: unknown): string | null {
  if (!denseList(value, 1, 16)) return 'itemRules 须为含 1 到 16 行的有序数组。';
  const ids = new Set<string>();
  for (const [i, row] of value.entries()) {
    const path = 'itemRules[' + (i + 1) + ']';
    if (!isRecord(row)) return path + ' 须为对象。';
    const where = path + (itemId(row.itemId) ? ' (' + row.itemId + ')' : '') + '：';
    const problem = fieldError(row, ['itemId','enabled','refillBelow','refillTo','reserve','limit','match','conditions']);
    if (problem) return where + problem;
    if (!itemId(row.itemId)) return where + 'itemId 须为小写注册 ID，最多 256 个 ASCII 字符。';
    if (ids.has(row.itemId)) return where + 'itemId 不能重复。';
    ids.add(row.itemId);
    if (typeof row.enabled !== 'boolean') return where + 'enabled 须为布尔值。';
    for (const key of ['refillBelow','refillTo','reserve','limit']) {
      if (!integerIn(row[key], 0, 2147483647)) return where + key + ' 须为 0 到 2147483647 的整数。';
    }
    const {refillBelow, refillTo} = row;
    if ((refillBelow || refillTo) && !(typeof refillBelow === 'number' && typeof refillTo === 'number' && refillBelow > 0 && refillBelow < refillTo))
      return where + '须满足 0 < refillBelow < refillTo，或两者均为 0。';
    if (row.match !== 'all' && row.match !== 'any') return where + 'match 须为 all 或 any。';
    if (!denseList(row.conditions, 0, 4)) return where + 'conditions 须为含 0 到 4 条条件的数组。';
    for (const [j, condition] of row.conditions.entries()) {
      const at = where + 'conditions[' + (j + 1) + ']：';
      if (!isRecord(condition)) return at + '须为对象。';
      const error = fieldError(condition, ['side','itemId','op','value']);
      if (error) return at + error;
      if (condition.side !== 'source' && condition.side !== 'target') return at + 'side 须为 source 或 target。';
      if (!itemId(condition.itemId)) return at + 'itemId 须为小写注册 ID，最多 256 个 ASCII 字符。';
      if (!ITEM_CONDITION_OPS.some(op => op === condition.op)) return at + 'op 比较符无效。';
      if (!integerIn(condition.value, 0, 2147483647)) return at + 'value 须为 0 到 2147483647 的整数。';
    }
  }
  return null;
}

export function pipeControlError(p: PipeControls, mode: 'full' | 'edit' = 'full'): string | null {
  if (p.mode !== undefined && !PIPE_MODES.some(key => key === p.mode)) return '无效的管道运输模式。';
  if (p.rotate !== undefined && typeof p.rotate !== 'boolean') return 'rotate 须为布尔值。';
  if ('skipOffline' in p && typeof p.skipOffline !== 'boolean') return 'skipOffline 须为布尔值。';
  if ('recipeId' in p && (typeof p.recipeId !== 'string' || (p.recipeId !== '' && !/^[A-Za-z0-9_-]{1,40}$/.test(p.recipeId))))
    return '配方组 ID 须为 1 至 40 个英文字母、数字、下划线或短横线，留空可清除。';
  if ('recipeRatio' in p && !integerIn(p.recipeRatio, 0, 2147483647)) return '配方份数须为 0 到 2147483647 的整数。';
  if (p.mode === 'container') {
    if (!integerIn(p.perContainerLimit, 1, 2147483647)) return '按容器上限 perContainerLimit 须为 1 到 2147483647 的整数。';
    if (p.itemRules !== undefined && p.itemRules !== false) return '按容器模式不能使用多物品规则 itemRules。';
  } else if (mode === 'edit' && p.mode === undefined) {
    // A partial edit can change an existing container pipe or clear legacy fields.
    if (p.perContainerLimit !== undefined && !integerIn(p.perContainerLimit, 0, 2147483647))
      return 'perContainerLimit 须为 0 到 2147483647 的整数。';
  } else if ((p.perContainerLimit !== undefined && p.perContainerLimit !== 0) || p.rotate === true) {
    return '自然或分散模式只能清空容器设置（perContainerLimit=0，rotate=false）。';
  }
  if (p.skipOffline && (p.reserve || p.refillBelow || p.refillTo)) return '跳过离线目标不能与来源保留或补货同时启用。';
  const recipe = !!p.recipeId || !!p.recipeRatio;
  if ((recipe || p.skipOffline) && ((mode === 'full' || p.mode !== undefined) && p.mode !== 'container' || p.itemRules || p.perContainerLimit === 0))
    return '仅按容器模式可跳过离线目标或使用配方组。';
  if (recipe) {
    if ((mode === 'full' || 'recipeId' in p) && !p.recipeId) return '无配方组时配方份数须清零。';
    if ((mode === 'full' || 'recipeRatio' in p) && !p.recipeRatio) return '配方份数须为 1 到 2147483647 的整数。';
    if ((mode === 'full' || 'stockItem' in p) && !itemId(p.stockItem)) return '配方物品须为有效的小写注册 ID。';
    if (p.filter !== undefined && p.filter !== '' || p.reserve || p.refillBelow || p.refillTo)
      return '配方组不能使用过滤表达式、来源保留或目标补货。';
    if (typeof p.recipeRatio === 'number' && (typeof p.perContainerLimit === 'number' && p.recipeRatio > p.perContainerLimit ||
        typeof p.limit === 'number' && p.limit > 0 && p.recipeRatio > p.limit)) return '配方份数不能超过每容器上限或整管上限。';
  }
  if (p.enabled !== undefined && typeof p.enabled !== 'boolean') return '启用状态须为布尔值。';
  if (p.priority !== undefined && (typeof p.priority !== 'number' || !Number.isInteger(p.priority) || Math.abs(p.priority) > 1000))
    return '优先级须为整数，范围 -1000 到 1000。';
  if (p.limit !== undefined && (typeof p.limit !== 'number' || !Number.isInteger(p.limit) || p.limit < 0 || p.limit > 2147483647))
    return '单次数量须为整数，范围 0 到 2147483647。';
  if (p.stockItem !== undefined && p.stockItem !== '' && !itemId(p.stockItem))
    return '计数物品须为小写注册 ID（如 minecraft:iron_ingot），最多 256 个 ASCII 字符。';
  for (const key of Object.keys(policyNumbers) as (keyof typeof policyNumbers)[]) {
    const n = p[key];
    if (n !== undefined && (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > 2147483647))
      return policyNumbers[key] + '须为整数，范围 0 到 2147483647。';
  }
  if ('itemRules' in p && !(mode === 'edit' && p.itemRules === false)) {
    const problem = itemRulesError(p.itemRules);
    if (problem) return problem;
    if (p.stockItem || p.refillBelow || p.refillTo || p.reserve)
      return 'itemRules 与单物品 stockItem、refillBelow、refillTo、reserve 的非默认值互斥。';
  }
  // An edit may contain only one field. Check cross-field invariants on the staged result.
  if (mode === 'edit') return null;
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

export function isNumberedItemGroup(group: Group | undefined): boolean {
  return !!group && !group.fluid && group.slots.length > 0 && !isPackageGroup(group) &&
    group.slots.every(s => !!s.periphId && integerIn(s.slot, 1, 2147483647));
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
  if (!isRecord(value) || Object.keys(value).some(key => !['name','mode','enabled','limit','intervalTicks','members','itemOrder'].includes(key)))
    return '分配组格式错误或含未知字段。';
  if (typeof value.name !== 'string' || !value.name.length) return '须指定分配组名称。';
  // CC nickname encoding: at most 24 BMP codepoints (therefore <= 72 UTF-8 bytes).
  if (value.name.length > 24 || /[\uD800-\uDFFF]/.test(value.name)) return '分配组名称最多 24 个 BMP 字符。';
  if (!DISTRIBUTION_MODES.some(mode => mode === value.mode)) return '无效的分配模式。';
  if (typeof value.enabled !== 'boolean') return '分配组启用状态须为布尔值。';
  if (!integerIn(value.limit, 0, 2147483647)) return '分配组上限须为整数，范围 0 到 2147483647。';
  if (!integerIn(value.intervalTicks, 0, 72000)) return '分配组间隔须为整数，范围 0 到 72000。';
  if ('itemOrder' in value) {
    if (!denseList(value.itemOrder, 1, 16)) return 'itemOrder 须为含 1 到 16 个物品 ID 的有序数组。';
    const seen = new Set<string>();
    for (const [index, id] of value.itemOrder.entries()) {
      if (!itemId(id)) return 'itemOrder[' + (index + 1) + '] 须为小写注册 ID。';
      if (seen.has(id)) return 'itemOrder 物品 ID 重复：' + id;
      seen.add(id);
    }
  }
  if (!denseList(value.members, 2, 64))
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

/** Shared between final-state validation and the editor. Compare by ID, never local row position. */
export function distributionItemIssues(d: Distribution, first: Pipe, pipe: Pipe): string[] {
  if (pipe.mode === 'container') return ['按容器管道不能加入分配组。'];
  if (!pipe.itemRules) return d.itemOrder || first.itemRules ? ['单物品管道不能使用 itemOrder 或与多物品管道混用。'] : [];
  if (!d.itemOrder) return ['多物品分配组必须指定 itemOrder，不能混用单物品管道。'];
  if (!first.itemRules) return ['多物品管道不能与单物品管道混用。'];
  const errors: string[] = [];
  const reserves = new Map(first.itemRules.map(row => [row.itemId, row.reserve]));
  const items = new Set(pipe.itemRules.map(row => row.itemId));
  for (const id of d.itemOrder) if (!items.has(id)) errors.push('多物品规则缺少 itemOrder 中的 ' + id);
  for (const row of pipe.itemRules) {
    const id = row.itemId;
    if (!d.itemOrder.includes(id)) errors.push('itemOrder 未包含 ' + id);
    if (reserves.has(id) && row.reserve !== reserves.get(id))
      errors.push(id + ' 来源保留量 reserve 不一致：' + row.reserve + '，' + first.id + ' 为 ' + reserves.get(id));
    if (d.mode === 'balance' && row.enabled && !(row.refillTo > 0))
      errors.push(id + ' 库存均衡须启用补货，refillTo 必须大于 0');
  }
  return errors;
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

/** A singleton or a disabled member pauses dispatch, but is valid to save. */
export function recipeGroupError(pipes: PipeMap): FactoryValidationIssue | undefined {
  const groups = new Map<string, {first: Pipe; items: Set<string>}>();
  for (const pipe of Object.values(pipes)) {
    const id = pipe.recipeId;
    if (!id) continue;
    const group = groups.get(id) ?? {first: pipe, items: new Set<string>()};
    groups.set(id, group);
    const {first, items} = group;
    const issue = (reason: string) => ({path: 'pipes.' + pipe.id, message: '配方组 ' + id + '：' + reason});
    if (items.size >= 8) return issue('最多 8 条管道。');
    if (items.has(pipe.stockItem!)) return issue('物品注册 ID 重复：' + pipe.stockItem);
    items.add(pipe.stockItem!);
    if (first.to !== pipe.to || (first.priority ?? 0) !== (pipe.priority ?? 0) ||
        (first.intervalTicks ?? 0) !== (pipe.intervalTicks ?? 0) || (first.rotate ?? true) !== (pipe.rotate ?? true) ||
        (first.skipOffline ?? false) !== (pipe.skipOffline ?? false))
      return issue('目标、优先级、运输间隔、轮换和跳过离线设置必须一致。');
  }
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
  const numbered = new Map<Group, boolean>();
  function hasNumbers(group: Group) {
    if (!numbered.has(group)) numbered.set(group, isNumberedItemGroup(group));
    return numbered.get(group)!;
  }
  for (const [pipeId, pipe] of Object.entries(factory.pipes)) {
    const from = factory.groups[pipe.from], to = factory.groups[pipe.to];
    if (pipe.mode === 'container' && from && to && Object.prototype.hasOwnProperty.call(factory.groups, pipe.from) &&
        Object.prototype.hasOwnProperty.call(factory.groups, pipe.to) && (!hasNumbers(from) || !hasNumbers(to))) {
      issues.push({ path: 'pipes.' + pipeId, message: '按容器模式仅支持普通编号物品槽，不支持流体或包裹。' });
    } else if ((pipe.itemRules || pipe.stockItem || pipe.refillBelow || pipe.refillTo || pipe.reserve || pipe.intervalTicks) &&
        from && to && Object.prototype.hasOwnProperty.call(factory.groups, pipe.from) &&
        Object.prototype.hasOwnProperty.call(factory.groups, pipe.to) && (!isItem(from) || !isItem(to))) {
      issues.push({ path: 'pipes.' + pipeId, message: '智能物流仅支持普通物品管道，不支持流体或包裹。' });
    }
    if (!Object.prototype.hasOwnProperty.call(factory.groups, pipe.from)) issues.push({ path: `pipes.${pipeId}.from`, message: `References missing group ${pipe.from}` });
    if (!Object.prototype.hasOwnProperty.call(factory.groups, pipe.to)) issues.push({ path: `pipes.${pipeId}.to`, message: `References missing group ${pipe.to}` });
  }
  const recipeIssue = recipeGroupError(factory.pipes);
  if (recipeIssue) issues.push(recipeIssue);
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
      distributionItemIssues(distribution, first, pipe).forEach(problem);
      if (first.from !== pipe.from) problem('同组来源须相同。');
      if ((first.priority ?? 0) !== (pipe.priority ?? 0)) problem('同组优先级须相同。');
      if ((first.stockItem ?? '') !== (pipe.stockItem ?? '') || (first.reserve ?? 0) !== (pipe.reserve ?? 0))
        problem('同组计数物品和来源保留量须相同。');
      if (pipe.from === pipe.to || targets.has(pipe.to)) problem('目标不能与来源或同组其他目标重复。');
      targets.add(pipe.to);
      if (!pipe.itemRules && distribution.mode === 'balance' && (!pipe.stockItem || !pipe.refillBelow || !pipe.refillTo))
        problem('库存均衡须启用补货。');
    }
  }
  return issues;
}
