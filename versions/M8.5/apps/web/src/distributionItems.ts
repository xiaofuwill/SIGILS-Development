import { itemId, type Distribution, type Factory, type ItemRule, type Pipe } from '../../../packages/factory-model/src/index';
import type { BatchRequest } from '../../../packages/protocol/src/index';
import { integer } from './distributionEdit';

export type CellDraft = { enabled: boolean; refillBelow: string; refillTo: string; limit: string };
export type ItemEdits = {
  reserves: Record<string, string>;
  cells: Record<string, Record<string, CellDraft>>;
  excluded: string[];
};
export const emptyItems: ItemEdits = { reserves: {}, cells: {}, excluded: [] };
export type TableChange = { pipeId: string; itemRules: ItemRule[] };

export function addProblem(value: string, order: string[]) {
  if (!itemId(value)) return '请输入小写注册 ID，最多 256 个字符。';
  if (order.includes(value)) return '组内已有此 ID。';
  if (order.length >= 16) return '每组最多 16 种，请先移除其他物品。';
  return '';
}

// Full refreshes can reorder object keys; only semantic edits invalidate the snapshot.
export function ruleKey(rows?: ItemRule[]) {
  return JSON.stringify(rows?.map(r=>[r.itemId,r.enabled,r.reserve,r.refillBelow,r.refillTo,r.limit,r.match,
    r.conditions.map(c=>[c.side,c.itemId,c.op,c.value])]));
}

function cellOf(row?: ItemRule): CellDraft {
  return { enabled: row?.enabled ?? false, refillBelow: String(row?.refillBelow ?? 0),
    refillTo: String(row?.refillTo ?? 0), limit: String(row?.limit ?? 0) };
}

// The local table must never be sorted by group order: it will be used on dissolution.
// Add missing rows disabled, without copying a different member's conditions or thresholds.
export function projectItems(factory: Factory, group: Distribution, edits: ItemEdits) {
  const order = group.itemOrder ?? [];
  const members = group.members.map(({pipeId}) => {
    const pipe = factory.pipes[pipeId];
    return {pipeId, pipe, saved: new Map(pipe?.itemRules?.map(row => [row.itemId, row]))};
  });
  const allIds = new Set(order);
  for (const {saved} of members) for (const id of saved.keys()) allIds.add(id);
  const items = Array.from(allIds, id => {
    const cells = members.map(({pipeId, pipe, saved}) => {
      const before = saved.get(id);
      const value = edits.cells[id]?.[pipeId] ?? cellOf(before);
      return {pipeId, pipe, before, value};
    });
    const values = [...new Set(cells.flatMap(c => c.before ? [c.before.reserve] : []))];
    const reserve = edits.reserves[id] ?? (values.length > 1 ? '' : String(values[0] ?? 0));
    const index = order.indexOf(id);
    return {id, index, cells, reserve, values, missing: cells.filter(c => !c.before).length,
      unresolved: index < 0 && !edits.excluded.includes(id)};
  });
  const issues: string[] = [];
  const tables = new Map<string, ItemRule[]>();
  const changes: TableChange[] = [];
  for (const item of items) {
    if (item.unresolved) issues.push(item.id + ' 未列入组序，请选择加入或从全组移除。');
    if (item.index >= 0 && item.reserve === '') issues.push(item.id + ' 请指定全组统一保留量。');
  }
  members.forEach(({pipeId, pipe, saved}, i) => {
    if (!pipe?.itemRules) return; // Legacy members are rejected by the shared validator.
    const local = [...saved.keys()].filter(id => order.includes(id));
    local.push(...order.filter(id => !saved.has(id)));
    const itemRules = local.map(itemId => {
      const item = items.find(it => it.id === itemId)!;
      const {before, value} = item.cells[i]!;
      const base: ItemRule = before ?? {itemId, enabled:false, reserve:0, limit:0,
        refillBelow:0, refillTo:0, match:'all', conditions:[]};
      return {...base, enabled:value.enabled, reserve:integer(item.reserve), limit:integer(value.limit),
        refillBelow:integer(value.refillBelow), refillTo:integer(value.refillTo)};
    });
    tables.set(pipeId, itemRules);
    if (JSON.stringify(itemRules) !== JSON.stringify(pipe.itemRules)) changes.push({pipeId,itemRules});
  });
  return {items, tables, changes, issues};
}
export type ItemProjection = ReturnType<typeof projectItems>;

export function itemBatch(distributionId: string, creating: boolean, distribution: Distribution, changes: TableChange[]): BatchRequest {
  const requests: BatchRequest['requests'] = changes.map(({pipeId,itemRules}) => ({
    type:'PipeEdit', reqId:crypto.randomUUID(), pipeId, edits:{itemRules},
  }));
  requests.push({type:creating?'DistributionAdd':'DistributionEdit', reqId:crypto.randomUUID(), distributionId, distribution});
  return {type:'BatchRequest', reqId:crypto.randomUUID(), requests};
}

export function memberLabel(p: Pipe | undefined, id: string) {
  return p?.nickname ? p.nickname + ' (' + id + ')' : id;
}
export function independent(factory: Factory, ids: string[]) {
  return ids.map(id => {
    const p = factory.pipes[id];
    return memberLabel(p,id) + ' → ' + (p?.to ?? '未知目标') + '：' + (!p ? '管道不存在' :
      p.enabled === false ? '保持禁用' : p.itemRules && !p.itemRules.some(r=>r.enabled) ? '独立执行，所有行已禁用' : '恢复独立执行');
  });
}

function line(row?: ItemRule) {
  if (!row) return '无此项';
  return [row.enabled ? '启用' : '禁用', '保留 ' + row.reserve,
    row.refillBelow ? '低于 ' + row.refillBelow + ' 补至 ' + row.refillTo : '不补货',
    '上限 ' + (row.limit || '不限'), '条件 ' + row.conditions.length + ' 条'].join('，');
}

export function previewItems(factory: Factory, initial: Distribution, existing: boolean, next: Distribution, plan: ItemProjection) {
  const details = ['组序：' + (existing ? initial.itemOrder?.join(' → ') : '未建组') + ' ⇒ ' + next.itemOrder?.join(' → '),
    '保留现有行的本地顺序和条件。新增行追加到末尾；移除行将删除其条件。'];
  const ids = new Set(next.members.map(m => m.pipeId));
  next.members.forEach(({pipeId,weight}, index) => {
    const pipe = factory.pipes[pipeId];
    const after = plan.tables.get(pipeId);
    const oldIndex = existing ? initial.members.findIndex(m=>m.pipeId===pipeId) : -1;
    const old = oldIndex < 0 ? '未入组' : '#' + (oldIndex + 1) + ' 权重 ' + initial.members[oldIndex]!.weight;
    details.push(memberLabel(pipe,pipeId) + ' → ' + pipe?.to + '：' + old + ' ⇒ #' + (index + 1) + ' 权重 ' + weight +
      (pipe?.enabled === false ? ' · 单管禁用' : '') + (plan.changes.some(c=>c.pipeId===pipeId) ? ' · 整表替换' : ' · 规则不变'));
    for (const {id} of plan.items) {
      const a = pipe?.itemRules?.find(r=>r.itemId===id), b = after?.find(r=>r.itemId===id);
      if (JSON.stringify(a) !== JSON.stringify(b)) details.push(pipeId + ' · ' + id + '：' + line(a) + ' ⇒ ' + line(b));
    }
  });
  if (existing) details.push(...independent(factory,initial.members.filter(m=>!ids.has(m.pipeId)).map(m=>m.pipeId)));
  return details;
}
