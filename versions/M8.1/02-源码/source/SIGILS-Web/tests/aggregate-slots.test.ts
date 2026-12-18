import { describe, expect, it } from 'vitest';
import type { Factory, Slot } from '../packages/factory-model/src/index';
import { factoryToFlow, groupNodeSize } from '../apps/web/src/factoryToFlow';
import { SlotDrag, slotGridSize, tailDescription } from '../apps/web/src/slotGrid';
import { buildGroupSplit, buildSlotTransfer } from '../apps/web/src/groupActions';
import { splitPosition } from '../apps/web/src/navigation';
import { overlaps, rectangle } from '../apps/web/src/groupPlacement';

const items = (length: number) => Array.from({ length }, (_, i) => ({ periphId: 'a', slot: i + 1 }));
const tail = [{periphId:'b',slot:7},{periphId:'b',slot:8},{periphId:'a',slot:90},{periphId:'a',slot:66},{periphId:'b',slot:11, extra:'keep'}];
function example(slots: Slot[] = [...items(63), ...tail]): Factory {
  return { machines:{m:{id:'m',groups:['source','target'],x:0,y:0}},
    groups:{source:{id:'source',slots},target:{id:'target',slots:[{periphId:'a',slot:100}]}},
    pipes:{},available:{},missing:{} };
}

describe('item grid projection', () => {
  it('caps only item cards and measures the entire eighth row even for a single remaining slot', () => {
    expect(slotGridSize(63)).toEqual({columns:9,rows:7});
    expect(tailDescription(items(63))).toBeNull();
    for (const size of [64,72,73,320,321,1620,10000,65536]) {
      expect(slotGridSize(size)).toEqual({columns:9,rows:8});
      expect(groupNodeSize(size,false)).toEqual({width:266,height:281});
      expect(groupNodeSize(size,true).height).toBe(61);
    }
    expect(tailDescription(items(64))?.label).toBe('#64 · 1 槽');
    expect(tailDescription(items(1620))?.label).toBe('#64–1620 · 1557 槽');
    expect(slotGridSize(73,true).rows).toBe(9);
    const f=example(items(73));f.groups.source!.fluid=true;
    const node=factoryToFlow(f,{canWrite:true}).nodes.find(n=>n.id==='source')!;
    expect(node.data.canDragSlots).toBe(false);
    expect(node.style?.height).toBe(groupNodeSize(73,false,true).height);
  });
  it('shows actual adjacent runs only and keeps split and transfer in exact source order', () => {
    const f=example(), before=structuredClone(f), source=f.groups.source!, drag=new SlotDrag();
    expect(tailDescription(source.slots)?.title).toContain('b #7–8、a #90、a #66、b #11');
    const {slots}=drag.take(drag.start('m','source',source.slots,63),f);
    expect(slots).toEqual(tail);
    const split=buildGroupSplit(f,'source',slots,undefined);
    expect(split.requests[0]).toMatchObject({type:'GroupAdd',group:{slots:tail}});
    expect(split.requests[1]).toMatchObject({type:'GroupEdit',edits:{slots:items(63)}});
    const move=buildSlotTransfer(f,'source','target',slots);
    expect(move.requests[0]).toMatchObject({groupId:'source',edits:{slots:items(63)}});
    expect(move.requests[1]).toMatchObject({groupId:'target',edits:{slots:[...f.groups.target!.slots,...tail]}});
    expect(f).toEqual(before);
  });
  it('rejects stale, forged, replayed and hidden-index drags; normal chips move one real slot', () => {
    const f=example(), source=f.groups.source!, drag=new SlotDrag();
    const start=(i=63)=>drag.start('m','source',source.slots,i);
    const token=start(2);
    expect(drag.take(token,f).slots).toEqual([{periphId:'a',slot:3}]);
    expect(()=>drag.take(token,f)).toThrow();
    const valid=start();
    expect(()=>drag.take(valid+'x',f)).toThrow();
    expect(()=>drag.take(valid,f)).toThrow();
    expect(()=>drag.take(start(64),f)).toThrow();
    const stale=start(); source.slots.reverse();
    expect(()=>drag.take(stale,f)).toThrow();
    const changed=start();f.machines.m!.groups=['target'];
    expect(()=>drag.take(changed,f)).toThrow();
  });
  it('refuses ambiguous ownership without changing the factory', () => {
    const f=example(); f.groups.target!.slots.push(tail[0]!);
    expect(()=>buildGroupSplit(f,'source',tail,undefined)).toThrow(/多个容器/);
    f.groups.source!.slots.push(tail[0]!);
    expect(()=>buildSlotTransfer(f,'source','target',tail)).toThrow(/重复/);
  });
  it('reserves full aggregate dimensions when splitting next to folded siblings', () => {
    const f=example(items(1620));f.groups.target!.slots=[{periphId:'b',slot:1}];
    const {nodes}=factoryToFlow(f,{groupFolds:new Map([['target',true]])});
    const p=splitPosition({x:289,y:200},nodes[0]!,nodes,1557,true);
    for(const n of nodes.slice(1)) expect(overlaps({...p,...groupNodeSize(1557,false)},
      {...rectangle(n),...groupNodeSize(n.data.slots.length,false)},24,44)).toBe(false);
  });
});
