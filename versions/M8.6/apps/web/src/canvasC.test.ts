import {describe,expect,it} from 'vitest';
import type {Edge,Node} from 'reactflow';
import {finish} from './pipeRoute';
import {makePipeHit} from './pipeMarquee';
import {dragRoutes} from './dragRoutes';
import {labelInView,largeCanvas,routeInView} from './canvasPerformance';
import {type Wire,type Plan} from './wirePlan';
import {cameraAt,cameraOf,cameraKey,bookmarksKey,bookmarksOf} from './viewpoints';
import {INITIAL_BOARD,LIMIT} from './board';
import {faultOwners,mapFrame,mapMarks,markAt} from './mapMarks';
import {projectRegions} from './regions';
import type {PipeData} from './factoryToFlow';

const point=(x:number,y:number)=>({x,y});
const box=(x:number,y:number,size=4)=>({x,y,width:size,height:size});
const points=[point(0,0),point(0,150),point(200,150),point(200,0)];
const line=():Wire=>({...finish(points),signature:'saved',trunks:[],obstructed:false});
const link=(id:string,source='a',target='b')=>({id,source,target});

describe('Alt pipe marquee',()=>{
  it('tests each leg, including a crossing with both endpoints outside, and preserves earlier selection',()=>{
    const hit=makePipeHit(new Map([['x',line()]]),[link('x')],[],false,false,false);
    expect(hit(box(95,20),['y'])).toEqual(['y']);
    expect(hit(box(95,148),['y'])).toEqual(['y','x']);
    expect(hit(box(196,80),['x'])).toEqual(['x']);
  });
  it('skips hidden edges and the sections obscured by a machine title',()=>{
    const mask={left:-15,right:15,top:50,bottom:90,header:true};
    const hit=makePipeHit(new Map([['x',line()],['z',line()]]),[link('x')],[mask],false,false,false);
    expect(hit(box(-1,52),[])).toEqual([]);
    expect(hit(box(-1,88),[])).toEqual(['x']);
  });
  it('includes visible labels and maps a shared trunk badge to its visible members',()=>{
    const w=line();w.label=point(75,52);
    w.trunks.push({key:'in',ids:['x','y','z'],dot:point(0,30),pin:point(0,0),badge:point(40,30)});
    const plan:Plan=new Map([['x',w]]);
    const edges=[{...link('x'),data:{size:{width:50,height:20}} as PipeData},link('y')];
    const hit=makePipeHit(plan,edges,[],true,false,true);
    expect(hit(box(93,55),[])).toEqual(['x']);expect(hit(box(40,30),[])).toEqual(['x','y']);
    const hidden=makePipeHit(plan,edges,[],false,false,false);
    expect(hidden(box(93,55),[])).toEqual([]);expect(hidden(box(40,30),[])).toEqual([]);
  });
});

describe('large canvas',()=>{
  it('keeps wide callouts at the viewport edge and reloads them after a pan',()=>{
    const view={transform:[-300,-100,2] as [number,number,number],width:600,height:400};
    const size={width:240,height:22};
    expect(labelInView(point(560,100),size,view)).toBe(true);
    expect(labelInView(point(700,100),size,view)).toBe(false);
    expect(labelInView(point(700,100),size,{...view,transform:[-850,-100,2]})).toBe(true);
    expect(labelInView(point(200,375),size,view)).toBe(false);
    expect(labelInView(point(200,375),size,{...view,height:0})).toBe(true);
  });
  it('stops motion when the viewport sits in the empty middle of a U shaped route',()=>{
    const view={transform:[-100,-10,2] as [number,number,number],width:180,height:80};
    expect(routeInView(points,view)).toBe(false);
    expect(routeInView(points,{...view,transform:[-100,-260,2]})).toBe(true);
    expect(routeInView(points,{...view,width:0})).toBe(false);
    expect(largeCanvas(757,124)).toBe(true);expect(largeCanvas(14,11)).toBe(false);
  });
  it('reuses stationary paths and reconnects only the changed endpoint without modifying the settled plan',()=>{
    const base:Plan=new Map([['x',line()],['y',line()]]);
    const pin=(id:string)=>id==='a'?point(0,0):id==='b'?point(200,0):point(205,14);
    const result=dragRoutes([link('x'),link('y','a','c')],base,[],new Map(),pin);
    expect(result.get('x')).toBe(base.get('x'));
    expect(result.get('y')).not.toBe(base.get('y'));
    expect(result.get('y')?.points.at(-1)).toEqual(point(205,14));
    expect(base.get('y')?.points.at(-1)).toEqual(point(200,0));
  });
  it('translates locked bends on a group drag and drops unmeasured lines from preview',()=>{
    const from=point(10,22),to=point(210,22);
    const saved=new Map([['x',{source:'a',target:'b',locked:true,points}]]);
    const result=dragRoutes([link('x'),link('z','c')],new Map(),[],saved,id=>id==='a'?from:id==='b'?to:undefined);
    expect(result.get('x')?.points).toEqual(points.map(p=>point(p.x+10,p.y+22)));
    expect(result.has('z')).toBe(false);
  });
});

describe('map and camera',()=>{
  const machines:Node[]=['a','b'].map((id,i)=>({id,type:'machine',position:point(300*i,0),width:200,height:200,data:{nickname:'机器'+id}}));
  const nodes:Node[]=[...machines,...machines.map(m=>({id:m.id+'1',type:'group',parentId:m.id,data:{},position:point(0,50),selected:m.id==='a'}))];
  const edges:Edge[]=[link('ab','a1','b1')];
  const area={id:'area',name:'测试区',color:'#c290e0',members:['a','b'],folded:false};
  it('prefers a machine over an enclosing area and projects a selected child into the map',()=>{
    const marks=mapMarks(projectRegions(nodes,edges,[area]).nodes,new Set());
    expect(markAt(marks,point(100,100),1)).toMatchObject({id:'a',selected:true,color:area.color,name:'机器a · 测试区'});
    expect(mapFrame(INITIAL_BOARD,marks,false).size).toBeLessThan(mapFrame(INITIAL_BOARD,marks,true).size);
    expect(mapFrame(INITIAL_BOARD,[],false).size).toBe(8192);
  });
  it('shows a fault even inside a folded region with filtered pipes',()=>{
    const owners=faultOwners(nodes,edges,new Set(['ab']));
    expect([...owners]).toEqual(['a','b']);
    const folded=projectRegions(nodes,[],[{...area,folded:true}]).nodes;
    expect(mapMarks(folded,owners)).toMatchObject([{id:'area',folded:true,fault:true}]);
  });
  it('saves a flow-space center, scopes cameras and rejects invalid or duplicate bookmarks',()=>{
    const c=cameraAt({transform:[-60,100,.5],width:800,height:600});
    expect(c).toEqual({x:920,y:400,zoom:.5});expect(cameraOf(c)).toEqual(c);
    expect(cameraOf({...c,zoom:Infinity})).toBeUndefined();expect(cameraOf({...c,x:LIMIT+1})).toBeUndefined();
    expect(cameraKey('a')).not.toBe(cameraKey('b'));expect(cameraKey('a')).not.toBe(bookmarksKey('a'));
    expect(bookmarksOf([null,{...c,name:'  '},{...c,name:' 中心 '},{...c,name:'中心'},{...c,name:'坏',zoom:0}])).toEqual([{...c,name:'中心'}]);
  });
});
