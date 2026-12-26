import { PIPE_MODES, type Pipe } from '../../../packages/factory-model/src/index';
import { modeDraft, pipeModeNames } from './pipeSettings';

type Draft = ReturnType<typeof modeDraft>;
type Props = { stockPolicy?: boolean; draft: Draft; disabled: boolean; blocked: string; onChange: (value: Draft) => void };

export function RecipeStatus({pipes, id, recipeId, enabled}: {pipes:Record<string,Pipe>; id:string; recipeId:string; enabled:boolean}) {
  const others = Object.values(pipes).filter(p => p.id !== id && p.recipeId === recipeId);
  const reason = !others.length ? '单成员待配' : !enabled || others.some(p => p.enabled === false) ? '有成员停用' : '';
  return <div className="muted">配方组 {recipeId} · {others.length + 1}/8 条{reason && ' · ' + reason + '，整组等待，不会单独发送'}</div>;
}

export function PipeModeFields({ draft, disabled, blocked, onChange, stockPolicy }: Props) {
  return <>
    <label className="field-label">运输模式
      <select id="pipe-mode" className="filter-input" disabled={disabled} value={draft.mode}
        onChange={event => {
          const mode = PIPE_MODES.find(key => key === event.target.value);
          if (mode && !(mode === 'container' && blocked)) onChange({...modeDraft(), mode});
        }}>
        {PIPE_MODES.map(mode => <option key={mode} value={mode} disabled={mode === 'container' && !!blocked}>
          {pipeModeNames[mode]}
        </option>)}
      </select>
    </label>
    {blocked && <div className="muted">{blocked}</div>}
    {draft.mode === 'container' && <>
      <label className="field-label">每容器上限（件/轮）
        <input id="pipe-per-container-limit" className="filter-input" inputMode="numeric" required
          value={draft.perContainerLimit} disabled={disabled || !!blocked}
          onChange={event => onChange({...draft, perContainerLimit:event.target.value})} />
      </label>
      <label className="transport-toggle"><input type="checkbox" id="pipe-rotate" checked={draft.rotate}
        disabled={disabled || !!blocked} onChange={event => onChange({...draft, rotate:event.target.checked})} />轮换起始容器</label>
      <label className="transport-toggle"><input type="checkbox" id="pipe-skip-offline" checked={stockPolicy ? false : draft.skipOffline}
        disabled={disabled || !!blocked || !!stockPolicy} onChange={event => onChange({...draft,skipOffline:event.target.checked})}/>跳过已知离线目标</label>
      <div className="muted">仅跳过已确认缺失的目标，来源始终严格检查。补货或保留生效时禁止跳过。</div>
      <label className="field-label">配方组 ID（可选）
        <input className="filter-input" spellCheck={false} disabled={disabled || !!blocked || !!stockPolicy}
          placeholder="留空不协同，如 alloy_1" value={draft.recipeId}
          onChange={event => onChange({...draft,recipeId:event.target.value})}/>
      </label>
      {draft.recipeId && <>
        <label className="field-label">配方物品注册 ID<input className="filter-input" spellCheck={false} disabled={disabled || !!blocked}
          placeholder="minecraft:iron_ingot" value={draft.recipeItem} onChange={event => onChange({...draft,recipeItem:event.target.value})}/></label>
        <label className="field-label">最小份数<input className="filter-input" inputMode="numeric" disabled={disabled || !!blocked}
          value={draft.recipeRatio} onChange={event => onChange({...draft,recipeRatio:event.target.value})}/></label>
        <div className="muted">同厂同组需 2–8 种不同物品，目标、优先级、间隔、轮换和跳过设置一致。清空过滤后保存。按缺口优先补齐，非原子运输；份数不得超过两项有效上限。</div>
      </>}
      <div className="muted">每轮按物理目标累计实收，范围 1 至 2147483647。同一容器的多个槽位（含不连续槽位）共用上限，仍受整管上限约束。切回自然或分散后可转为多物品。</div>
    </>}
  </>;
}
