// @vitest-environment jsdom
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { EMPTY_FACTORY, validateFactoryShape, validateFactoryReferences, type Factory, type Pipe } from '../packages/factory-model/src/index';
import { decodeFactory, encodeFactory } from '../packages/factory-model/src/slotCodec';
import { pipeDraft, policyDraft, policyEdits, transportEdits } from '../apps/web/src/pipeSettings';
import { factoryToFlow } from '../apps/web/src/factoryToFlow';
import { PipePolicy } from '../apps/web/src/PipePolicy';
import { parseMonitor } from '../apps/web/src/monitor';
import { PipeSamples, PipeStats } from '../apps/web/src/PipeStats';

const pipe: Pipe = { id: 'p', from: 'a', to: 'b', filter: '@minecraft' };
const stockItem = 'minecraft:iron_ingot';
const policy = { stockItem, refillBelow: 16, refillTo: 64, reserve: 512, intervalTicks: 20 };
const off = { stockItem: '', refillBelow: 0, refillTo: 0, reserve: 0, intervalTicks: 0 };
const configured = { ...pipe, ...policy };
function factory(p: Pipe = pipe): Factory {
  return { ...EMPTY_FACTORY, machines: { m: { id: 'm', groups: ['a', 'b'] } }, pipes: { p }, groups: {
    a: { id: 'a', slots: [{ periphId: 'chest_1', slot: 1 }] },
    b: { id: 'b', slots: [{ periphId: 'chest_2', slot: 1 }] },
  } };
}
function errors(fields: Record<string, unknown>) {
  return validateFactoryShape({ ...factory(), pipes: { p: { ...pipe, ...fields } } });
}

beforeEach(() => { vi.stubGlobal('React', React); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('keeps legacy stock inputs hidden for item rules without hiding the shared interval', () => {
  const view = render(<PipePolicy ruleCount={2} draft={policyDraft(pipe)} onChange={()=>{}} itemRoute disabled={false}/>);
  expect(view.container.textContent).toContain('多物品 · 2 项');
  expect(view.container.querySelector('#pipe-stock-item')).toBeNull();
  expect(view.container.querySelector('#pipe-interval-enabled')).not.toBeNull();
  view.unmount();
});

describe('M8 item policy contract', () => {
  it('accepts omitted fields, explicit off, interval alone, dormant IDs and integer boundaries', () => {
    for (const fields of [{}, off, policy, { intervalTicks: 2147483647 }, { stockItem },
      { stockItem: 'a_b.c-0:dir/sub-item.x', reserve: 1 }, { stockItem: 'a:' + 'x'.repeat(254), refillBelow: 1, refillTo: 2147483647 }]) {
      expect(errors(fields)).toEqual([]);
    }
    expect(decodeFactory(encodeFactory(factory(configured)))).toEqual(factory(configured));
  });
  it('rejects wrong types, out-of-range numbers, invalid thresholds and malformed or missing IDs', () => {
    for (const id of [null, 1, true, 'stone', ':x', 'a:', 'a:b:c', 'A:b', 'a:B', 'a/a:x', 'a:木', 'a:b ', 'a:b\n', 'a:' + 'x'.repeat(255)])
      expect(errors({ stockItem: id })).not.toEqual([]);
    for (const key of ['refillBelow', 'refillTo', 'reserve', 'intervalTicks'])
      for (const value of [null, false, '1', -1, 1.25, NaN, Infinity, 2147483648])
        expect(errors({ ...policy, [key]: value })).not.toEqual([]);
    for (const fields of [{ reserve: 1 }, { stockItem: '', reserve: 1 }, { refillBelow: 1, refillTo: 2 },
      { stockItem, refillBelow: 1 }, { stockItem, refillTo: 1 }, { stockItem, refillBelow: 2, refillTo: 2 },
      { stockItem, refillBelow: 3, refillTo: 2 }]) expect(errors(fields)).not.toEqual([]);
  });
  it.each(['a', 'b'])('checks fluid and package groups at endpoint %s, without touching legacy routes', id => {
    for (const unit of ['fluid', 'package']) {
      const f = factory();
      f.groups[id] = unit === 'fluid' ? { id, fluid: true, slots: [{ periphId: 'tank' }] }
        : { id, slots: [{ periphId: 'create:re_packager_1', slot: 1 }] };
      expect(factoryToFlow(f).edges[0]?.data?.unit).toBe(unit);
      expect(validateFactoryReferences(f)).toEqual([]);
      f.pipes.p = { ...pipe, ...off };
      expect(validateFactoryReferences(f)).toEqual([]);
      for (const setting of [{ stockItem }, { intervalTicks: 1 }, policy]) {
        f.pipes.p = { ...pipe, ...setting };
        expect(validateFactoryReferences(f)).toHaveLength(1);
        expect(() => encodeFactory(f)).toThrow();
      }
    }
  });
});

describe('M8 transport drafts', () => {
  it('sends only changed flat fields and preserves the ordinary filter and pipe enable switch', () => {
    expect(transportEdits(pipe, pipeDraft(pipe))).toEqual({});
    expect(transportEdits(pipe, pipeDraft(configured))).toEqual(policy);
    expect(transportEdits(configured, pipeDraft(configured))).toEqual({});
    expect(transportEdits(configured, pipeDraft({ ...configured, enabled: false }))).toEqual({ enabled: false });
    expect(transportEdits(configured, pipeDraft({ ...configured, refillTo: 65 }))).toEqual({ refillTo: 65 });
    expect(transportEdits(configured, pipeDraft(pipe))).toEqual(off);
    expect(transportEdits(pipe, pipeDraft({ ...configured, limit: 32 }), false)).toEqual({ limit: 32 });
    expect(transportEdits(pipe, pipeDraft({ ...pipe, intervalTicks: 20 }))).toEqual({ intervalTicks: 20 });
    expect(transportEdits({ ...pipe, stockItem }, pipeDraft(pipe))).toEqual({ stockItem: '' });
  });
  it('does not silently disable a checked policy or coerce invalid text', () => {
    const draft = policyDraft(configured);
    for (const value of ['', '0', '1.5', '1e2', '-1', 'bad', '2147483648']) {
      for (const key of ['refillBelow', 'refillTo', 'reserve', 'intervalTicks'])
        expect(() => policyEdits(pipe, { ...draft, [key]: value })).toThrow();
    }
    expect(() => policyEdits(pipe, { ...draft, stockItem: ' ' + stockItem })).toThrow(/注册 ID/);
    expect(() => policyEdits(pipe, { ...draft, refillTo: '16' })).toThrow(/启动值/);
    expect(() => policyEdits(pipe, { ...draft, stockItem: '' })).toThrow(/计数物品/);
  });
});

function Inspector({ selected, itemRoute = true, disabled = false }: { selected: Pipe; itemRoute?: boolean; disabled?: boolean }) {
  const [draft, onChange] = React.useState(() => policyDraft(selected));
  return <PipePolicy draft={draft} onChange={onChange} itemRoute={itemRoute} disabled={disabled} />;
}

describe('M8 inspector', () => {
  it('toggles three controls independently, shares the ID only while needed, and resets when switching', () => {
    const ui = render(<Inspector key="p" selected={pipe} />);
    const input = (id: string) => ui.container.querySelector<HTMLInputElement>('#pipe-' + id)!;
    const summary = ui.container.querySelector('summary')!;
    fireEvent.click(summary);
    expect(ui.container.querySelector('details')!.open).toBe(true);
    expect(input('stock-item').disabled).toBe(true);
    fireEvent.click(input('interval-enabled'));
    fireEvent.change(input('interval-ticks'), { target: { value: '20' } });
    expect(input('stock-item').disabled).toBe(true);
    fireEvent.click(input('refill-enabled'));
    for (const [id, value] of [['refill-below', '16'], ['refill-to', '64'], ['stock-item', stockItem]] as const)
      fireEvent.change(input(id), { target: { value } });
    fireEvent.click(input('reserve-enabled'));
    fireEvent.change(input('reserve'), { target: { value: '512' } });
    expect(summary.textContent).toContain('3 项');
    fireEvent.click(input('refill-enabled'));
    expect(input('refill-below').value).toBe('');
    expect(input('refill-to').disabled).toBe(true);
    expect(input('stock-item').value).toBe(stockItem);
    fireEvent.click(input('reserve-enabled'));
    expect(input('stock-item').value).toBe('');
    expect(input('reserve').value).toBe('');
    expect(input('interval-ticks').value).toBe('20');
    fireEvent.click(input('interval-enabled'));
    expect(input('interval-ticks').value).toBe('');
    ui.rerender(<Inspector key="other" selected={configured} disabled />);
    expect(input('stock-item').value).toBe(stockItem);
    expect(input('refill-below').value).toBe('16');
    expect(ui.container.querySelector('input:not(:disabled)')).toBeNull();
    ui.rerender(<Inspector key="package" selected={pipe} itemRoute={false} />);
    expect(ui.container.querySelector('input')).toBeNull();
    expect(ui.container.textContent).toContain('普通物品管道');
  });
  it.each([['satisfied', '达标待机'], ['reserved', '来源保留'], ['waiting', '间隔等待']])('shows the %s state', (state, label) => {
    const sample = { state, unit: 'item', total: 8, last: 8, ageMs: 100, recent5: 8, recent60: 8 };
    const { pipes } = parseMonitor({ ok: true, type: 'MonitorSample', pipes: { p: sample } }, [], factory(configured));
    const ui = render(<PipeSamples.Provider value={pipes}><PipeStats id="p" flags={undefined} /></PipeSamples.Provider>);
    expect(ui.container.querySelector('.pipe-status[data-state=' + state + ']')?.textContent).toBe(label);
  });
});
