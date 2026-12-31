// @vitest-environment jsdom
import * as React from 'react';
import { act, cleanup, fireEvent, render, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { EMPTY_FACTORY, type Factory, type ItemRule, type Pipe } from '../../../packages/factory-model/src/index';
import type { ItemDetails, DistributionDetails, MonitorSelector } from '../../../packages/protocol/src/index';
import { parseMonitor, useMonitor } from './monitor';
import { ItemMonitor } from './ItemMonitor';
import { DistributionMonitor } from './DistributionMonitor';

beforeEach(() => { vi.stubGlobal('React', React); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });
const iron = 'minecraft:iron_ingot', coal = 'minecraft:coal';
const rule: ItemRule = {itemId: iron, enabled: true, refillBelow: 16, refillTo: 64, reserve: 12, limit: 24, match: 'all',
  conditions: [{side: 'target', itemId: coal, op: 'ge', value: 8}]};
const other: ItemRule = {...rule, itemId: coal, conditions: []};
const pipe: Pipe = {id: 'a', from: 'src', to: 't', itemRules: [other, rule]};
const factory: Factory = {...EMPTY_FACTORY, groups: {src: {id: 'src', slots: []}},
  pipes: {a: pipe, b: {...pipe, id: 'b', to: 't2', itemRules: [rule, other]}},
  distributions: {d: {mode: 'weighted', name: 'D', enabled: true, limit: 64, intervalTicks: 0,
    members: [{pipeId: 'a', weight: 1}, {pipeId: 'b', weight: 3}], itemOrder: [iron, coal]}}};
const counts = {total: 120, recent5: 2, recent60: 10};
const observation = {...counts, itemId: iron, source: 10, target: 0, available: 0, reason: 'condition', atMs: 0,
  checks: [{index: 1, result: 'false' as const, value: 4}]};
const single: ItemDetails = {pipeId: 'a', sampledAtMs: 123, rows: [{...counts, itemId: coal, reason: 'idle'}, observation]};
const row = {...counts, itemId: iron, state: 'waiting', available: 1};
const summary: DistributionDetails = {distributionId: 'd', sampledAtMs: 123, rows: [row, {...row, itemId: coal}]};
const members = [{...observation, pipeId: 'a', recent60: 4}, {...observation, pipeId: 'b', recent60: 6, reason: 'groupLimit'}];
const full: DistributionDetails = {...summary, rows: [{...row, members}]};
const sample = {ok: true, type: 'MonitorSample'};
const group = {itemDistributionId: 'd'}, selected = {...group, distributionItemId: iron}, one = {itemPipeId: 'a'};

it('accepts only requested details in saved order, with bounded readings and indexes', () => {
  const read = (itemDetails: unknown, selector?: MonitorSelector) => parseMonitor({...sample, itemDetails}, [], factory, selector).itemDetails;
  expect(read(single, one)).toEqual(single);
  expect(read(single)).toBeUndefined();
  expect(read(single, {...one, ...group})).toBeUndefined();
  expect(read(single, {itemPipeId: 'b'})).toBeUndefined();
  expect(read({...single, rows: [...single.rows].reverse()}, one)).toBeUndefined();
  for (const patch of [{itemId: coal}, {source: -1}, {target: NaN}, {reason: 'bad'}, {recent5: 200}, {atMs: 0.5},
    {checks: [{index: 2, result: 'true'}]}, {checks: [{index: 1, result: false}]}]) {
    expect(read({...single, rows: [single.rows[0], {...observation, ...patch}]}, one)).toBeUndefined();
  }
  expect(parseMonitor({...sample, itemDetails: single, distributionDetails: full}, [], factory, one).itemDetails).toBeUndefined();
});

it('rejects wrong group, item, matrix shape, candidate counts and member order', () => {
  const read = (distributionDetails: unknown, selector: MonitorSelector) =>
    parseMonitor({...sample, distributionDetails}, [], factory, selector).distributionDetails;
  expect(read(summary, group)).toEqual(summary);
  expect(read(full, selected)).toEqual(full);
  expect(read(full, group)).toBeUndefined();
  expect(read(summary, selected)).toBeUndefined();
  expect(read(full, {...selected, distributionItemId: coal})).toBeUndefined();
  for (const rows of [[row], [...summary.rows].reverse(), [{...row, available: 3}, summary.rows[1]]])
    expect(read({...summary, rows}, group)).toBeUndefined();
  for (const bad of [{...full, distributionId: 'other'}, {...full, rows: [{...row, members: [...members].reverse()}]},
    {...full, rows: [{...row, members: members.slice(0, 1)}]}])expect(read(bad, selected)).toBeUndefined();
});

function polling() {
  vi.useFakeTimers();
  const queryMonitor = vi.fn<Parameters<typeof useMonitor>[0]['queryMonitor']>(() => true);
  type Props = {selector?: MonitorSelector; offline?: boolean; session?: string; stale?: boolean};
  const hook = renderHook(({selector, offline, stale, session}: Props) => useMonitor({queryMonitor, stale: !!stale,
    status: offline ? 'offline' : 'connected', sessionCode: session ?? 'TEST'}, ['src'], factory, selector),
    {initialProps: {selector: one} as Props});
  const advance = (ms = 1100) => act(() => { vi.advanceTimersByTime(ms); });
  const calls = queryMonitor.mock.calls;
  const reply = (i: number, fields: object) => act(() => calls[i]![2]({...sample, ...fields}));
  return {...hook, advance, calls, reply};
}

it('merges manual/auto polls and details; never overlaps on focus changes or accepts a closed callback', () => {
  const {advance, result, calls, reply, rerender, unmount} = polling();
  advance();
  expect(calls[0]).toEqual([['src'], false, expect.any(Function), 'a', undefined, undefined]);
  rerender({selector: group}); advance(); expect(calls).toHaveLength(1);
  reply(0, {itemDetails: single}); expect(result.current.itemDetails).toBeUndefined();
  result.current.refresh('src'); advance();
  expect(calls[1]).toEqual([['src'], true, expect.any(Function), undefined, 'd', undefined]);
  reply(1, {distributionDetails: summary, groups: {src: {state: 'ok', items: [], other: 0}}});
  expect(result.current.groups.src?.manual).toBe(true);
  expect(result.current.distributionDetails).toEqual(summary);
  rerender({selector: {...group}}); expect(result.current.distributionDetails).toEqual(summary);
  rerender({selector: selected}); expect(result.current.distributionDetails).toBeUndefined(); advance();
  expect(calls[2]?.slice(3)).toEqual([undefined, 'd', iron]);
  rerender({}); reply(2, {distributionDetails: full}); advance();
  expect(calls[3]?.slice(3)).toEqual([undefined, undefined, undefined]);
  expect(result.current.distributionDetails).toBeUndefined();
  unmount(); advance(10000); expect(calls).toHaveLength(4);
});

it('retains only a matching disconnected sample until expiry and discards old sessions and timed-out replies', () => {
  const {advance, result, calls, reply, rerender} = polling();
  advance(); reply(0, {itemDetails: single});
  rerender({selector: one, offline: true}); expect(result.current.itemDetails).toEqual(single);
  advance(4500); expect(result.current.itemDetails).toBeUndefined(); expect(calls).toHaveLength(1);
  rerender({selector: one}); advance(); advance(8000); reply(1, {itemDetails: single});
  expect(result.current.itemDetails).toBeUndefined(); advance();
  rerender({selector: one, session: 'NEW'}); reply(2, {itemDetails: single}); expect(result.current.itemDetails).toBeUndefined();
  advance(); reply(3, {itemDetails: single}); expect(result.current.itemDetails).toEqual(single);
  rerender({selector: one, session: 'NEW', stale: true}); advance(6000); expect(calls).toHaveLength(4);
  expect(result.current.itemDetails).toBeUndefined();
});

it('shows raw IDs, controller time, false conditions, unknown readings and stale labels without icons', () => {
  const view = render(<ItemMonitor pipe={pipe} detail={single} stale />);
  const items = view.container.querySelectorAll('.item-monitor [data-item-id]');
  expect([...items].map(n => n.getAttribute('data-item-id'))).toEqual([coal, iron]);
  expect(items[0]?.textContent).toContain('目标 未知');
  expect(items[1]?.textContent).toContain('目标 0');
  expect(items[1]?.textContent).toContain('最近判断 0 ms');
  expect(items[1]?.textContent).toContain('目标 minecraft:coal ≥ 8');
  expect(items[1]?.textContent).toContain('读数 4 · 不成立');
  expect(items[1]?.querySelector('.im-reason[data-reason="condition"]')).toBeTruthy();
  expect(view.getByRole('status').textContent).toContain('已过期');
  expect(view.container.querySelector('img,svg')).toBeNull();
  view.rerender(<ItemMonitor pipe={pipe} detail={{...single, pipeId: 'b'}} />);
  expect(view.container.querySelector('.im-reason')).toBeNull();
});

it('drills into a single registry ID, reports same-window shares only and returns to summary', () => {
  const onItem = vi.fn();
  const page = (detail: DistributionDetails, selectedItem?: string) => <DistributionMonitor factory={factory} id="d" stocks={{}}
    detail={detail} {...(selectedItem !== undefined ? {selectedItem} : {})} onItem={onItem} stale />;
  const view = render(page(summary));
  expect(view.container.querySelectorAll('button[data-item-id]')).toHaveLength(2);
  expect(view.container.querySelector('[data-received="true"]')).toBeNull();
  fireEvent.click(view.container.querySelector('button[data-item-id="minecraft:iron_ingot"]')!);
  expect(onItem).toHaveBeenCalledWith(iron);
  view.rerender(page(full, iron));
  const first = view.container.querySelector('.dm-member[data-pipe-id="a"]')!;
  expect(first.textContent).toContain('25%'); expect(first.textContent).toContain('40%');
  expect(first.textContent).toContain('读数 4 · 不成立');
  expect(view.container.querySelector('.dm-member[data-pipe-id="b"] .im-reason[data-reason="groupLimit"]')).toBeTruthy();
  expect(view.getByRole('status').textContent).toContain('已过期');
  const zero = {recent5: 0, recent60: 0};
  view.rerender(page({...full, rows: [{...row, ...zero, members: members.map(m => ({...m, ...zero}))}]}, iron));
  expect(first.querySelector('[data-received="true"] b')?.textContent).toBe('无样本');
  fireEvent.click(view.getByLabelText('返回物品汇总')); expect(onItem).toHaveBeenLastCalledWith();
});
