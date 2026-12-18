import { useEffect, useMemo, useRef, useState } from 'react';
import { DISTRIBUTION_MODES, type Distribution, type DistributionMode, type Factory, type Pipe } from '../../../packages/factory-model/src/index';
import type { DistributionSample, StockSample } from './monitor';
import { endpointNames } from './navigation';
import './distributionMonitor.css';

type State = DistributionSample['state'];
export const modeLabels: Record<DistributionMode, string> = {
  roundRobin: '轮询', equal: '平均', weighted: '比例', balance: '库存均衡', overflow: '溢出',
};
export const stateLabels: Record<State, string> = {
  idle: '空闲', moving: '运输中', waiting: '综合等待', unavailable: '无可用成员', paused: '组已暂停',
  disabled: '独立禁用', missing: '外设缺失', error: '执行异常', empty: '来源为空', filtered: '已过滤',
  satisfied: '达标待机', reserved: '来源保留', blocked: '阻塞',
};
const faults = new Set<State>(['error', 'missing', 'blocked', 'unavailable']);
const format = new Intl.NumberFormat('en-US', {maximumFractionDigits: 1}).format;
function percent(value: number) {
  if (value > 0 && value < 0.1) return '<0.1%';
  if (value > 99.9 && value < 100) return '>99.9%';
  return Number(value.toFixed(2)) + '%';
}

function StateTag({state}: {state: State | undefined}) {
  return <span className="dm-state" data-state={state} data-fault={!!state && faults.has(state)}>
    {state ? stateLabels[state] : '无样本'}
  </span>;
}

function Metrics({sample, count}: {sample: DistributionSample | undefined; count: number}) {
  return <span className="dm-metrics">
    <span>5 秒均速<b>{sample ? format(sample.recent5 / 5) + ' 件/秒' : '—'}</b></span>
    <span>60 秒实收<b>{sample ? format(sample.recent60) + ' 件' : '—'}</b></span>
    <span>累计实收<b>{sample ? format(sample.total) + ' 件' : '—'}</b></span>
    <span>上轮可用<b>{sample ? sample.available + ' / ' + count : '—'}</b></span>
  </span>;
}

function Share({label, value}: {label: string; value: number | undefined}) {
  return <div className="dm-share" data-received={label === '实收'}>
    <span>{label}</span>
    <span className="dm-track" aria-hidden="true">
      {value !== undefined && <span style={{width: Math.min(value, 100) + '%'}} />}
    </span>
    <b>{value === undefined ? '无样本' : percent(value)}</b>
  </div>;
}

function Satisfaction({pipe, stock}: {pipe: Pipe; stock: StockSample | undefined}) {
  if (!pipe.stockItem || !pipe.refillTo) return null;
  // Only the top three items are reported. An omitted item in a truncated summary is unknown.
  const count = stock?.state === 'ok' && !stock.fluid
    ? stock.items.find(row => row.name === pipe.stockItem)?.count ?? (stock.other ? undefined : 0)
    : undefined;
  const reason = stock?.state === 'manual' ? '需手动刷新' : stock?.state === 'missing' ? '外设缺失'
    : stock?.state === 'unavailable' ? '库存不可用' : stock?.other ? '摘要未列出' : '无库存样本';
  return <div className="dm-stock">
    满足率 {count === undefined ? '未知 · ' + reason : percent(count / pipe.refillTo * 100)}
    {' · '}{count === undefined ? '—' : format(count)} / {format(pipe.refillTo)} 件{stock?.manual && ' · 手动快照'}
    <div>{pipe.stockItem}</div>
  </div>;
}

function matchingSample(group: Distribution, sample: DistributionSample | undefined) {
  if (sample?.enabled === group.enabled && sample.members.length === group.members.length
    && group.members.every((m, i) => m.pipeId === sample.members[i]?.pipeId)) return sample;
}

function useEndpointLabel(factory: Factory) {
  return useMemo(() => {
    const names = endpointNames(factory);
    return (id: string) => names.get(id) || factory.groups[id]?.nickname || id;
  }, [factory]);
}

export function DistributionMonitor({factory, id, sample, stocks}: {
  factory: Factory; id: string; sample?: DistributionSample; stocks: Record<string, StockSample>;
}) {
  const label = useEndpointLabel(factory);
  const group = factory.distributions?.[id];
  if (!group) return <div className="dm-note">分配组不存在</div>;
  const data = matchingSample(group, sample);
  const source = factory.pipes[group.members[0]!.pipeId]?.from;
  const weight = group.members.reduce((sum, m) => sum + m.weight, 0);
  const weighted = group.mode === 'weighted';
  const disabled = group.members.filter(m => factory.pipes[m.pipeId]?.enabled === false).length;
  return <section className="dm-detail" aria-label="分配运行监控">
    <div className="dm-line"><strong>{group.name}</strong><span>{modeLabels[group.mode]}</span>
      {group.enabled && <span>组已启用</span>}<StateTag state={group.enabled ? data?.state : 'paused'} />
    </div>
    {source && <div className="dm-note" title={source}>来源 · {label(source)}</div>}
    {!data && <div className="dm-note">无监控样本，暂不显示实收与可用数。</div>}
    <Metrics sample={data} count={group.members.length} />
    <div className="dm-note">可用数为上轮候选数，已扣除观察到的零接收，不保证当前可接收。零回执不代表满仓。</div>
    {group.mode === 'equal' && <div className="dm-note">平均按可用人数整除，余数留在来源。
      {group.limit > 0 && group.limit < group.members.length - disabled &&
        <div className="dm-warning">若可用人数持续超过组限 {format(group.limit)} 件/轮，将一直等不到完整份额。请提高组限或改用轮询。</div>}
    </div>}
    <div className="dm-line"><strong>成员对比 · {group.members.length}</strong><span>独立禁用 {disabled}</span></div>
    <div className="dm-note">
      {weighted ? '设定占比 = 权重 / 全员权重和（含禁用成员）。' : '此模式没有固定设定占比。'}
      实收占比 = 成员 60 秒实收 / 组 60 秒实收；分母为 0 时无样本。
      {group.mode === 'balance' && '满足率 = 目标指定物品库存 / 补货目标值。'}
    </div>
    {group.members.map(({pipeId, weight: part}, i) => {
      const pipe = factory.pipes[pipeId];
      const row = data?.members[i];
      const state = !pipe ? 'missing' : pipe.enabled === false ? 'disabled' : !group.enabled ? 'paused' : row?.state;
      return <article className="dm-member" key={pipeId}>
        <div className="dm-line"><b>{String(i + 1).padStart(2, '0')}</b>
          <strong title={pipe?.to}>{pipe ? label(pipe.to) : pipeId}</strong><StateTag state={state} />
        </div>
        <div className="dm-note" title={pipeId}>{pipe?.nickname || pipeId}{weighted && ' · 权重 ' + format(part)}</div>
        {weighted && <Share label="设定" value={part / weight * 100} />}
        <Share label="实收" value={row && data?.recent60 ? row.recent60 / data.recent60 * 100 : undefined} />
        {row && <div className="dm-counts">5 秒均速 {format(row.recent5 / 5)} 件/秒 · 60 秒实收 {format(row.recent60)} 件 · 累计 {format(row.total)} 件</div>}
        {pipe && <Satisfaction pipe={pipe} stock={stocks[pipe.to]} />}
      </article>;
    })}
  </section>;
}

export function DistributionList({factory, samples, onSelect, onClose}: {
  factory: Factory; samples: Record<string, DistributionSample>; onSelect: (id: string) => void; onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState('');
  const [issuesOnly, setIssuesOnly] = useState(false);
  const label = useEndpointLabel(factory);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current!;
    if (node.showModal) node.showModal();
    else node.open = true;
    return () => node.close?.();
  }, []);
  const groups = Object.entries(factory.distributions ?? {});
  const text = query.trim().toLowerCase();
  const rows = groups.flatMap(([id, group]) => {
    if (mode && group.mode !== mode) return [];
    const sample = matchingSample(group, samples[id]);
    const failures = sample?.members.filter(m => faults.has(m.state)).length ?? 0;
    if (issuesOnly && !(failures || (sample && faults.has(sample.state)))) return [];
    const pipes = group.members.map(m => factory.pipes[m.pipeId]);
    if (text && ![id, group.name, ...pipes.flatMap(p => p ? [p.id, p.nickname, p.from, p.to, label(p.from), label(p.to), p.stockItem] : [])]
      .some(s => s?.toLowerCase().includes(text))) return [];
    const source = pipes[0]?.from;
    const disabled = pipes.filter(p => p?.enabled === false).length;
    return <button type="button" className="dm-result" key={id} title={'定位分配组 · ' + id}
      onClick={() => { onSelect(id); onClose(); }}>
      <span className="dm-line"><strong>{group.name}</strong><span>{modeLabels[group.mode]}</span>
        {group.enabled && <span>组已启用</span>}<StateTag state={group.enabled ? sample?.state : 'paused'} />
        <span className="dm-locate">定位 →</span>
      </span>
      <span className="dm-note">{source && '来源 · ' + label(source) + ' → '}{pipes.length} 个目标 · 独立禁用 {disabled}
        {failures > 0 && <span className="dm-fault"> · 异常成员 {failures}</span>}
      </span>
      <Metrics sample={sample} count={pipes.length} />
    </button>;
  });
  return <dialog className="dm-dialog nodrag nopan nowheel" ref={dialog} aria-label="分配监控"
    onCancel={e => { e.preventDefault(); onClose(); }}
    onKeyDown={e => {
      e.stopPropagation();
      if (e.key === 'Escape' && !e.nativeEvent.isComposing) { e.preventDefault(); onClose(); }
    }}>
    <div className="dm-line"><strong>分配监控</strong><span>{rows.length} / {groups.length} 组</span>
      <button type="button" onClick={onClose}>关闭</button>
    </div>
    <div className="dm-filter">
      <input aria-label="搜索分配组" placeholder="组名、ID、来源、目标或管道" value={query} onChange={e => setQuery(e.target.value)} />
      <select aria-label="分配模式" value={mode} onChange={e => setMode(e.target.value)}>
        <option value="">全部模式</option>
        {DISTRIBUTION_MODES.map(key => <option key={key} value={key}>{modeLabels[key]}</option>)}
      </select>
      <label><input type="checkbox" checked={issuesOnly} onChange={e => setIssuesOnly(e.target.checked)} />仅异常</label>
    </div>
    <div className="dm-note">异常包括组或成员的执行异常、外设缺失、阻塞或无可用成员。综合等待不计为异常。</div>
    <div className="dm-results">
      {rows.length ? rows : <div className="dm-note">{groups.length ? '没有匹配的分配组' : '尚未创建分配组'}</div>}
    </div>
  </dialog>;
}
