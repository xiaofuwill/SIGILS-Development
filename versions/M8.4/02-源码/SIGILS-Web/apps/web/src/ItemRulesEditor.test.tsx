// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, fireEvent, render, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ITEM_CONDITION_OPS, type ItemRule } from '../../../packages/factory-model/src/index';
import { ItemRulesEditor, rulesProblem } from './ItemRulesEditor';
import { parseCount } from './itemRuleFields';

beforeEach(() => { vi.stubGlobal('React', React); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const iron = 'minecraft:iron_ingot';
const coal = 'minecraft:coal';
function row(itemId = iron): ItemRule {
  return { itemId, enabled: true, refillBelow: 0, refillTo: 0, limit: 0, reserve: 0, conditions: [], match: 'all' };
}
function editor(initial: ItemRule[], grouped = false, disabled = false) {
  let current = initial;
  const change = vi.fn();
  function Host() {
    const [rules, setRules] = React.useState(initial);
    return <ItemRulesEditor rules={rules} grouped={grouped} disabled={disabled} suggestions={[coal, 'not-valid', coal]}
      onChange={rows => { current = rows; change(rows); setRules(rows); }} />;
  }
  const view = render(<Host />);
  const card = (i: number) => within(view.container.querySelector<HTMLElement>('[data-rule-index="' + i + '"]')!);
  const field = (id: string) => view.container.querySelector<HTMLInputElement>('[data-field="' + id + '"]')!;
  const edit = (id: string, value: string) => fireEvent.change(field(id), { target: { value } });
  return { ...view, current: () => current, change, field, card, edit };
}

it('validates counts, registry syntax, duplicates, disabled rows and structure', () => {
  for (const bad of ['', ' ', '-1', '+2', '0.5', '1e3', '2147483647.00000001', '2147483648']) expect(parseCount(bad)).toBeNaN();
  expect(parseCount('0')).toBe(0);
  expect(parseCount('2147483647')).toBe(2147483647);
  expect(rulesProblem([])).toBeTruthy();
  expect(rulesProblem([row('a:' + 'b'.repeat(254))])).toBeUndefined();
  for (const id of ['iron', 'Minecraft:iron', 'a:' + 'b'.repeat(255)]) expect(rulesProblem([row(id)])).toContain('第 1 行');
  expect(rulesProblem([row(), { ...row(), enabled: false }])).toContain('第 2 行');
  expect(rulesProblem([{ ...row(), enabled: false, reserve: NaN }])).toContain('来源保留');
  expect(rulesProblem([{ ...row(), refillBelow: 22, refillTo: 22 }])).toContain('补至');
  expect(rulesProblem([{ ...row(), refillBelow: 1, refillTo: 2 }])).toBeUndefined();
  expect(rulesProblem([Object.assign(row(), { extra: true })])).toBeTruthy();
});

it('preserves invalid numbers, focuses a folded error and moves data without mutating input', () => {
  const initial = [row(), row(coal)];
  const v = editor(initial);
  v.edit('0:limit', '');
  expect(v.current()[0]!.limit).toBeNaN();
  expect(v.field('0:limit').value).toBe('');
  v.edit('0:limit', '1.2');
  fireEvent.click(v.card(0).getByText('下移'));
  expect(v.current()[1]!.itemId).toBe(iron);
  expect(v.field('1:limit').value).toBe('1.2');
  fireEvent.click(v.card(1).getByText(/收起 ·/));
  fireEvent.click(v.card(1).getByText(/第 2 行 · 单项限额/));
  expect(document.activeElement).toBe(v.field('1:limit'));
  v.edit('1:limit', '11');
  fireEvent.click(v.field('1:enabled'));
  expect(v.current()[1]).toEqual({ ...row(), limit: 11, enabled: false });
  expect(initial).toEqual([row(), row(coal)]);
  expect(rulesProblem(v.current())).toBeUndefined();
});

it('searches source IDs and session history, limits row count and confirms removal', () => {
  const v = editor([row()]);
  expect((v.getByLabelText('删除第 1 行') as HTMLButtonElement).disabled).toBe(true);
  v.edit('0:itemId', 'mod:ore/raw');
  fireEvent.blur(v.field('0:itemId'));
  fireEvent.click(v.getByText('添加物品'));
  expect(document.activeElement).toBe(v.field('1:itemId'));
  fireEvent.click(v.card(1).getByText('搜索 ID'));
  expect(v.card(1).getByText('mod:ore/raw')).toBeTruthy();
  fireEvent.change(v.card(1).getByRole('searchbox'), { target: { value: 'COA' } });
  expect(v.card(1).queryByText('mod:ore/raw')).toBeNull();
  fireEvent.click(v.card(1).getByText(coal));
  expect(v.current()[1]!.itemId).toBe(coal);
  fireEvent.click(v.getByLabelText('删除第 2 行'));
  fireEvent.click(v.getByText('取消'));
  expect(v.current()).toHaveLength(2);
  fireEvent.click(v.getByLabelText('删除第 2 行'));
  fireEvent.click(v.getByText('确认删除'));
  expect(v.current()).toHaveLength(1);
  for (let i = 1; i < 16; ++i) fireEvent.click(v.getByText('添加物品'));
  expect((v.getByText('添加物品') as HTMLButtonElement).disabled).toBe(true);
  expect(v.current()).toHaveLength(16);
  expect(rulesProblem([...v.current(), row()])).toContain('16');
});

it('locks grouped IDs, set and reserve but allows local conditions and all six comparisons', () => {
  const v = editor([row(), row(coal)], true);
  for (const key of ['itemId', 'reserve']) expect(v.field('0:' + key).disabled).toBe(true);
  expect((v.getByText('添加物品') as HTMLButtonElement).disabled).toBe(true);
  expect((v.getByLabelText('删除第 1 行') as HTMLButtonElement).disabled).toBe(true);
  v.edit('0:match', 'any');
  expect(v.current()[0]!.match).toBe('any');
  expect(rulesProblem(v.current())).toBeUndefined();
  const add = v.card(0).getByText('添加条件') as HTMLButtonElement;
  fireEvent.click(add);
  expect(v.field('0:0.itemId').disabled).toBe(false);
  v.edit('0:0.itemId', 'mod:another');
  v.edit('0:0.side', 'source');
  v.edit('0:0.value', '');
  expect(rulesProblem(v.current())).toContain('条件 1 · 比较值');
  v.edit('0:0.value', '8');
  for (const op of ITEM_CONDITION_OPS) {
    v.edit('0:0.op', op);
    expect(v.current()[0]!.conditions[0]).toEqual({ side: 'source', itemId: 'mod:another', op, value: 8 });
    expect(rulesProblem(v.current())).toBeUndefined();
  }
  for (let i = 1; i < 4; ++i) fireEvent.click(add);
  expect(add.disabled).toBe(true);
  fireEvent.click(v.getByLabelText('删除第 1 行 条件 1'));
  expect(v.current()[0]!.conditions).toHaveLength(4);
  fireEvent.click(v.getByText('确认删除'));
  expect(v.current()[0]!.conditions).toHaveLength(3);
  expect(add.disabled).toBe(false);
});

it('allows read-only inspection without edits', () => {
  const v = editor([row(), row(coal)], false, true);
  fireEvent.click(v.card(1).getByText(/展开 ·/));
  for (const field of v.container.querySelectorAll<HTMLInputElement>('input, select, button:not(.ire-heading)')) {
    expect(field.disabled).toBe(true);
  }
  expect(v.change).not.toHaveBeenCalled();
});
