// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, fireEvent, render, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_FACTORY, type Distribution, type Factory } from '../../../packages/factory-model/src/index';
import type { DistributionSample, StockSample } from './monitor';
import { DistributionList, DistributionMonitor, stateLabels } from './DistributionMonitor';

beforeEach(() => { vi.stubGlobal('React', React); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const group: Distribution = {
  name: '铁锭', mode: 'weighted', enabled: true, limit: 0, intervalTicks: 0,
  members: [{pipeId: 'a', weight: 1}, {pipeId: 'b', weight: 3}],
};
const factory: Factory = {
  ...EMPTY_FACTORY,
  groups: {src: {id: 'src', slots: [], nickname: '总仓'}, t1: {id: 't1', slots: []}, t2: {id: 't2', slots: []}},
  machines: {m: {id: 'm', groups: ['t1'], nickname: '一号熔炉'}},
  pipes: {a: {id: 'a', from: 'src', to: 't1', nickname: '西线'}, b: {id: 'b', from: 'src', to: 't2', enabled: false}},
  distributions: {iron: group},
};
const sample: DistributionSample = {
  enabled: true, state: 'moving', available: 1, recent5: 21, recent60: 100, total: 1200,
  members: [
    {pipeId: 'a', state: 'moving', recent5: 21, recent60: 40, total: 1100},
    {pipeId: 'b', state: 'disabled', recent5: 0, recent60: 60, total: 100},
  ],
};

describe('distribution telemetry', () => {
  it('uses the group windows, all configured weights and prior receipts of disabled pipes', () => {
    const view = render(<DistributionMonitor factory={factory} id="iron" stocks={{}} sample={sample} />);
    for (const value of ['4.2 件/秒', '100 件', '1,200 件', '1 / 2', '25%', '75%', '40%', '60%', '独立禁用'])
      expect(view.getByText(value)).toBeTruthy();
    expect(view.getByText(/一号熔炉/)).toBeTruthy();
    const first = view.getAllByRole('article')[0]!;
    expect(Array.from(first.querySelectorAll<HTMLElement>('.dm-track > span'), e => e.style.width)).toEqual(['25%', '40%']);
  });
  it('never presents a mixed-item receipt percentage as an individual weight', () => {
    const f = {...factory,distributions:{iron:{...group,itemOrder:['minecraft:iron_ingot','minecraft:coal']}}};
    const view = render(<DistributionMonitor factory={f} id="iron" stocks={{}} sample={sample} />);
    expect(view.getByText(/多物品汇总/)).toBeTruthy();
    expect(view.queryByText('40%')).toBeNull();
    expect(view.queryByText('60%')).toBeNull();
    expect(view.getByText('25%')).toBeTruthy();
    expect(view.getByText('1,200 件')).toBeTruthy();
  });
  it('does not replace missing or zero denominators with 0% or a pipe history', () => {
    const view = render(<DistributionMonitor factory={factory} id="iron" stocks={{}} />);
    expect(view.getByText(/无监控样本/)).toBeTruthy();
    const zero = {recent5: 0, recent60: 0};
    view.rerender(<DistributionMonitor factory={factory} id="iron" stocks={{}} sample={{...sample, ...zero,
      state: 'waiting', members: sample.members.map(m => ({...m, ...zero, state: 'blocked'}))}} />);
    expect(view.getAllByText('无样本')).toHaveLength(2);
    expect(view.queryByText('0%')).toBeNull();
    expect(view.getByText('综合等待')).toBeTruthy();
    expect(view.getByText('阻塞')).toBeTruthy();
    expect(view.getByText(/零回执不代表满仓/)).toBeTruthy();
    expect(view.getByText('1,200 件')).toBeTruthy();
  });
  it('keeps independent disablement visible while paused and rejects stale snapshots', () => {
    const paused = {...factory, distributions: {iron: {...group, enabled: false}}};
    const view = render(<DistributionMonitor factory={paused} id="iron" stocks={{}} sample={sample} />);
    expect(view.getAllByText('组已暂停')).toHaveLength(2);
    expect(view.getByText('独立禁用')).toBeTruthy();
    expect(view.queryByText('运输中')).toBeNull();
    view.rerender(<DistributionMonitor factory={factory} id="iron" stocks={{}} sample={{...sample, members: [...sample.members].reverse()}} />);
    expect(view.getByText(/无监控样本/)).toBeTruthy();
  });
  it('warns of undersized equal batches without inventing target percentages', () => {
    const equal: Factory = {...factory, pipes: {...factory.pipes, b: {...factory.pipes.b!, enabled: true}},
      distributions: {iron: {...group, mode: 'equal', limit: 1}}};
    const view = render(<DistributionMonitor factory={equal} id="iron" stocks={{}} />);
    expect(view.getByText(/改用轮询/)).toBeTruthy();
    expect(view.queryByText('设定')).toBeNull();
  });
  it('derives satisfaction only from known target counts, including an actually empty target', () => {
    const policy = {stockItem: 'mc:iron', refillTo: 80, refillBelow: 30};
    const balance: Factory = {...factory, pipes: {a: {...factory.pipes.a!, ...policy}, b: {...factory.pipes.b!, ...policy}},
      distributions: {iron: {...group, mode: 'balance'}}};
    const empty: StockSample = {state: 'ok', items: [], other: 0};
    const page = (t1: StockSample) => <DistributionMonitor factory={balance} id="iron" stocks={{t1, t2: empty}} />;
    const view = render(page({...empty, items: [{name: 'mc:iron', count: 20}], other: 1}));
    expect(view.getByText(/满足率 25%/)).toBeTruthy();
    expect(view.getByText(/满足率 0%/)).toBeTruthy();
    for (const stock of [{...empty, other: 1}, {...empty, state: 'unavailable' as const}, {...empty, state: 'manual' as const}]) {
      view.rerender(page(stock));
      expect(within(view.getAllByRole('article')[0]!).getByText(/满足率 未知/)).toBeTruthy();
    }
  });
});

describe('global distribution list', () => {
  it('combines endpoint search, mode and member faults and selects by stable ID', () => {
    const onSelect = vi.fn(), onClose = vi.fn();
    const all: Factory = {...factory, distributions: {iron: group, copper: {...group, name: '铜锭', mode: 'overflow'}, gold: {...group, name: '金锭'}}};
    const broken: DistributionSample = {...sample, members: [{...sample.members[0]!, state: 'missing'}, sample.members[1]!]};
    const view = render(<DistributionList factory={all} samples={{iron: broken, copper: {...sample, state: 'blocked'}, gold: {...sample, state: 'waiting'}}}
      onSelect={onSelect} onClose={onClose} />);
    fireEvent.click(view.getByLabelText('仅异常'));
    expect(view.queryByText('金锭')).toBeNull();
    expect(view.getByText('铜锭')).toBeTruthy();
    fireEvent.change(view.getByLabelText('分配模式'), {target: {value: 'weighted'}});
    expect(view.queryByText('铜锭')).toBeNull();
    const search = view.getByLabelText('搜索分配组');
    fireEvent.change(search, {target: {value: '不存在'}});
    expect(view.getByText('没有匹配的分配组')).toBeTruthy();
    for (const value of ['西线', '总仓', '一号熔炉', ' IRON ']) {
      fireEvent.change(search, {target: {value}});
      expect(view.getByText('铁锭')).toBeTruthy();
    }
    fireEvent.click(view.getByText('铁锭'));
    expect(onSelect).toHaveBeenCalledWith('iron');
    expect(onClose).toHaveBeenCalledTimes(1);
  });
  it('supports empty factories, explicit close and Escape without selecting', () => {
    const onSelect = vi.fn(), onClose = vi.fn();
    const view = render(<DistributionList factory={EMPTY_FACTORY} samples={{}} onSelect={onSelect} onClose={onClose} />);
    expect(view.getByText('尚未创建分配组')).toBeTruthy();
    fireEvent.keyDown(view.getByRole('dialog'), {key: 'Escape'});
    fireEvent.click(view.getByText('关闭'));
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(onSelect).not.toHaveBeenCalled();
    expect(stateLabels.waiting).toBe('综合等待');
  });
});
