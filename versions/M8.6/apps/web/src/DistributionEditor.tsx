import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { DISTRIBUTION_MODES, type Distribution, type DistributionMode, type Factory, type Pipe } from '../../../packages/factory-model/src/index';
import { endpointNames } from './navigation';
import { ConfirmDialog } from './components/ConfirmDialog';
import { distributionChecks, draftOf, draftValue, moveMember, percentLabel, satisfaction, type DistributionDraft } from './distributionEdit';
import type { StockSample } from './monitor';
import { DistributionMatrix } from './DistributionMatrix';
import { emptyItems, independent, previewItems, projectItems, ruleKey, type TableChange } from './distributionItems';
import './distributionEditor.css';

type Props = {
  factory: Factory;
  id: string;
  initial: Distribution;
  canWrite: boolean;
  onSubmit: (next: Distribution | null, changes?: TableChange[]) => void;
  onClose: () => void;
  stocks: Record<string, StockSample>;
  onDirtyChange?: (dirty: boolean) => void;
};

const modes: Record<DistributionMode, [string, string]> = {
  roundRobin: ['轮询', '跳过不可用目标，首个实收后结束本轮。下轮从下一位开始，均分机会而非件数。'],
  equal: ['平均', '按可用目标数整除。100 件分给 3 台，各收 33，余 1 留在来源，下轮重算。'],
  weighted: ['比例', '设定占比 = 权重 ÷ 全员权重之和。堵塞时按可用目标重分，恢复后不追补。'],
  balance: ['库存均衡', '按计数物品库存 ÷ 补货目标，从低到高补货。同率按成员顺序，库存未知不当作空仓。'],
  overflow: ['溢出', '每轮从第一位开始，未收部分依次交给后续目标。主目标恢复后重新优先。'],
};

type Prompt = 'close' | 'reset' | 'dissolve' | 'toggle' | 'preview';

function StockRate({ pipe, sample }: { pipe: Pipe; sample: StockSample | undefined }) {
  const rate = satisfaction(pipe, sample);
  return <div className="de-rate">满足率 <b>{rate ? percentLabel(rate.percent) : '未知'}</b>
    {rate && <> · {rate.count} / {pipe.refillTo} 件{sample?.manual && '（手动快照）'}</>}
    {pipe.refillBelow ? ' · 低于 ' + pipe.refillBelow + ' 补货' : ' · 未启用补货'}
  </div>;
}

export function DistributionEditor({ factory, id, initial, canWrite, onSubmit, onClose, stocks, onDirtyChange }: Props) {
  const existing = Object.prototype.hasOwnProperty.call(factory.distributions ?? {}, id);
  const [draft, setDraft] = useState(() => draftOf(initial));
  const [candidate, setCandidate] = useState('');
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [edits,setEdits] = useState(emptyItems);
  const [resetKey,setResetKey] = useState(0);
  const [openingPipes] = useState(() => factory.pipes);
  const next = useMemo(() => draftValue(draft), [draft]);
  const plan = useMemo(() => next.itemOrder ? projectItems(factory,next,edits) : undefined, [factory,next,edits]);
  const changed = JSON.stringify(draft) !== JSON.stringify(draftOf(initial)) || !!plan?.changes.length;
  const dirty = changed || !existing;
  const notify = useRef(onDirtyChange);
  useLayoutEffect(() => { notify.current = onDirtyChange; }, [onDirtyChange]);
  useLayoutEffect(() => { notify.current?.(dirty); }, [dirty]);
  useLayoutEffect(() => () => notify.current?.(false), []);
  useEffect(() => {
    if (!dirty) return;
    const guard = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [dirty]);

  const checks = useMemo(() => distributionChecks(factory, id), [factory, id]);
  const issues = useMemo(() => {
    const result = [...(plan?.issues ?? []), ...checks.issues(next,plan?.tables)];
    const moved=next.members.flatMap(({pipeId},i)=>{
      const before=openingPipes[pipeId], current=factory.pipes[pipeId];
      return before&&current&&(before.from!==current.from||before.to!==current.to)?['#'+(i+1)]:[];
    });
    if(moved.length)result.push(moved.join('、')+' 的管道端点已变化，请关闭草稿并重新打开核对。');
    if (plan && next.members.some(({pipeId})=>openingPipes[pipeId] !== factory.pipes[pipeId] &&
      ruleKey(openingPipes[pipeId]?.itemRules) !== ruleKey(factory.pipes[pipeId]?.itemRules)))
      result.push('已保存的成员规则发生变化，请关闭草稿并重新打开核对。');
    return result;
  }, [plan,checks,next,openingPipes,factory]);
  const ids = new Set(next.members.map(m => m.pipeId));
  const first = next.members.map(m => checks.pipe(m.pipeId)).find(p => p !== undefined);
  const choices = Object.values(factory.pipes).filter(p => !ids.has(p.id) && p.mode !== 'container');
  const choice = choices.find(p => p.id === candidate);
  const removed = existing ? initial.members.filter(m => !ids.has(m.pipeId)).length : 0;
  const validWeights = next.members.every(m => Number.isInteger(m.weight) && m.weight >= 1 && m.weight <= 10000);
  const sum = validWeights ? next.members.reduce((n, m) => n + m.weight, 0) : 0;
  const wait = draft.mode === 'equal' && next.limit > 0 && next.limit < ids.size;
  const disabled = !canWrite || !dirty || issues.length > 0;
  const names = useMemo(()=>endpointNames(factory),[factory]);
  const groupName = (key: string) => names.get(key) || factory.groups[key]?.nickname || key;
  const patch = (changes: Partial<DistributionDraft>) => { if (canWrite) setDraft({ ...draft, ...changes }); };
  const stopDrag = () => { setDrag(null); setOver(null); };
  function move(from: number, to: number) {
    if (canWrite) setDraft(moveMember(draft, from, to));
    stopDrag();
  }
  function accept() {
    setPrompt(null);
    if (prompt === 'close') onClose();
    if (prompt === 'reset') { setDraft(draftOf(initial)); setEdits(emptyItems); setResetKey(k=>k+1); setCandidate(''); }
    if (prompt === 'dissolve' && canWrite && existing) onSubmit(null);
    if (prompt === 'toggle' && !disabled) onSubmit(next);
    if (prompt === 'preview' && plan && !disabled) onSubmit(next,plan.changes);
  }
  const toggle = draft.enabled ? '恢复' : '暂停';
  const pauseNote = '暂停组会停发全部成员，不改变各管道的启停设置。';
  const removeNote = '移出的管道不会被删除，原启用的管道将独立运行。';
  const confirm = {
    preview: ['预览统一设置 · ' + next.name,
      modes[next.mode][0] + ' · ' + (next.enabled?'启用':'暂停') + ' · 组上限 ' + next.limit + ' · 间隔 ' + next.intervalTicks + ' 刻。影响 ' + ids.size +
      ' 条成员管道，替换 ' + (plan?.changes.length ?? 0) + ' 张规则表。' + (removed ? '移出 ' + removed + ' 条。' : '') +
      '一次批次提交，全部成功才生效。' + (!next.enabled ? pauseNote : existing && !initial.enabled ? '恢复后按组策略运输，单独禁用的成员仍禁用。' : ''), '确认并一次提交'],
    close: ['放弃未保存的配置？', '关闭后将丢弃此草稿，已确认的管道和分配组不变。', '放弃并关闭'],
    reset: ['重置分配配置？', '丢弃当前修改，恢复到' + (existing ? '已确认的配置。' : '建组时的初始值。'), '确认重置'],
    dissolve: ['解散「' + initial.name + '」？', '解散后不删除管道。即使组已暂停，原启用的成员也将恢复独立运输，禁用的仍禁用。', '确认解散'],
    toggle: [toggle + '分配组？', draft.enabled ? '恢复后按组策略运输，单独禁用的成员仍禁用。' : pauseNote, '确认' + toggle + '并保存'],
  } as const;

  return <div className="distribution-editor nodrag nopan nowheel" onKeyDown={event => {
    if (event.key === 'Delete' || event.key === 'Backspace') event.stopPropagation();
  }}>
    <div className="de-line">
      <span role="status" className={dirty ? 'de-warn' : 'muted'}>{dirty ? '● 未保存' : '已确认'}{!canWrite && ' · 只读'}</span>
      <label><input type="checkbox" checked={draft.enabled} disabled={!canWrite}
        onChange={e => patch({ enabled: e.target.checked })} /> 启用分配组</label>
    </div>
    {!draft.enabled && <div className="de-warn">{pauseNote}</div>}
    <label className="field-label">组名 · 最多 24 字，不支持 Emoji
      <input className="filter-input" value={draft.name} disabled={!canWrite} placeholder="例如：主线供料"
        onChange={e => patch({ name: e.target.value })} />
    </label>
    <div className="de-modes" role="group" aria-label="分配模式">
      {DISTRIBUTION_MODES.map(mode => <button type="button" key={mode} className="secondary-button"
        aria-pressed={draft.mode === mode} disabled={!canWrite} onClick={() => patch({ mode })}>{modes[mode][0]}</button>)}
    </div>
    <div className="de-tip">{next.itemOrder && draft.mode === 'roundRobin' ? '每种物品独立轮询，首个实收后结束该项，继续下一种。' : modes[draft.mode][1]}</div>
    <div className="de-pair">
      <label className="field-label">组上限（件/轮）
        <input className="filter-input" inputMode="numeric" value={draft.limit} disabled={!canWrite}
          onChange={e => patch({ limit: e.target.value })} />
      </label>
      <label className="field-label">组间隔（刻）
        <input className="filter-input" inputMode="numeric" value={draft.intervalTicks} disabled={!canWrite}
          onChange={e => patch({ intervalTicks: e.target.value })} />
      </label>
    </div>
    <div className="muted">0 不加限制 · {Number.isInteger(next.intervalTicks) && next.intervalTicks>0 ? next.intervalTicks+' 刻约 '+next.intervalTicks/20+' 秒' : '20 刻约 1 秒'} · 单管限制仍生效</div>
    {wait && <div className="de-warn" role="status">组上限 {next.limit} 小于成员数 {ids.size}。可用目标数若一直超过上限，将持续等待；请提高上限或改用轮询。</div>}
    {first && <div className="de-source">
      <div>来源 <strong title={first.from}>{groupName(first.from)}</strong> · 优先级 {first.priority ?? 0}</div>
      {next.itemOrder ? <div>组物品顺序：{next.itemOrder.join(' → ')}</div>
        : <div>计数物品 <code>{first.stockItem || '未设'}</code> · 保留 {first.reserve ?? 0} 件</div>}
    </div>}
    {plan && draft.itemOrder && <DistributionMatrix key={resetKey} plan={plan} order={draft.itemOrder} edits={edits} canWrite={canWrite}
      onChange={(itemOrder,items)=>{if(canWrite){setEdits(items);patch({itemOrder});}}}/>}
    <div className="de-line"><strong>成员 {draft.members.length} / 64</strong><span className="muted">拖动序号或用 ↑ ↓ 排序</span></div>
    <div className="de-add">
      <select aria-label="选择已有管道" className="filter-input" disabled={!canWrite || !choices.length || ids.size >= 64}
        value={choice?.id ?? ''} onChange={e => setCandidate(e.target.value)}>
        <option value="">{ids.size >= 64 ? '已达成员上限' : choices.length ? '选择已有管道…' : '没有更多管道'}</option>
        {choices.map(p => <option key={p.id} value={p.id}>{p.nickname || p.id} · {groupName(p.from)} → {groupName(p.to)}{p.nickname && ' (' + p.id + ')'}</option>)}
      </select>
      <button type="button" className="secondary-button" disabled={!canWrite || !choice || ids.size >= 64} onClick={() => {
        if (choice) patch({ members: [...draft.members, { pipeId: choice.id, weight: '1' }] });
        setCandidate('');
      }}>加入</button>
    </div>
    {issues.length > 0 && <div className="de-errors" role="alert">{issues.map((issue, i) => <div key={i}>{issue}</div>)}</div>}
    {existing && next.members.length<2 && <div className="de-warn">不足两条无法保存。可加入其他管道，或<button type="button" className="danger-button" disabled={!canWrite} onClick={()=>setPrompt('dissolve')}>确认解散分配组…</button></div>}
    {removed > 0 && <div className="de-warn">已移出 {removed} 条。{removeNote}</div>}
    {draft.members.map(({ pipeId, weight }, index) => {
      const p = checks.pipe(pipeId);
      const share = sum ? 100 * next.members[index]!.weight / sum : undefined;
      return <div key={pipeId} data-pipe-id={pipeId} className={'de-member' + (over === index ? ' de-over' : '')}
        onDragOver={event => {
          if (drag === null || !canWrite) return;
          event.preventDefault(); event.stopPropagation(); setOver(index);
        }} onDrop={event => {
          if (drag === null) return;
          event.preventDefault(); event.stopPropagation(); move(drag, index);
        }}>
        <div className="de-row">
          <span className="de-handle" title="拖动排序" draggable={canWrite} onDragEnd={stopDrag}
            onDragStart={event => {
              event.stopPropagation(); event.dataTransfer.effectAllowed = 'move';
              event.dataTransfer.setData('text/plain', pipeId); setDrag(index);
            }}>⠿ {index + 1}</span>
          <strong title={pipeId}>{p ? groupName(p.to) : '原管道已移除'}</strong>
          <button type="button" className="secondary-button" aria-label={'上移 ' + pipeId} disabled={!canWrite || index === 0} onClick={() => move(index, index - 1)}>↑</button>
          <button type="button" className="secondary-button" aria-label={'下移 ' + pipeId} disabled={!canWrite || index === draft.members.length - 1} onClick={() => move(index, index + 1)}>↓</button>
          <button type="button" className="secondary-button" aria-label={'移出 ' + pipeId} disabled={!canWrite}
            onClick={() => patch({ members: draft.members.filter((_, i) => i !== index) })}>移出</button>
        </div>
        {p && <div className="de-meta">{p.enabled === false && <b>单管禁用 · </b>}{p.nickname || p.id} · {p.limit ? p.limit + ' 件/轮' : '不限量'} · {p.intervalTicks || 0} 刻{!p.itemRules && ' · '+(p.filter || '无过滤')}</div>}
        {draft.mode === 'balance' && p && !p.itemRules && <StockRate pipe={p} sample={stocks[p.to]} />}
        {(draft.mode === 'weighted' || !validWeights) && <div className="de-weight">
          <label>权重 <input className="filter-input" inputMode="numeric" aria-label={'权重 ' + pipeId}
            disabled={!canWrite} value={weight} onChange={e => patch({ members: draft.members.map((m, i) => i === index ? { ...m, weight: e.target.value } : m) })} /></label>
          {draft.mode === 'weighted' && <><span className="de-track" aria-hidden="true"><span style={{ width: (share ?? 0) + '%' }} /></span>
            <b>{share === undefined ? '—' : percentLabel(share)}</b></>}
        </div>}
      </div>;
    })}
    <div className="muted">修改模式、成员、顺序或权重会重置组统计。所有更改在保存确认后生效。</div>
    <div className="de-actions">
      <button type="button" className="wide-button" disabled={disabled} onClick={() => {
        if (plan) setPrompt('preview');
        else if (existing && initial.enabled !== next.enabled) setPrompt('toggle');
        else onSubmit(next);
      }}>{plan ? '预览统一设置' : existing ? '保存配置' : '创建分配组'}</button>
      <button type="button" className="secondary-button" disabled={!changed || !canWrite} onClick={() => setPrompt('reset')}>重置</button>
      <button type="button" className="secondary-button" onClick={() => dirty ? setPrompt('close') : onClose()}>{plan && !existing?'返回逐管修改':'关闭'}</button>
      {existing && <button type="button" className="danger-button" disabled={!canWrite} onClick={() => setPrompt('dissolve')}>解散</button>}
    </div>
    {prompt && <ConfirmDialog title={confirm[prompt][0]} summary={confirm[prompt][1]} confirmLabel={confirm[prompt][2]}
      details={prompt === 'preview' && plan ? previewItems(factory,initial,existing,next,plan)
        : prompt === 'dissolve' ? ['解散将清除组统计，重建不会恢复。', ...independent(factory,initial.members.map(m=>m.pipeId)), ...(changed ? ['未保存的配置将丢弃。'] : [])]
        : prompt === 'toggle' ? ['将一并保存当前全部配置。', ...(removed ? [removeNote] : [])] : []}
      onAccept={accept} onCancel={() => setPrompt(null)} submitting={false} error=""
      disabledReason={(prompt === 'dissolve' && (!canWrite || !existing)) || ((prompt === 'toggle' || prompt === 'preview') && disabled) ? '当前不可写或配置已失效。' : null} />}
  </div>;
}
