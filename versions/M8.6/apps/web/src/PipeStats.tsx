import { useEffect, useRef, useState } from 'react';
import {monitorRows} from './monitorRows';
import type { PipeSample } from './monitor';

export type PipeFlags = { missing: boolean; disabled: boolean };
export const PipeSamples = monitorRows<PipeSample>();
// Age and rolling totals change even when a pipe has no new receipt.
function sameState(a:PipeSample,b:PipeSample){return a.state===b.state;}
function sameMotion(a:PipeSample,b:PipeSample){
  return a.state===b.state&&a.unit===b.unit&&a.total===b.total&&a.last===b.last&&(a.ageMs>=0)===(b.ageMs>=0);
}
export const pipeStates = {
  moving: '运输中', idle: '空闲', empty: '源空', blocked: '阻塞', filtered: '已过滤',
  satisfied: '达标待机', reserved: '来源保留', waiting: '间隔等待',
  missing: '缺失', disabled: '禁用', error: '异常', unknown: '无数据',
};
export const units = { item: '件', fluid: 'mB', package: '包' };
export function pipeState(flags: PipeFlags | undefined, sample: PipeSample | undefined): keyof typeof pipeStates {
  if (flags?.missing || sample?.state === 'missing') return 'missing';
  if (flags?.disabled || sample?.state === 'disabled') return 'disabled';
  return sample?.state ?? 'unknown';
}

// A moving snapshot alone is not a receipt. Keep the baseline across selection,
// but reset on data loss, disabled/missing endpoints, unit changes or a restart.
export function usePipeMotion(id: string, flags: PipeFlags | undefined, animate=true) {
  const sample = PipeSamples.useRow(id,animate?sameMotion:sameState);
  const state = pipeState(flags, sample);
  const previous = useRef<PipeSample>();
  const [pulse, setPulse] = useState<number | null>(null);
  useEffect(() => {
    const before = previous.current;
    previous.current = !animate || state === 'missing' || state === 'disabled' ? undefined : sample;
    if (animate && state === 'moving' && sample && before && before.unit === sample.unit &&
        sample.total > before.total && sample.last > 0 && sample.ageMs >= 0) {
      setPulse(sample.total);
      const timer = window.setTimeout(() => setPulse(null), 1000);
      return () => window.clearTimeout(timer);
    }
    setPulse(null);
  }, [state, sample, animate]);
  return { state, pulse: animate && state === 'moving' && pulse === sample?.total ? pulse : null };
}

const format = new Intl.NumberFormat('en-US', {maximumFractionDigits: 3});
function age(ms: number) {
  if (ms < 0) return '从未';
  if (ms < 1000) return '刚刚';
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return seconds + ' 秒前';
  if (seconds < 3600) return Math.floor(seconds / 60) + ' 分钟前';
  return format.format(Math.floor(seconds / 3600)) + ' 小时前';
}

// Dispatch time is scoped to the current configuration, unlike route totals.
// Neither a lack of calls nor a zero receipt proves the machine stopped.
export function pipeDiagnosis(sample: PipeSample): string | undefined {
  if (sample.dispatchAgeMs === undefined) return;
  if (sample.dispatchAgeMs < 0) return '当前配置尚未调度';
  if (sample.feedResult === 'unknown') return '投料回执不确定';
  if (sample.feedResult === 'zero') return '末次投料实收 0';
  if (sample.feedResult === 'partial') return '末次投料部分接收';
  if (sample.feedResult === 'accepted') return '末次投料已接收';
  if (sample.state === 'empty') return '已调度，来源为空';
  if (sample.state === 'filtered') return '已调度，无匹配物品';
  if (sample.state === 'blocked') return '已调度，传输受阻';
  if (sample.ageMs >= 240000 && sample.dispatchAgeMs < 240000 && sample.state === 'idle')
    return '已调度，4 分钟无实收';
  return;
}

export function PipeStats({ id, flags, groupEnabled }: { id: string; flags: PipeFlags | undefined; groupEnabled?: boolean }) {
  const sample = PipeSamples.useRow(id);
  const state = pipeState(flags, sample);
  const paused=groupEnabled===false&&!flags?.disabled&&!flags?.missing;
  const dispatch = !paused && state !== 'disabled' && state !== 'missing' ? sample?.dispatchAgeMs : undefined;
  const diagnosis = sample && dispatch !== undefined ? pipeDiagnosis(sample) : undefined;
  const text=paused?'组暂停':groupEnabled&&state==='waiting'?'综合等待':pipeStates[state];
  const quantity = (value: number) => format.format(value) + ' ' + units[sample!.unit];
  return <details className="float-card pipe-stats" open>
    <summary>管道统计 <span className="pipe-status" data-state={paused?'paused':state}>{text}</span></summary>
    {sample ? <dl>
      {dispatch !== undefined && dispatch >= 0 && <><dt>最近调度</dt><dd>{age(dispatch)}</dd></>}
      {diagnosis && <><dt>调度诊断</dt><dd>{diagnosis}</dd></>}
      <dt>5 秒均速</dt><dd>{quantity(sample.recent5 / 5)}/秒</dd>
      <dt>近 1 分钟总量</dt><dd>{quantity(sample.recent60)}</dd>
      <dt>累计</dt><dd>{quantity(sample.total)}</dd>
      <dt>最近成功</dt><dd title={sample.ageMs < 0 ? '从未' : sample.ageMs + ' ms 前'}>{age(sample.ageMs)}</dd>
      <dt>上次数量</dt><dd>{sample.ageMs < 0 ? '—' : quantity(sample.last)}</dd>
    </dl> : <div className="muted">无数据</div>}
  </details>;
}
