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

// Scope the cache to one confirmed factory: a 63k-slot source is inspected once,
// not once per member, keystroke or stock sample. Ignore this group's old membership.
export function distributionChecks(factory: Factory, id: string) {
  const owners = new Map<string, string>();
  for (const [otherId, group] of Object.entries(factory.distributions ?? {})) {
    if (otherId !== id) for (const { pipeId } of group.members) owners.set(pipeId, group.name + ' (' + otherId + ')');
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
    if (malformed) errors.push(malformed);
    if (!d.name.trim() && d.name) errors.push('组名不能只有空白。');
    let first: Pipe | undefined;
    let firstValid = false;
    const targets = new Map<string, string>();
    for (const [index, { pipeId }] of d.members.entries()) {
      const saved = pipe(pipeId);
      const rules = tables?.get(pipeId);
      const p = saved && rules ? { ...saved, itemRules: rules } : saved;
      const label = '#' + (index + 1) + ' ' + (p?.nickname ? p.nickname + ' (' + pipeId + ')' : pipeId);
      const reasons: string[] = [];
      if (owners.has(pipeId)) reasons.push('已属于分配组 ' + owners.get(pipeId));
      if (!p) reasons.push('管道不存在');
      else {
        const control = pipeControlError(p);
        if (!first) { first = p; firstValid = !control; }
        if (control) reasons.push(control);
        // Only the matrix can reconcile differences between two valid rule tables.
        // Never waive ownership, endpoints, legacy/multi mixing or malformed input.
        const repairable = preflight && d.itemOrder && first.itemRules && p.itemRules;
        if (!repairable && !malformed && !control && firstValid) reasons.push(...distributionItemIssues(d, first, p));
        const source = endpoint(p.from), target = endpoint(p.to);
        if (source) reasons.push('来源 ' + p.from + ' ' + source);
        if (target) reasons.push('目标 ' + p.to + ' ' + target);
        if (p.from === p.to) reasons.push('目标与来源相同');
        if (targets.has(p.to)) reasons.push('目标 ' + p.to + ' 与 ' + targets.get(p.to) + ' 重复');
        else targets.set(p.to, pipeId);
        const reference = first.id;
        const compare = (field: string, actual: string | number, expected: string | number) => {
          if (actual !== expected) reasons.push(field + '不一致：' + actual + '，' + reference + ' 为 ' + expected);
        };
        compare('来源', p.from, first.from);
        compare('优先级', p.priority ?? 0, first.priority ?? 0);
        compare('计数物品', p.stockItem || '未设', first.stockItem || '未设');
        compare('来源保留量', p.reserve ?? 0, first.reserve ?? 0);
        if (!p.itemRules && d.mode === 'balance' && (!p.stockItem || !p.refillBelow || !p.refillTo))
          reasons.push('库存均衡须在单管启用补货，指定计数物品和 0 < 启动值 < 目标值');
      }
      if (reasons.length) errors.push(label + '：' + reasons.join('；'));
    }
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
