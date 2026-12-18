import { validateFactoryReferences, validateFactoryShape, type Factory, type Slot } from './index';

export type Run = [string] | [string, number, number] | { raw: Slot };
export type Budget = { left: number };
const GROUP_LIMIT = 65536;
export const FACTORY_LIMIT = 131072;
function check(condition: unknown): asserts condition {
  if (!condition) throw new Error('无效的 V2 槽位区间、归属或容量');
}
export function record(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}
function validId(id: unknown): asserts id is string {
  check(typeof id === 'string' && id.length > 0);
}
function number(n: unknown): asserts n is number {
  check(typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= 2147483647);
}
function validSlot(s: unknown): asserts s is Slot {
  check(record(s)); validId(s.periphId);
  if ('slot' in s) number(s.slot);
}

/** Never sort. Order determines natural transport and positional edits. */
export function encodeSlots(slots: readonly Slot[]): { runs: Run[] } {
  check(Array.isArray(slots) && slots.length <= GROUP_LIMIT);
  const runs: Run[] = [];
  for (const s of slots) {
    validSlot(s);
    if (Object.keys(s).some(k => k !== 'periphId' && k !== 'slot')) {
      runs.push({raw: {...s}}); continue;
    }
    const last = runs.at(-1);
    if (s.slot === undefined) runs.push([s.periphId]);
    else if (Array.isArray(last) && last.length === 3 && last[0] === s.periphId && last[2] + 1 === s.slot) last[2] = s.slot;
    else runs.push([s.periphId,s.slot,s.slot]);
  }
  return { runs };
}

export function decodeSlots(token: unknown, budget: Budget = {left: GROUP_LIMIT}): Slot[] {
  check(record(token) && Array.isArray(token.runs) && token.runs.length <= GROUP_LIMIT);
  const slots: Slot[] = [];
  for (const run of token.runs) {
    if (record(run)) {
      check(Object.keys(run).length === 1); validSlot(run.raw); slots.push({...run.raw});
    } else {
      check(Array.isArray(run) && (run.length === 1 || run.length === 3));
      const [periphId, first, last] = run; validId(periphId);
      if (run.length === 1) slots.push({periphId});
      else {
        number(first); number(last);
        check(first <= last && last - first + 1 <= Math.min(GROUP_LIMIT, budget.left) - slots.length);
        for (let slot = first; slot <= last; slot++) slots.push({periphId,slot});
      }
    }
    check(slots.length <= Math.min(GROUP_LIMIT, budget.left));
  }
  budget.left -= slots.length;
  return slots;
}

export function validateOwnership(f: Factory) {
  const seen = new Set<string>();
  for (const g of Object.values(f.groups)) for (const s of g.slots) {
    const key = JSON.stringify([s.periphId,s.slot]);
    check(!seen.has(key) && seen.size < FACTORY_LIMIT); seen.add(key);
  }
}
function validate(f: unknown): asserts f is Factory {
  const issue = validateFactoryShape(f)[0] ?? validateFactoryReferences(f as Factory)[0];
  if (issue) throw new Error('无效的 V2 工厂数据：' + issue.path + '：' + issue.message);
  for(const group of Object.values((f as Factory).groups)) {
    if(group.autoFull!==undefined){
      check(record(group.autoFull) && !group.fluid);
      for(const [id,n] of Object.entries(group.autoFull)) {validId(id);number(n);check(n<=GROUP_LIMIT);}
    }
  }
  validateOwnership(f as Factory);
}
export function encodeFactory(factory: Factory) {
  validate(factory);
  const groups = Object.fromEntries(Object.entries(factory.groups).map(([id,g]) => {
    check(!('ranges' in g));
    const {slots,...fields} = g;
    return [id, {...fields, ranges: encodeSlots(slots).runs}];
  }));
  return {formatVersion: 2 as const, factory: {...factory,distributions: factory.distributions ?? {},groups}};
}
export function decodeFactory(doc: unknown): Factory {
  check(record(doc) && doc.formatVersion === 2 && record(doc.factory) && record(doc.factory.groups) && record(doc.factory.distributions));
  const budget = {left: FACTORY_LIMIT};
  const groups = Object.fromEntries(Object.entries(doc.factory.groups).map(([id,g]) => {
    check(record(g) && !('slots' in g));
    const {ranges,...fields} = g;
    return [id, {...fields, slots: decodeSlots({runs:ranges},budget)}];
  }));
  const f = {...doc.factory,groups}; validate(f); return f;
}
