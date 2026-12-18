import {describe, it, expect} from 'vitest';
import {boardFor, boundedPosition, constrainedCenter, limitDrags, nearEdge} from '../apps/web/src/board';
import {factoryToFlow} from '../apps/web/src/factoryToFlow';
import {sampleFactory} from '../apps/web/src/sampleFactory';
import type {Node} from 'reactflow';

function warehouse(total:number) {
  const f=structuredClone(sampleFactory);
  f.groups['group:main']!.slots=Array.from({length:total-1},(_,i)=>({periphId:'minecraft:chest_0',slot:i+1}));
  return f;
}
const storage='machine:storage';
const frame=(x:number,y:number):Node=>({id:storage,position:{x,y},style:{width:300,height:200},data:{}});
describe('whole machine folding',()=>{
  it('leaves exactly 320 slots across multiple groups open',()=>{
    const {nodes}=factoryToFlow(warehouse(320));
    expect(nodes.find(n=>n.id===storage)?.data.folded).toBe(false);
    expect(nodes.filter(n=>n.parentId===storage)).toHaveLength(2);
  });
  it('shows 321 on entry and folds only on request, retaining both directions without editing the snapshot',()=>{
    const f=warehouse(321), original=structuredClone(f);
    const {nodes,edges}=factoryToFlow(f);
    expect(nodes.find(n=>n.id===storage)?.data).toMatchObject({folded:false,slotCount:321,groupCount:2});
    const children=nodes.filter(n=>n.parentId===storage);
    expect(children.map(n=>n.data.collapsed)).toEqual([false,false]);
    expect(edges.map(e=>[e.source,e.target])).toEqual([['group:main','group:input'],['group:output','group:overflow']]);
    const manual=factoryToFlow(f,{groupFolds:new Map(children.map(n=>[n.id,true]))});
    expect(manual.nodes.find(n=>n.id===storage)?.data.folded).toBe(true);
    expect(manual.nodes.filter(n=>n.parentId===storage).map(n=>n.data.collapsed)).toEqual([true,true]);
    expect(manual.edges).toEqual(edges);
    expect(f).toEqual(original);
  });
  it('keeps an explicit expand on a refreshed snapshot and restores real endpoints',()=>{
    const groupFolds=new Map([['group:main',false],['group:overflow',false]]);
    for(const total of [321,1620]) {
      const {nodes,edges}=factoryToFlow(warehouse(total),{groupFolds});
      expect(nodes.find(n=>n.id===storage)?.data.folded).toBe(false);
      expect(nodes.filter(n=>n.parentId===storage)).toHaveLength(2);
      expect(edges[0]?.source).toBe('group:main');
      expect(edges[1]?.target).toBe('group:overflow');
    }
  });
});
describe('fold and transport presentation',()=>{
  it('expands one card without opening its siblings or changing its ports',()=>{
    const f=warehouse(1620);
    const {nodes}=factoryToFlow(f,{groupFolds:new Map([['group:main',true],['group:overflow',false]]),canWrite:true});
    expect(nodes.filter(n=>n.parentId===storage).map(n=>[n.data.collapsed,n.data.canConnect])).toEqual([[true,true],[false,true]]);
    expect(nodes.find(n=>n.id===storage)?.data.folded).toBe(false);
  });
  it('recognises wired packagers on either end, including merged and renamed groups',()=>{
    const f=structuredClone(sampleFactory);
    f.groups['group:input']!.nickname='任意别名';
    f.groups['group:input']!.slots=[{periphId:'chest_4',slot:1},{periphId:'Create_Packager_83',slot:1}];
    f.groups['group:output']!.slots[0]!.periphId='create:re_packager_2';
    for(const edge of factoryToFlow(f).edges){
      expect(edge.className).toBe('pipe-package');
      expect(edge.style?.stroke).toBe('#ffcf40');
      expect(edge.markerEnd).toMatchObject({color:edge.style?.stroke});
    }
  });
  it('keeps ordinary items blue even if renamed Package, fluids green, disabled grey and missing red',()=>{
    const f=structuredClone(sampleFactory), g=f.groups['group:input']!;
    const edge=()=>factoryToFlow(f).edges[0]!;
    g.nickname='Package';g.slots[0]!.periphId='minecraft:chest_5';
    expect(edge().style?.stroke).toBe('#50a9c5');
    f.groups['group:main']!.fluid=g.fluid=true;
    expect(edge().style?.stroke).toBe('#65b849');
    delete f.groups['group:main']!.fluid;delete g.fluid;
    g.slots[0]!.periphId='create:packager_0';f.pipes['pipe:main-input']!.enabled=false;
    expect(edge().style?.stroke).toBe('#969696');
    f.missing['create:packager_0']=true;
    expect(edge().style?.stroke).toBe('#f26464');
  });
});
describe('finite working area',()=>{
  it('includes frame dimensions and grows in 2048-unit steps',()=>{
    expect(boardFor([]).extent).toEqual([[-4096,-4096],[4096,4096]]);
    expect(boardFor([frame(3796,0)]).size).toBe(8192);
    expect(boardFor([frame(3797,0)]).size).toBe(10240);
    expect(boardFor([frame(-5121,0)]).size).toBe(12288);
    expect(boardFor([frame(0,0)],12288).size).toBe(12288);
  });
  it('keeps outlying saved positions viewable without widening editing limits',()=>{
    const original=frame(-9100,9000);
    expect(boardFor([original])).toEqual({size:16384,legacy:true,extent:[[-9100,-8192],[8192,9200]]});
    expect(limitDrags([original])[0]!.extent).toEqual([[-8192,-8192],[8192,8192]]);
    expect(original.position).toEqual({x:-9100,y:9000});
    expect(boundedPosition(original.position,300,200)).toEqual({x:-8192,y:7992});
  });
  it('fits an opened edge warehouse inward without moving the stored anchor',()=>{
    const f=warehouse(1620), m=f.machines[storage]!;
    m.x=7800; m.y=8000;
    const opened=factoryToFlow(f,{groupFolds:new Map([['group:main',false]])});
    expect(boardFor(opened.nodes)).toMatchObject({size:16384,legacy:false});
    expect(factoryToFlow(f).nodes.find(n=>n.id===storage)?.position).toEqual(opened.nodes.find(n=>n.id===storage)?.position);
    expect(opened.nodes.find(n=>n.id===storage)?.position.y).toBeLessThan(8000);
    expect(m.y).toBe(8000);
  });
  it('reserves bottom and side frame padding on group drags',()=>{
    const child={...frame(16,68),id:'group',parentId:storage};
    expect(limitDrags([frame(7000,7000),child])[1]?.extent).toEqual([[16,68],[876,968]]);
  });
  it('warns at 128 and keeps a large viewport centered',()=>{
    expect(nearEdge({x:-3968,y:0,width:1,height:1},8192)).toBe(true);
    expect(nearEdge({x:3966,y:0,width:1,height:1},8192)).toBe(false);
    expect(constrainedCenter(5000,-4096,4096,1440,1)).toBe(3376);
    expect(constrainedCenter(100,-4096,4096,1440,0.05)).toBe(0);
  });
});
