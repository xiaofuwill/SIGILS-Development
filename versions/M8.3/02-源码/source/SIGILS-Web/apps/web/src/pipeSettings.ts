import type { Pipe } from '../../../packages/factory-model/src/index';
import { pipeControlError } from '../../../packages/factory-model/src/index';

export function policyDraft(p?: Pipe) {
  const refillEnabled = !!(p?.refillBelow || p?.refillTo);
  const reserveEnabled = !!p?.reserve;
  return {
    refillEnabled, reserveEnabled, intervalEnabled: !!p?.intervalTicks,
    stockItem: refillEnabled || reserveEnabled ? p?.stockItem ?? '' : '',
    refillBelow: p?.refillBelow ? String(p.refillBelow) : '',
    refillTo: p?.refillTo ? String(p.refillTo) : '',
    reserve: p?.reserve ? String(p.reserve) : '',
    intervalTicks: p?.intervalTicks ? String(p.intervalTicks) : '',
  };
}
export type PolicyDraft = ReturnType<typeof policyDraft>;

export const pipeDraft = (p?: Pipe) => ({
  enabled: p?.enabled !== false,
  priority: String(p?.priority ?? 0),
  limit: String(p?.limit ?? 0),
  policy: policyDraft(p),
});

function positive(value: string, name: string): number {
  if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 2147483647)
    throw new Error(name + '须为 1 到 2147483647 的整数；如需关闭，请取消勾选。');
  return Number(value);
}

// Check the complete policy before reducing it to a partial PipeEdit. A disabled
// control must explicitly clear its previous value, not just omit it on the wire.
export function policyEdits(pipe: Pipe, draft: PolicyDraft): Partial<Pipe> {
  if (pipe.itemRules && (draft.refillEnabled || draft.reserveEnabled))
    throw new Error('多物品管道不能设置单物品补货或来源保留。');
  const stockItem = draft.refillEnabled || draft.reserveEnabled ? draft.stockItem : '';
  const values = {
    refillBelow: draft.refillEnabled ? positive(draft.refillBelow, '补货启动值') : 0,
    refillTo: draft.refillEnabled ? positive(draft.refillTo, '补货目标值') : 0,
    reserve: draft.reserveEnabled ? positive(draft.reserve, '来源保留量') : 0,
    intervalTicks: draft.intervalEnabled ? positive(draft.intervalTicks, '运输间隔') : 0,
  };
  const problem = pipeControlError({ stockItem, ...values });
  if (problem) throw new Error(problem);
  const edits: Partial<Pipe> = {};
  if (stockItem !== (pipe.stockItem ?? '')) edits.stockItem = stockItem;
  for (const key of Object.keys(values) as (keyof typeof values)[]) {
    if (values[key] !== (pipe[key] ?? 0)) edits[key] = values[key];
  }
  return edits;
}

type TransportDraft = Omit<ReturnType<typeof pipeDraft>, 'policy'> & { policy?: PolicyDraft };
export function transportEdits(pipe: Pipe, draft: TransportDraft, itemRoute = true): Partial<Pipe> {
  const values = { priority: draft.priority.trim() || '0', limit: draft.limit.trim() || '0' };
  if (!/^-?\d+$/.test(values.priority)) throw new Error('优先级须为整数，范围 -1000 到 1000。');
  if (!/^\d+$/.test(values.limit)) throw new Error('单次数量须为非负整数，0 表示不限。');
  const { enabled } = draft;
  const priority = Number(values.priority), limit = Number(values.limit);
  const problem = pipeControlError({ enabled, priority, limit });
  if (problem) throw new Error(problem);
  return {
    ...(enabled !== (pipe.enabled ?? true) ? { enabled } : {}),
    ...(priority !== (pipe.priority ?? 0) ? { priority } : {}),
    ...(limit !== (pipe.limit ?? 0) ? { limit } : {}),
    ...(itemRoute && draft.policy ? policyEdits(pipe, draft.policy) : {}),
  };
}
