import type { Pipe, PipeMode } from '../../../packages/factory-model/src/index';
import { pipeControlError } from '../../../packages/factory-model/src/index';

export function policyDraft(p?: Pipe) {
  const refillEnabled = !!(p?.refillBelow || p?.refillTo);
  const reserveEnabled = !!p?.reserve;
  return {
    refillEnabled, reserveEnabled, intervalEnabled: !!p?.intervalTicks,
    stockItem: refillEnabled || reserveEnabled ? p?.stockItem ?? '' : '',
    // A dormant stock ID still identifies a distribution. A recipe ingredient
    // instead belongs to the mode and must disappear when that mode is cleared.
    dormantId: !refillEnabled && !reserveEnabled && !p?.recipeId ? p?.stockItem ?? '' : '',
    refillBelow: p?.refillBelow ? String(p.refillBelow) : '',
    refillTo: p?.refillTo ? String(p.refillTo) : '',
    reserve: p?.reserve ? String(p.reserve) : '',
    intervalTicks: p?.intervalTicks ? String(p.intervalTicks) : '',
  };
}
export type PolicyDraft = ReturnType<typeof policyDraft>;

export const pipeModeNames = {natural:'自然', spread:'分散', container:'按容器'} satisfies Record<PipeMode,string>;

export function modeDraft(p?: Pick<Pipe, 'mode' | 'perContainerLimit' | 'rotate' | 'skipOffline' | 'recipeId' | 'recipeRatio' | 'stockItem'>) {
  const mode: PipeMode = p?.mode ?? 'natural';
  return {
    mode,
    perContainerLimit: mode === 'container' ? String(p?.perContainerLimit ?? '') : '64',
    rotate: mode === 'container' ? p?.rotate ?? true : true,
    skipOffline: p?.skipOffline ?? false,
    recipeId: p?.recipeId ?? '',
    recipeRatio: String(p?.recipeRatio || 1),
    recipeItem: p?.recipeId ? p.stockItem ?? '' : '',
  };
}

export function modeEdits(pipe: Pipe, draft: ReturnType<typeof modeDraft>): Partial<Pipe> {
  const {mode, rotate} = draft;
  const skipOffline = mode === 'container' && draft.skipOffline;
  const recipeId = mode === 'container' ? draft.recipeId : '';
  const recipeRatio = recipeId ? positive(draft.recipeRatio, '配方份数') : 0;
  const changes = {
    ...(skipOffline !== (pipe.skipOffline ?? false) ? {skipOffline} : {}),
    ...(recipeId !== (pipe.recipeId ?? '') ? {recipeId} : {}),
    ...(recipeRatio !== (pipe.recipeRatio ?? 0) ? {recipeRatio} : {}),
  };
  if (mode !== 'container') {
    if (pipe.mode === 'container') return {mode, perContainerLimit:0, rotate:false, ...changes};
    return mode === (pipe.mode ?? 'natural') ? {} : {mode};
  }
  const perContainerLimit = /^\d+$/.test(draft.perContainerLimit) ? Number(draft.perContainerLimit) : NaN;
  const problem = pipeControlError({mode, perContainerLimit, rotate, skipOffline, recipeId, recipeRatio,
    stockItem: recipeId ? draft.recipeItem : ''});
  if (problem) throw Error(problem);
  if (pipe.mode !== 'container') return {mode, perContainerLimit, rotate, ...changes};
  return {
    ...changes,
    ...(perContainerLimit !== pipe.perContainerLimit ? {perContainerLimit} : {}),
    ...(rotate !== (pipe.rotate ?? true) ? {rotate} : {}),
  };
}

export const pipeDraft = (p?: Pipe) => ({
  ...modeDraft(p),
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
export function policyEdits(pipe: Pipe, draft: PolicyDraft, recipeItem = ''): Partial<Pipe> {
  if (pipe.itemRules && (draft.refillEnabled || draft.reserveEnabled))
    throw new Error('多物品管道不能设置单物品补货或来源保留。');
  const stockItem = draft.refillEnabled || draft.reserveEnabled ? draft.stockItem : recipeItem || draft.dormantId;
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

type TransportDraft = Pick<ReturnType<typeof pipeDraft>, 'enabled' | 'priority' | 'limit'> &
  { policy?: PolicyDraft } & (ReturnType<typeof modeDraft> | { mode?: never });
export function transportEdits(pipe: Pipe, draft: TransportDraft, itemRoute = true, filter = pipe.filter ?? ''): Partial<Pipe> {
  if (draft.mode === 'container' && (!itemRoute || pipe.itemRules)) throw Error('按容器模式仅支持普通单物品管道。');
  const values = { priority: draft.priority.trim() || '0', limit: draft.limit.trim() || '0' };
  if (!/^-?\d+$/.test(values.priority)) throw new Error('优先级须为整数，范围 -1000 到 1000。');
  if (!/^\d+$/.test(values.limit)) throw new Error('单次数量须为非负整数，0 表示不限。');
  const { enabled } = draft;
  const priority = Number(values.priority), limit = Number(values.limit);
  const problem = pipeControlError({ enabled, priority, limit });
  if (problem) throw new Error(problem);
  const edits = {
    ...(draft.mode !== undefined ? modeEdits(pipe, draft) : {}),
    ...(enabled !== (pipe.enabled ?? true) ? { enabled } : {}),
    ...(priority !== (pipe.priority ?? 0) ? { priority } : {}),
    ...(limit !== (pipe.limit ?? 0) ? { limit } : {}),
    ...(itemRoute && draft.policy ? policyEdits(pipe, draft.policy,
      draft.mode === 'container' && draft.recipeId ? draft.recipeItem : '') : {}),
  };
  // Policy changes must explicitly clear a legacy skipOffline flag. The
  // server contract rejects the mixed state; do not rely on visual disabling.
  if (itemRoute && draft.policy && (draft.policy.reserveEnabled || draft.policy.refillEnabled) &&
      (edits.skipOffline ?? pipe.skipOffline ?? false)) edits.skipOffline = false;
  const issue = pipeControlError({...pipe, ...edits, filter});
  if (issue) throw Error(issue);
  return edits;
}
