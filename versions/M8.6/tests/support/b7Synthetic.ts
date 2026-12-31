// Same topology as M8.4 tests/rebuild_web.py synthetic_b7. No game receipts required.
import { decodeFactory } from '../../packages/factory-model/src/slotCodec';

export function syntheticB7(afterMove: boolean) {
  const source = 'create:item_vault_54:g2';
  const target = 'create:item_vault_54:g1';
  const other = 'create:item_vault_56:g1';
  const sink = 'test:g1';
  const ids = [source, target, other, sink];
  const groups = Object.fromEntries(ids.map((id, i) => [id, { id, ranges: [['g32', i+1, i+1]] }]));
  const pipe = (id: string, from: string, to: string) => ({ id, from, to, enabled: false });
  const pipes = [pipe('p1', target, other), pipe('p2', other, target)];
  if (afterMove) pipes.push(pipe('p12v-split', source, sink));
  return decodeFactory({ formatVersion: 2, factory: {
    groups, available: {}, missing: {}, distributions: {}, machines: { m: { id: 'm', groups: ids } },
    pipes: Object.fromEntries(pipes.map(p => [p.id, p])),
  }});
}
