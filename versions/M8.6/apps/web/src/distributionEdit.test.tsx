// @vitest-environment jsdom
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import type { Distribution, Factory, Pipe } from '../../../packages/factory-model/src/index';
import { DistributionEditor } from './DistributionEditor';
import { distributionIssues, draftOf, draftValue, percentLabel, satisfaction } from './distributionEdit';
import type { StockSample } from './monitor';

beforeEach(() => { vi.stubGlobal('React', React); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function fixture() {
  const initial: Distribution = {
    name: '主线', enabled: true, mode: 'weighted', intervalTicks: 0, limit: 12,
    members: [{ pipeId: 'a', weight: 1 }, { pipeId: 'b', weight: 3 }],
  };
  const factory: Factory = {
    distributions: { current: initial }, machines: {}, available: {}, missing: {},
    groups: Object.fromEntries(['src', 'A', 'B', 'C'].map(id => [id, { id, slots: [{ periphId: 'chest_' + id, slot: 1 }] }])),
    pipes: Object.fromEntries(['a', 'b', 'c'].map(id => [id, { id, from: 'src', to: id.toUpperCase(), enabled: id !== 'b' }])),
  };
  return { factory, initial, stocks: {}, id: 'current', canWrite: true, onClose: vi.fn(), onSubmit: vi.fn(), onDirtyChange: vi.fn() };
}

const refill: Pipe = { id: 'a', from: 'src', to: 'A', stockItem: 'minecraft:copper_ingot', refillBelow: 20, refillTo: 40 };
const sample: StockSample = { state: 'ok', items: [{ name: 'minecraft:copper_ingot', count: 10 }], other: 1 };

describe('分配组编辑约束', () => {
  it('重新同步时保留草稿，成员同 ID 换目标会阻止覆盖',()=>{
    const props=fixture();const ui=render(<DistributionEditor {...props}/>);
    fireEvent.change(ui.getByDisplayValue('主线'),{target:{value:'分流草稿'}});
    const f=structuredClone(props.factory);
    ui.rerender(<DistributionEditor {...props} factory={f}/>);
    expect(ui.queryByText(/管道端点已变化/)).toBeNull();
    const updated=structuredClone(f);updated.pipes.a!.to='C';
    ui.rerender(<DistributionEditor {...props} factory={updated}/>);
    expect(ui.getByText(/#1 的管道端点已变化/)).toBeTruthy();
    expect(ui.getByDisplayValue('分流草稿')).toBeTruthy();
    expect(props.onSubmit).not.toHaveBeenCalled();
  });
  it('同组编辑排除原归属，新组定位跨组冲突；不要求启停、单管限制或过滤相同', () => {
    const { factory, initial, id } = fixture();
    Object.assign(factory.pipes.b!, { priority: 0, limit: 7, intervalTicks: 40, filter: 'minecraft:iron_ingot' });
    expect(distributionIssues(factory, id, initial)).toEqual([]);
    expect(distributionIssues(factory, 'new', initial)).toEqual(['#1、#2：已属于分配组 主线']);
    expect(distributionIssues(factory, 'constructor', initial).join()).toContain('无效的分配组 ID');
  });
  it('逐管报告来源、优先级、计数品、保留和目标冲突，不掩盖其他错误', () => {
    const { factory, initial, id } = fixture();
    Object.assign(factory.pipes.b!, { from: 'C', to: 'A', priority: 3, stockItem: 'test:item', reserve: 10 });
    const messages = distributionIssues(factory, id, initial).join();
    for (const text of ['#2：与 #1 的来源不一致', '优先级不一致', '计数物品不一致', '来源保留量不一致', '目标与 #1 重复']) expect(messages).toContain(text);
    factory.pipes.b!.to = 'C';
    expect(distributionIssues(factory, id, initial).join()).toContain('目标与来源相同');
  });
  it('拒绝流体、包裹、空槽、无效管道和重复管道', () => {
    const { factory, initial, id } = fixture();
    const errors = () => distributionIssues(factory, id, initial).join();
    factory.groups.A!.fluid = true;
    factory.groups.B!.slots = [{ periphId: 'create:packager_1', slot: 1 }];
    expect(errors()).toContain('流体'); expect(errors()).toContain('包裹');
    factory.groups.A!.fluid = false; factory.groups.A!.slots = [];
    delete factory.pipes.b;
    expect(errors()).toContain('没有可用槽位'); expect(errors()).toContain('管道不存在');
    initial.members[1]!.pipeId = 'a';
    expect(errors()).toContain('成员重复');
  });
  it('权重越界和重复成员均不显示内部编号', () => {
    const { factory, initial, id } = fixture();
    const uuid = '90f78eae-feb9-434d-acf7-fadf8906afca';
    factory.pipes[uuid] = { ...factory.pipes.a!, id: uuid };
    initial.members[0] = { pipeId: uuid, weight: 0 };
    const errors = () => distributionIssues(factory, id, initial).join();
    expect(errors()).toContain('#1');expect(errors()).toContain('权重');expect(errors()).not.toContain(uuid);
    initial.members = [1, 2].map(weight => ({pipeId:uuid,weight}));
    expect(errors()).toContain('成员重复');expect(errors()).not.toContain(uuid);
  });
  it('均衡要求每管有合法补货；成员可设不同目标', () => {
    const { factory, initial, id } = fixture();
    initial.mode = 'balance';
    expect(distributionIssues(factory, id, initial)).toEqual([expect.stringContaining('#1、#2：库存均衡须')]);
    factory.pipes.a = refill;
    factory.pipes.b = { ...refill, id: 'b', to: 'B', refillTo: 70 };
    expect(distributionIssues(factory, id, initial)).toEqual([]);
    factory.pipes.b.refillTo = 15;
    expect(distributionIssues(factory, id, initial).join()).toContain('补货启动值');
  });
  it('全量草稿允许边界值，拒绝空值、非整数、越界、Emoji 和非比例模式非法权重', () => {
    const { factory, initial, id } = fixture();
    const d = draftOf(initial);
    d.name = '组'.repeat(24); d.limit = '2147483647'; d.intervalTicks = '72000'; d.members[0]!.weight = '10000';
    const check = (patch: Partial<typeof d>) => distributionIssues(factory, id, draftValue({ ...d, ...patch }));
    expect(check({})).toEqual([]);
    for (const limit of ['', ' ', '1e3', '2.3', '-1', '2147483648']) expect(check({ limit }).length).toBeGreaterThan(0);
    for (const name of ['', ' ', '🍎', '组'.repeat(25)]) expect(check({ name }).length).toBeGreaterThan(0);
    expect(check({ intervalTicks: '72001' }).join()).toContain('间隔');
    d.members[0]!.weight = '0';
    expect(check({ mode: 'overflow' }).join()).toContain('权重');
  });
  it('不把截断缺项、缺失、手动待读或不可读误作零库存，不截断超额满足率', () => {
    expect(satisfaction(refill, sample)?.percent).toBe(25);
    expect(satisfaction(refill, { ...sample, items: [{ name: 'minecraft:copper_ingot', count: 80 }] })?.percent).toBe(200);
    expect(satisfaction(refill, { ...sample, items: [], other: 0 })?.percent).toBe(0);
    expect(satisfaction(refill, { ...sample, items: [] })).toBeUndefined();
    for (const state of ['missing', 'manual', 'unavailable'] as const) expect(satisfaction(refill, { ...sample, state })).toBeUndefined();
    expect(satisfaction(refill)).toBeUndefined();
    expect(percentLabel(0.001)).toBe('<0.1%'); expect(percentLabel(99.999)).toBe('>99.9%');
  });
});

describe('分配组配置页签', () => {
  it('实时归一化包含已禁用管道，移动携带权重，父层刷新或提交失败仍保留草稿', () => {
    const props = fixture();
    const ui = render(<DistributionEditor {...props} />);
    expect(ui.getByText('25%')).toBeTruthy();
    fireEvent.change(ui.getByLabelText('权重 a'), { target: { value: '3' } });
    expect(ui.getAllByText('50%')).toHaveLength(2);
    fireEvent.click(ui.getByLabelText('上移 b'));
    fireEvent.click(ui.getByText('保存配置'));
    expect(props.onSubmit).toHaveBeenCalledWith({ ...props.initial, members: [{ pipeId: 'b', weight: 3 }, { pipeId: 'a', weight: 3 }] });
    expect(props.initial.members[0]!.weight).toBe(1);
    ui.rerender(<DistributionEditor {...props} stocks={{ A: sample }} />);
    expect(ui.getAllByText('50%')).toHaveLength(2);
    expect(props.onDirtyChange).toHaveBeenLastCalledWith(true);
    fireEvent.click(ui.getByText('重置')); fireEvent.click(ui.getByText('确认重置'));
    expect(props.onDirtyChange).toHaveBeenLastCalledWith(false);
    expect(ui.getByText('25%')).toBeTruthy();
  });
  it('拖动排序，移出至少于两条阻止保存，加入后恢复；平均组限预警不禁止提交', () => {
    const props = fixture();
    const ui = render(<DistributionEditor {...props} />);
    const row = (id: string) => ui.container.querySelector('[data-pipe-id="' + id + '"]')!;
    fireEvent.dragStart(row('b').querySelector('[draggable]')!, { dataTransfer: { setData: vi.fn() } });
    fireEvent.dragOver(row('a')); fireEvent.drop(row('a'));
    expect(ui.container.querySelector('[data-pipe-id]')).toBe(row('b'));
    fireEvent.click(ui.getByLabelText('移出 a'));
    expect((ui.getByText('保存配置') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(ui.getByLabelText('选择已有管道'), { target: { value: 'c' } }); fireEvent.click(ui.getByText('加入'));
    fireEvent.click(ui.getByText('平均'));
    fireEvent.change(ui.getByLabelText(/组上限/), { target: { value: '1' } });
    expect(ui.getByText(/持续等待/)).toBeTruthy();
    fireEvent.click(ui.getByText('保存配置'));
    expect(props.onSubmit).toHaveBeenCalledWith({ ...props.initial, mode: 'equal', limit: 1, members: [{ pipeId: 'b', weight: 3 }, { pipeId: 'c', weight: 1 }] });
  });
  it('按目标而非管道 ID 展示满足率，库存变化不重置模式', () => {
    const props = fixture();
    props.factory.pipes.a = refill;
    props.factory.pipes.b = { ...refill, id: 'b', to: 'B' };
    const ui = render(<DistributionEditor {...props} stocks={{ A: sample, b: sample }} />);
    fireEvent.click(ui.getByText('库存均衡'));
    expect(ui.getByText('25%')).toBeTruthy(); expect(ui.getByText('未知')).toBeTruthy();
    ui.rerender(<DistributionEditor {...props} stocks={{ B: { ...sample, items: [], other: 0 } }} />);
    expect(ui.getByText('0%')).toBeTruthy(); expect(ui.getByText('未知')).toBeTruthy();
    fireEvent.click(ui.getByText('保存配置'));
    expect(props.onSubmit).toHaveBeenCalledWith({ ...props.initial, mode: 'balance' });
  });
  it('暂停二次确认只改组，解散取消不发送，确认发送 null', () => {
    const props = fixture();
    const ui = render(<DistributionEditor {...props} />);
    fireEvent.click(ui.getByLabelText('启用分配组')); fireEvent.click(ui.getByText('保存配置'));
    expect(props.onSubmit).not.toHaveBeenCalled();
    fireEvent.click(ui.getByText('确认暂停并保存'));
    expect(props.onSubmit).toHaveBeenCalledWith({ ...props.initial, enabled: false });
    expect(props.factory.pipes.b!.enabled).toBe(false);
    fireEvent.click(ui.getByText('解散')); fireEvent.click(ui.getByText('取消'));
    expect(props.onSubmit).toHaveBeenCalledTimes(1);
    fireEvent.click(ui.getByText('解散')); expect(ui.getByText(/恢复独立运输/)).toBeTruthy();
    fireEvent.click(ui.getByText('确认解散'));
    expect(props.onSubmit).toHaveBeenLastCalledWith(null);
  });
  it('新组原值即可提交，取消关闭或切换只读均保护草稿', () => {
    const props = fixture(); delete props.factory.distributions!.current;
    const ui = render(<DistributionEditor {...props} />);
    expect(ui.queryByText('解散')).toBeNull();
    fireEvent.click(ui.getByText('创建分配组'));
    expect(props.onSubmit).toHaveBeenCalledWith(props.initial);
    fireEvent.click(ui.getByText('关闭')); fireEvent.click(ui.getByText('取消'));
    expect(props.onClose).not.toHaveBeenCalled();
    ui.rerender(<DistributionEditor {...props} canWrite={false} />);
    expect((ui.getByText('创建分配组') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(ui.getByText('关闭')); fireEvent.click(ui.getByText('放弃并关闭'));
    expect(props.onClose).toHaveBeenCalledOnce();
  });
});
