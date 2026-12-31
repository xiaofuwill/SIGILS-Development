import {
  distributionError, distributionItemIssues, isDistributionId, isPackageGroup, pipeControlError,
  type Distribution, type Factory, type Pipe, type ItemRule,
} from '../../../packages/factory-model/src/index';
import type { StockSample } from './monitor';

export type DistributionDraft = Omit<Distribution, 'limit' | 'intervalTicks' | 'members'> & {
  limit: string;
  intervalTicks: string;
  members: { pipeId: string; weight: string }[];
};

export function draftOf(d: Distribution): DistributionDraft {
  return {
    name: d.name, mode: d.mode, enabled: d.enabled, limit: String(d.limit), intervalTicks: String(d.intervalTicks),
    ...(d.itemOrder ? { itemOrder: [...d.itemOrder] } : {}),
    members: d.members.map(({ pipeId, weight }) => ({ pipeId, weight: String(weight) })),
  };
}

// Invalid input stays editable and fails the shared wire validator, never silently becoming 0.
export function integer(text: string) {
  return /^[0-9]+$/.test(text) ? Number(text) : NaN;
}

export function draftValue(d: DistributionDraft): Distribution {
  return {
    name: d.name, mode: d.mode, enabled: d.enabled, limit: integer(d.limit), intervalTicks: integer(d.intervalTicks),
    ...(d.itemOrder ? { itemOrder: [...d.itemOrder] } : {}),
    members: d.members.map(({ pipeId, weight }) => ({ pipeId, weight: integer(weight) })),
  };
}

export function moveMember(d: DistributionDraft, from: number, to: number): DistributionDraft {
  if (from === to || !d.members[from] || !d.members[to]) return d;
  const members = d.members.slice();
  members.splice(to, 0, ...members.splice(from, 1));
  return { ...d, members };
}

function own<T>(map: Record<string, T>, key: string): T | undefined {
  return Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined;
}

// Controller diagnostics can also contain raw IDs. Keep the original receipt
// intact and use the submitted order, including unsaved additions and moves.
export function distributionFailure(message: string, factory: Factory, memberIds: readonly string[] = []) {
  return message.replace(/\b(?:dist:)?[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\b|\b[\w.-]+(?::[\w.-]+)?:g\d+\b/gi, id => {
    const index = memberIds.indexOf(id);
    if (index >= 0) return '#' + (index + 1);
    const group = own(factory.groups, id);
    if (group) return group.nickname?.trim() || (group.fluid ? '液体槽' : '物品槽');
    if (id.startsWith('dist:')) return own(factory.distributions ?? {}, id)?.name || '分配组';
    if (/:g\d+$/i.test(id)) return id.split(':').length > 2 ? '容器' : id;
    return own(factory.pipes, id)?.nickname?.trim() || '管道';
  });
}

// Scope the cache to one confirmed factory: a 63k-slot source is inspected once,
// not once per member, keystroke or stock sample. Ignore this group's old membership.
export function distributionChecks(factory: Factory, id: string) {
  const owners = new Map<string, string>();
  for (const [otherId, group] of Object.entries(factory.distributions ?? {})) {
    if (otherId !== id) for (const { pipeId } of group.members) owners.set(pipeId, group.name);
  }
  const endpoints = new Map<string, string>();
  function endpoint(key: string) {
    const cached = endpoints.get(key);
    if (cached !== undefined) return cached;
    const g = own(factory.groups, key);
    const reason = !g ? '不存在' : g.fluid ? '是流体槽' : !g.slots.length ? '没有可用槽位'
      : isPackageGroup(g) ? '是包裹设备' : '';
    endpoints.set(key, reason);
    return reason;
  }
  function pipe(pipeId: string) { return own(factory.pipes, pipeId); }
  function issues(d: Distribution, tables?: ReadonlyMap<string, ItemRule[]>, preflight = false) {
    const errors: string[] = [];
    if (!isDistributionId(id)) errors.push('无效的分配组 ID。');
    const malformed = distributionError(d);
    if (malformed) {
      // Only the weight and duplicate-member diagnostics include a raw pipe ID.
      const invalid = d.members.findIndex(m => malformed.startsWith(m.pipeId + ' 权重'));
      if (invalid >= 0) errors.push('#' + (invalid + 1) + '：权重须为 1 到 10000 的整数。');
      else if (malformed.startsWith('分配组成员重复：')) errors.push('分配组成员重复，请移出重复的管道。');
      else errors.push(malformed);
    }
    if (!d.name.trim() && d.name) errors.push('组名不能只有空白。');
    let first: Pipe | undefined;
    let firstValid = false;
    const targets = new Map<string, string>();
    let reference = '';
    const conflicts = new Map<string, string[]>();
    for (const [index, { pipeId }] of d.members.entries()) {
      const saved = pipe(pipeId);
      const rules = tables?.get(pipeId);
      const p = saved && rules ? { ...saved, itemRules: rules } : saved;
      const label = '#' + (index + 1);
      const reasons: string[] = [];
      if (owners.has(pipeId)) reasons.push('已属于分配组 ' + owners.get(pipeId));
      if (!p) reasons.push('管道不存在');
      else {
        const control = pipeControlError(p);
        if (!first) { first = p; reference = label; firstValid = !control; }
        if (control) reasons.push(control);
        // Only the matrix can reconcile differences between two valid rule tables.
        // Never waive ownership, endpoints, legacy/multi mixing or malformed input.
        const repairable = preflight && d.itemOrder && first.itemRules && p.itemRules;
        if (!repairable && !malformed && !control && firstValid) {
          for (const message of distributionItemIssues(d, first, p)) {
            reasons.push(message.replace('，' + first.id + ' 为 ', '，' + reference + ' 为 '));
          }
        }
        const source = endpoint(p.from), target = endpoint(p.to);
        if (source) reasons.push('来源' + source);
        if (target) reasons.push('目标' + target);
        if (p.from === p.to) reasons.push('目标与来源相同');
        if (targets.has(p.to)) reasons.push('目标与 ' + targets.get(p.to) + ' 重复');
        else targets.set(p.to, label);
        const compare = (field: string, actual: string | number, expected: string | number) => {
          if (actual !== expected) reasons.push('与 ' + reference + ' 的' + field + '不一致');
        };
        compare('来源', p.from, first.from);
        compare('优先级', p.priority ?? 0, first.priority ?? 0);
        compare('计数物品', p.stockItem || '未设', first.stockItem || '未设');
        compare('来源保留量', p.reserve ?? 0, first.reserve ?? 0);
        if (!p.itemRules && d.mode === 'balance' && (!p.stockItem || !p.refillBelow || !p.refillTo))
          reasons.push('库存均衡须在单管启用补货，指定计数物品和 0 < 启动值 < 目标值');
      }
      for (const reason of new Set(reasons)) {
        const members = conflicts.get(reason);
        if (members) members.push(label);
        else conflicts.set(reason, [label]);
      }
    }
    for (const [reason, members] of conflicts) errors.push(members.join('、') + '：' + reason);
    return errors;
  }
  return { issues, pipe };
}

export function distributionIssues(factory: Factory, id: string, d: Distribution): string[] {
  return distributionChecks(factory, id).issues(d);
}

/** A top-three summary proves absence only when there are no unlisted kinds. */
export function satisfaction(p: Pipe, sample?: StockSample) {
  if (!sample || sample.state !== 'ok' || sample.fluid || !p.stockItem || !p.refillTo || !p.refillBelow) return;
  const item = sample.items.find(i => i.name === p.stockItem);
  if (!item && sample.other !== 0) return;
  const count = item?.count ?? 0;
  return { count, percent: 100 * count / p.refillTo };
}

export function percentLabel(percent: number) {
  if (percent > 0 && percent < 0.1) return '<0.1%';
  if (percent < 100 && percent > 99.9) return '>99.9%';
  return Number(percent.toFixed(2)) + '%';
}
