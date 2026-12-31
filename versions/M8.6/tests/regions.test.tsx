// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { ReactFlowProvider, type Edge, type Node, type NodeProps } from 'reactflow';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RegionNode } from '../apps/web/src/RegionNode';
import { projectRegions, type Region, type RegionNodeData } from '../apps/web/src/regions';
import { pipeObstacles } from '../apps/web/src/pipeRoute';

const left:Region = {id:'area:a',name:'原料区',color:'#65b8ce',members:['A','B'],folded:false};
const right:Region = {...left,id:'area:b',name:'加工区',members:['C'],folded:true};
function machine(id:string,x:number,y:number):Node {
  return {id,type:'machine',position:{x,y},style:{width:240,height:150},data:{}};
}
function group(id:string,parentId:string):Node {
  return {id,type:'group',parentId,position:{x:16,y:68},style:{width:150,height:60},data:{machineId:parentId}};
}
const nodes = [machine('A',-20,100),machine('B',400,0),machine('C',910,300),
  group('orphaned-name:1','A'),group('b','B'),group('other','C')];
const edges:Edge[] = [
  {id:'internal',source:'orphaned-name:1',target:'b',data:{missing:true}},
  {id:'out',source:'b',target:'other',type:'verticalPipe',selected:true,sourceHandle:'old-src',targetHandle:'old-dst',
    data:{unit:'fluid',missing:false},className:'pipe-fluid is-active-pipe',style:{stroke:'green'}},
  {id:'parallel',source:'b',target:'other',data:{disabled:true}},
  {id:'back',source:'other',target:'orphaned-name:1'},
];
const fold:Region = {...left,folded:true};
const pipes={internal:{state:'error'},out:{state:'blocked'},back:{state:'reserved'},parallel:{state:'disabled'}};

afterEach(()=>{cleanup();vi.unstubAllGlobals()});

describe('region projection',()=>{
  it('bounds use full member frames, absolute positions, projected drag and current dimensions',()=>{
    const view=projectRegions(nodes,edges,[left],{selectedId:left.id,draggable:false,pipes});
    const area=view.nodes[0]!;
    expect(area).toMatchObject({id:left.id,type:'region',dragHandle:'.region-titlebar',connectable:false,
      draggable:false,deletable:false,position:{x:-36,y:-52},style:{width:692,height:36},
      data:{machineCount:2,pipeCount:4,errorCount:2,bounds:{x:-36,y:-52,width:692,height:318}}});
    expect(area.className).toContain('selected');
    expect(pipeObstacles(view.nodes)[0]).toMatchObject({left:-36,top:-52,right:656,bottom:-16});
    expect(view.edges).toEqual(edges);
    expect(view.nodes.slice(1)).toEqual(nodes);
    const resized=nodes.map(n=>n.id==='B'?{...n,position:{x:430,y:60},style:{width:380,height:300}}:n);
    expect(projectRegions(resized,edges,[left]).nodes[0]!.data.bounds).toEqual({x:-36,y:8,width:862,height:368});
  });
  it('keeps IDs, details, direction and distinct parallel pipes across two folded regions',()=>{
    const original=structuredClone({nodes,edges});
    const view=projectRegions(nodes,edges,[fold,right],{pipes});
    expect(view.nodes.map(n=>n.id)).toEqual([left.id,right.id]);
    expect(view.nodes[0]!.data).toMatchObject({machineCount:2,pipeCount:4,errorCount:2});
    expect(view.nodes[1]!.data).toMatchObject({machineCount:1,pipeCount:3,errorCount:1});
    expect(view.edges.map(e=>[e.id,e.source,e.target])).toEqual([
      ['out',left.id,right.id],['parallel',left.id,right.id],['back',right.id,left.id]]);
    const projected=view.edges[0]!;
    expect(projected).toMatchObject({type:'verticalPipe',selected:true,className:'pipe-fluid is-active-pipe',style:{stroke:'green'}});
    expect(projected.data).toBe(edges[1]!.data);
    expect(projected.sourceHandle).toBeUndefined();expect(projected.targetHandle).toBeUndefined();
    expect({nodes,edges}).toEqual(original);
    expect(projectRegions(nodes,edges,[left,{...right,folded:false}]).edges).toEqual(original.edges);
  });
  it('reroutes only the folded endpoint and removes its child obstacles',()=>{
    const view=projectRegions(nodes,edges,[right]);
    expect(view.edges[0]).toBe(edges[0]);
    expect(view.edges[1]).toMatchObject({source:'b',target:right.id,sourceHandle:'old-src'});
    expect(view.edges[3]).toMatchObject({source:right.id,target:'orphaned-name:1'});
    expect(view.nodes.map(n=>n.id)).toEqual([right.id,'A','B','orphaned-name:1','b']);
    expect(pipeObstacles(view.nodes)[0]).toMatchObject({left:894,top:248,right:1154,bottom:334});
  });
  it('ignores stale members and collisions and assigns each machine at most once',()=>{
    const view=projectRegions(nodes,edges,[{...left,id:'b'},fold,{...right,members:['B','C','C','gone']}]);
    expect(view.nodes.map(n=>[n.id,n.data.members])).toEqual([[left.id,['A','B']],[right.id,['C']]]);
    const unchanged=projectRegions(nodes,edges,[{...fold,members:['deleted']}]);
    expect(unchanged.nodes).toBe(nodes);expect(unchanged.edges).toBe(edges);
  });
  it('renders inert proxy pins only while folded and forwards the fold command once',()=>{
    vi.stubGlobal('React',React);
    const onToggle=vi.fn(),onClick=vi.fn();
    const view=(area:Region)=>{
      const node=projectRegions(nodes,edges,[area],{onToggle,pipes}).nodes[0]!;
      const props: NodeProps<RegionNodeData> = {
        id:node.id, data:node.data, type:'region', dragging:false, selected:false,
        isConnectable:false, xPos:node.position.x, yPos:node.position.y, zIndex:node.zIndex ?? 0,
      };
      return <ReactFlowProvider><div onClick={onClick}><RegionNode {...props} /></div></ReactFlowProvider>;
    };
    const ui=render(view(left));
    expect(ui.container.querySelectorAll('.react-flow__handle')).toHaveLength(0);
    fireEvent.click(ui.getByRole('button',{name:'折叠区域 原料区'}));
    expect(onToggle).toHaveBeenCalledTimes(1);expect(onToggle).toHaveBeenCalledWith(left.id);expect(onClick).not.toHaveBeenCalled();
    ui.rerender(view(fold));
    expect(ui.container.querySelectorAll('.react-flow__handle:not(.connectable)')).toHaveLength(2);
    expect(ui.container.querySelector('.region-fault')?.textContent).toContain('2');
    expect(ui.getByRole('button',{name:'展开区域 原料区'}).getAttribute('aria-expanded')).toBe('false');
  });
});
