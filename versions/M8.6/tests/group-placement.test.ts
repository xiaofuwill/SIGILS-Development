import { describe, expect, it } from 'vitest';
import type { Factory } from '../packages/factory-model/src/index';
import { factoryToFlow, groupNodeSize } from '../apps/web/src/factoryToFlow';
import { expandFrames, overlaps, rectangle, placeGroup } from '../apps/web/src/groupPlacement';
import { splitPosition } from '../apps/web/src/navigation';
import { buildGroupSplit } from '../apps/web/src/groupActions';

function fixture(): Factory {
  return {machines:{m:{id:'m',groups:['full'],x:120,y:75}},
    groups:{full:{id:'full',slots:Array.from({length:27},(_,i)=>({periphId:'m',slot:i+1}))}},
    pipes:{},missing:{},available:{}};
}
describe('M7.3 split placement',()=>{
  it('reserves a complete 150-wide card by the right edge when splitting #8',()=>{
    const factory=fixture(), {nodes}=factoryToFlow(factory);
    const p=splitPosition({x:408,y:161},nodes[0]!,nodes,1,true);
    const batch=buildGroupSplit(factory,'full',[factory.groups.full!.slots[7]!],undefined,undefined,p);
    const add=batch.requests[0]!;
    if(add.type!=='GroupAdd') throw new Error('no add');
    expect(add.group).toMatchObject({x:306,y:68,slots:[{periphId:'m',slot:8}]});
    expect(batch.requests).toHaveLength(2);
  });
  it('repairs already overlapping saved cards without mutating their stored coordinates',()=>{
    const f=fixture(); f.machines.m!.groups.push('old');
    f.groups.old={id:'old',x:246,y:63,slots:f.groups.full!.slots.splice(7,1)};
    const before=structuredClone(f), {nodes}=factoryToFlow(f);
    const [parent,first,next]=nodes.map(rectangle);
    expect(first).toMatchObject({x:16,y:68});
    expect(overlaps(first!,next!)).toBe(false);
    expect(parent!.width).toBeGreaterThan(next!.x+next!.width);
    expect(f).toEqual(before);
    expect(factoryToFlow(f).nodes.map(rectangle)).toEqual(nodes.map(rectangle));
  });
  it('uses a new row if a right-hand neighbour blocks horizontal expansion',()=>{
    const first={x:16,y:68,...groupNodeSize(27,false)};
    const p=placeGroup({x:231,y:68,...groupNodeSize(1,false)},[first],
      {x:0,y:0,width:298,height:233},[{x:325,y:0,width:260,height:220}]);
    expect(p).toEqual({x:16,y:253});
  });
  it('protects the expanded footprint of a folded source',()=>{
    const f=fixture(), {nodes}=factoryToFlow(f,{groupFolds:new Map([['full',true]])});
    const p=splitPosition({x:225,y:210},nodes[0]!,nodes,2,true);
    expect(overlaps({...p,...groupNodeSize(2,false)},{x:16,y:68,...groupNodeSize(27,false)})).toBe(false);
  });
  it('expands past the original right and bottom boundaries in one gesture without moving the owner',()=>{
    const {nodes}=factoryToFlow(fixture());const parent=nodes[0]!, child={...nodes[1]!,position:{x:520,y:300}};
    const view=expandFrames([parent,child]);
    expect(view[0]!.position).toEqual({x:120,y:75});
    expect(view[0]!.style).toMatchObject({width:802,height:465});
    expect(parent.style?.width).toBe(298);
  });
});
