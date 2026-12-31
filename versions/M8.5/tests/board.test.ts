import {describe, it, expect} from 'vitest';
import {boardFor, boundedPosition, fittedView, growBoard, INITIAL_BOARD, LIMIT, limitDrags, workspaceZoom} from '../apps/web/src/board';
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
describe('dynamic workspace (B6)',()=>{
  it('grows only the approached edges with a 1024 gutter and 2048 steps',()=>{
    expect(LIMIT).toBe(1048576);
    expect(boardFor([])).toEqual({extent:[[-4096,-4096],[4096,4096]],width:8192,height:8192});
    expect(boardFor([frame(2772,0)])).toBe(INITIAL_BOARD);
    const right=boardFor([frame(2773,0)]);
    expect(right).toEqual({extent:[[-4096,-4096],[6144,4096]],width:10240,height:8192});
    expect(boardFor([frame(0,0)],right)).toBe(right);
    expect(boardFor([frame(-5121,0)],right)).toEqual({extent:[[-8192,-4096],[6144,4096]],width:14336,height:8192});
  });
  it('keeps outlying saved positions viewable without widening editing limits',()=>{
    const original=frame(-LIMIT-100,LIMIT+100);
    expect(boardFor([original]).extent).toEqual([[-LIMIT-100,-4096],[4096,LIMIT+300]]);
    expect(limitDrags([original])[0]!.extent).toEqual([[-LIMIT,-LIMIT],[LIMIT,LIMIT]]);
    expect(boundedPosition(original.position,300,200)).toEqual({x:-LIMIT,y:LIMIT-200});
    expect(original.position).toEqual({x:-LIMIT-100,y:LIMIT+100});
  });
  it('fits an opened edge warehouse inward without moving the stored anchor',()=>{
    const f=warehouse(1620), m=f.machines[storage]!;
    m.x=LIMIT-392; m.y=LIMIT-192;
    const opened=factoryToFlow(f,{groupFolds:new Map([['group:main',false]])});
    const node=opened.nodes.find(n=>n.id===storage)!;
    expect(boardFor(opened.nodes).extent[1]).toEqual([LIMIT,LIMIT]);
    expect(factoryToFlow(f).nodes.find(n=>n.id===storage)?.position).toEqual(node.position);
    expect(node.position.y).toBeLessThan(LIMIT-192);
    expect(node.position.y+Number(node.style?.height)).toBe(LIMIT);
    expect([m.x,m.y]).toEqual([LIMIT-392,LIMIT-192]);
  });
  it('reserves bottom and side frame padding on group drags',()=>{
    const child={...frame(16,68),id:'group',parentId:storage};
    expect(limitDrags([frame(LIMIT-1192,LIMIT-1192),child])[1]?.extent).toEqual([[16,68],[876,968]]);
  });
  it('grows vertically on camera motion and fits the actual viewport without changing the board',()=>{
    const next=growBoard(INITIAL_BOARD,{x:0,y:-3073,width:1,height:1});
    expect(next.extent).toEqual([[-4096,-6144],[4096,4096]]);
    expect(growBoard(next,{x:0,y:3072,width:1,height:1}).extent).toEqual([[-4096,-6144],[4096,6144]]);
    expect(fittedView([frame(-150,-100)],1440,900,false)).toEqual({x:0,y:0,zoom:1.15});
    expect(workspaceZoom(next)).toBe(240/10240);
    expect(boardFor([])).toBe(INITIAL_BOARD);
  });
});
