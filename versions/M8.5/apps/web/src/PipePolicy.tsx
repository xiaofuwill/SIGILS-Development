import type { PolicyDraft } from './pipeSettings';

type Props = {
  draft: PolicyDraft;
  onChange: (next: PolicyDraft) => void;
  disabled: boolean;
  itemRoute: boolean;
  ruleCount?: number;
  recipe?: boolean;
};

export function PipePolicy({ draft, onChange, disabled, itemRoute, recipe, ruleCount = 0 }: Props) {
  if (!itemRoute) return <p className="muted">智能物流仅支持普通物品管道，流体和包裹暂不支持。</p>;
  const stockEnabled = draft.refillEnabled || draft.reserveEnabled;
  const count = [draft.refillEnabled, draft.reserveEnabled, draft.intervalEnabled].filter(Boolean).length;
  function change(patch: Partial<PolicyDraft>) {
    const next = { ...draft, ...patch };
    if (!next.refillEnabled) next.refillBelow = next.refillTo = '';
    if (!next.reserveEnabled) next.reserve = '';
    if (!next.intervalEnabled) next.intervalTicks = '';
    if (!next.refillEnabled && !next.reserveEnabled) next.stockItem = '';
    onChange(next);
  }
  function numberInput(key: 'refillBelow' | 'refillTo' | 'reserve' | 'intervalTicks', id: string, label: string, example: string, enabled: boolean) {
    return <label className="field-label">{label}
      <input id={id} className="filter-input" inputMode="numeric" placeholder={example} disabled={disabled || !enabled}
        value={draft[key]} onChange={event => change({ [key]: event.target.value })} />
    </label>;
  }
  return <details id="pipe-policy" className="pipe-policy">
    <summary>智能物流 · 库存与间隔 <span>{ruleCount ? '多物品 · ' + ruleCount + ' 项' : count ? '已开启 ' + count + ' 项' : '已关闭'}</span></summary>
    {recipe ? <div className="muted">配方协同不支持补货或保留，可设置同组间隔。</div> : ruleCount ? <div className="muted">整管上限和间隔由所有物品共用。</div> : <>
    <label className="transport-toggle"><input id="pipe-refill-enabled" type="checkbox" disabled={disabled}
      checked={draft.refillEnabled} onChange={event => change({ refillEnabled: event.target.checked })} />目标补货</label>
    <div className="transport-numbers">
      {numberInput('refillBelow', 'pipe-refill-below', '低于（件）', '如 16', draft.refillEnabled)}
      {numberInput('refillTo', 'pipe-refill-to', '补至（件）', '如 64', draft.refillEnabled)}
    </div>
    <label className="transport-toggle"><input id="pipe-reserve-enabled" type="checkbox" disabled={disabled}
      checked={draft.reserveEnabled} onChange={event => change({ reserveEnabled: event.target.checked })} />来源保留</label>
    {numberInput('reserve', 'pipe-reserve', '至少保留（件）', '如 512', draft.reserveEnabled)}
    <label className="field-label">计数物品（补货或保留必填）
      <input id="pipe-stock-item" className="filter-input" placeholder="minecraft:iron_ingot" spellCheck={false}
        disabled={disabled || !stockEnabled} value={draft.stockItem} onChange={event => change({ stockItem: event.target.value })} />
    </label>
    <div className="muted">开启补货或保留时，只运输指定注册 ID 的物品，且仍须通过下方过滤条件。</div>
    </>}
    <label className="transport-toggle"><input id="pipe-interval-enabled" type="checkbox" disabled={disabled}
      checked={draft.intervalEnabled} onChange={event => change({ intervalEnabled: event.target.checked })} />独立运输间隔</label>
    {numberInput('intervalTicks', 'pipe-interval-ticks', '最小间隔（游戏刻）', '如 20', draft.intervalEnabled)}
    <div className="muted">正常速度下 20 刻约 1 秒。关闭后沿用原调度。</div>
  </details>;
}
