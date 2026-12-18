import { ITEM_CONDITION_OPS, itemId, itemRulesError, type ItemRule } from '../../../packages/factory-model/src/index';

export const quantities = {
  refillBelow: '低于启动', refillTo: '补至', reserve: '来源保留', limit: '单项限额',
} as const;

const integerHint = '须为 0 到 2147483647 的整数';
const idHint = '须为小写注册 ID，最多 256 个字符，例如 minecraft:iron_ingot';
const validCount = (n: number) => Number.isInteger(n) && n >= 0 && n <= 2147483647;

// NaN is an invalid draft, not an implicit zero. Reject decimal/exponent text
// before conversion, including fractions that round to integers in JS.
export function parseCount(text: string): number {
  if (!/^[0-9]+$/.test(text)) return NaN;
  const n = Number(text);
  return validCount(n) ? n : NaN;
}

export interface FieldIssue { field: string; message: string }

/** Give the first actionable field in each card; disabled rules are checked too. */
export function rowIssue(row: ItemRule, index: number, rules: ItemRule[]): FieldIssue | undefined {
  const issue = (field: string, why: string) => ({ field, message: '第 ' + (index + 1) + ' 行 · ' + why });
  if (!row) return issue('itemId', '物品规则缺失');
  if (!itemId(row.itemId)) return issue('itemId', '物品 ID ' + idHint);
  const first = rules.findIndex(other => other?.itemId === row.itemId);
  if (first < index) return issue('itemId', '物品 ID 与第 ' + (first + 1) + ' 行重复');
  if (typeof row.enabled !== 'boolean') return issue('enabled', '启用状态无效');
  for (const key of Object.keys(quantities) as (keyof typeof quantities)[]) {
    if (!validCount(row[key])) return issue(key, quantities[key] + integerHint);
  }
  if (row.refillBelow !== 0 || row.refillTo !== 0) {
    if (row.refillBelow === 0) return issue('refillBelow', '启动值须大于 0，或将补货两项都设为 0');
    if (row.refillTo <= row.refillBelow) return issue('refillTo', '补至值须大于启动值，或将补货两项都设为 0');
  }
  if (row.match !== 'all' && row.match !== 'any') return issue('match', '请选择条件组合方式');
  if (!Array.isArray(row.conditions) || row.conditions.length > 4) return issue('conditions', '只允许 0 到 4 条条件');
  for (const [j, c] of row.conditions.entries()) {
    const bad = (key: string, why: string) => issue(j + '.' + key, '条件 ' + (j + 1) + ' · ' + why);
    if (!c || c.side !== 'source' && c.side !== 'target') return bad('side', '请选择来源或目标');
    if (!itemId(c.itemId)) return bad('itemId', '物品 ID ' + idHint);
    if (!ITEM_CONDITION_OPS.includes(c.op)) return bad('op', '请选择比较符');
    if (!validCount(c.value)) return bad('value', '比较值' + integerHint);
  }
}

export function rulesProblem(rules: ItemRule[]): string | undefined {
  // Keep the model's structural checks (e.g. unknown keys and sparse arrays).
  const problem = itemRulesError(rules);
  if (!problem) return undefined;
  if (!Array.isArray(rules) || rules.length < 1 || rules.length > 16) return '请设置 1 到 16 行物品规则';
  for (const [i, row] of rules.entries()) {
    const issue = rowIssue(row, i, rules);
    if (issue) return issue.message;
  }
  return problem;
}
