import { describe, it, expect } from 'vitest';
import { pipeObstacles, pipeRoute, planPipes } from '../apps/web/src/pipeRoute';
import { factoryToFlow, GROUP_GAP } from '../apps/web/src/factoryToFlow';
import { pipeLabel } from '../apps/web/src/pipeLabel';
import { sampleFactory } from '../apps/web/src/sampleFactory';

describe('B3 top input and bottom output', () => {
  it('preserves stored endpoints and saved positions', () => {
    const original=JSON.stringify(sampleFactory);
    const {nodes,edges}=factoryToFlow(sampleFactory,{canWrite:true});
    const group=nodes.find(n=>n.id==='group:main')!;
    expect(group.position).toEqual({x:24,y:76});
    expect(group.data.canConnect).toBe(true);
    expect(pipeObstacles([nodes.find(n=>n.id==='machine:storage')!,group])[1]).toMatchObject({left:104,top:176});
    for (const edge of edges) {
      const pipe=sampleFactory.pipes[edge.id]!;
      expect(edge).toMatchObject({source:pipe.from,target:pipe.to,type:'verticalPipe'});
    }
    expect(JSON.stringify(sampleFactory)).toBe(original);
  });
  it('leaves room for facing handles in automatic layout, including collapsed cards', () => {
    const f=structuredClone(sampleFactory);
    for (const g of Object.values(f.groups)) delete g.y;
    const {nodes}=factoryToFlow(f,{groupFolds:new Map([['group:main',true]])});
    const [a,b]=nodes.filter(n=>n.parentId==='machine:storage');
    expect(b!.position.y-a!.position.y-Number(a!.style?.height)).toBeGreaterThanOrEqual(GROUP_GAP);
    expect(a!.data.canConnect).toBe(false);
  });
  for (const [name,x,y] of [['down',260,300],['across',260,100],['up',260,-220],['return',0,-220],['close',0,108]] as const) {
    it('leaves down and enters down: '+name, () => {
      const {points}=pipeRoute({x:0,y:100},{x,y},[{left:-75,right:75,top:10,bottom:95},{left:x-75,right:x+75,top:y+5,bottom:y+90}]);
      expect(points[1]!.x).toBe(0); expect(points[1]!.y).toBeGreaterThan(100);
      expect(points.at(-2)!.x).toBe(x); expect(points.at(-2)!.y).toBeLessThan(y);
      expect(points.slice(1).every((p,i)=>p.x===points[i]!.x || p.y===points[i]!.y)).toBe(true);
      if (name==='return') expect(points.some(p=>Math.abs(p.x)>75)).toBe(true);
    });
  }
  it('draws one straight run past the target title for aligned or nearly aligned ports', () => {
    for (const x of [173,168,180]) {
      const start={x:173,y:28}, end={x,y:371};
      const r=pipeRoute(start,end,[{left:78,right:316,top:309,bottom:347,header:true}]);
      expect(r.points).toEqual([start,end]);
      expect(r.label.x).toBeCloseTo((173+x)/2);
      expect(r.label.y).toBeCloseTo(199.5);
    }
  });
  it('centres labels halfway along the complete return path, not the longest horizontal', () => {
    const r=pipeRoute({x:0,y:400},{x:200,y:0},[]);
    expect(r.label).toEqual({x:100,y:200});
  });
  it('keeps machine frames draggable underneath pipes and group controls', () => {
    const {nodes,edges}=factoryToFlow(sampleFactory);
    expect(nodes.filter(n=>n.type==='machine').every(n=>n.draggable && n.style?.pointerEvents!=='none')).toBe(true);
    expect(nodes.filter(n=>n.type==='group').every(n=>n.zIndex!>edges[0]!.zIndex!)).toBe(true);
    expect(edges[0]!.zIndex).toBeGreaterThan(0);
  });
  it('separates the two opposite flows and labels from the barrel/chest layout',()=>{
    const requests=[
      {id:'down',source:'barrel',target:'chest',start:{x:661,y:214},end:{x:149,y:352},label:'管道'},
      {id:'up',source:'chest',target:'barrel',start:{x:149,y:503},end:{x:661,y:63},label:'原料回流'},
    ];
    const boxes=[{left:512,right:810,top:0,bottom:38,header:true},{left:528,right:794,top:68,bottom:209},
      {left:0,right:298,top:289,bottom:327,header:true},{left:16,right:282,top:357,bottom:498}];
    const routes=planPipes(requests,boxes), reverseOrder=planPipes(requests.slice().reverse(),boxes);
    const down=routes.get('down')!,up=routes.get('up')!;
    expect(up.points.some(p=>p.x<0 || p.x>820)).toBe(true);
    expect(Math.abs(up.label.y-down.label.y)).toBeGreaterThan(28);
    expect(down.path).toEqual(reverseOrder.get('down')!.path);
    expect(up.path).toEqual(reverseOrder.get('up')!.path);
    expect(up.label).toEqual(up.at(up.length/2));
  });
  it('moves labels away from a crossing even if the strokes cannot avoid it',()=>{
    const routes=planPipes([
      {id:'a',source:'a',target:'b',start:{x:0,y:0},end:{x:0,y:400},label:'管道'},
      {id:'b',source:'c',target:'d',start:{x:-180,y:100},end:{x:180,y:300},label:'返程'},
    ],[]);
    const a=routes.get('a')!, b=routes.get('b')!;
    expect(a.points).toHaveLength(2);
    expect(Math.abs(a.label.y-b.label.y)>=28 || Math.abs(a.label.x-b.label.x)>=48).toBe(true);
  });
  it('separates parallel runs and keeps their actual endpoints',()=>{
    const routes=planPipes([0,1].map(i=>({id:String(i),source:'a'+i,target:'b'+i,
      start:{x:0,y:10},end:{x:400,y:220},label:'管道'})),[]);
    const one=routes.get('0')!, two=routes.get('1')!;
    expect(one.path).not.toEqual(two.path);
    expect(two.points[0]).toEqual(one.points[0]);
    expect(two.points.at(-1)).toEqual(one.points.at(-1));
    expect(Math.abs(one.label.y-two.label.y)>=28 || Math.abs(one.label.x-two.label.x)>=48).toBe(true);
  });
  it('omits the limit row when zero or unset and keeps priority zero',()=>{
    const base={id:'p',from:'a',to:'b'};
    const empty=pipeLabel(base,' 件');
    expect(pipeLabel({...base,limit:0},' 件')).toEqual(empty);
    expect(empty.full).not.toMatch(/上限|不限/);
    expect(empty.compactText).toBe('优先级 0');
    const capped=pipeLabel({...base,limit:1},' 件');
    expect(capped.compactText).toBe('优先级 0 · 上限 1 件');
    expect(capped.size.height-empty.size.height).toBe(17);
    expect(capped.compactSize.width).toBeGreaterThan(empty.compactSize.width);
  });
  it('keeps long names and filters in the tooltip while bounding the card',()=>{
    const filter='&iron_ingot | '.repeat(28)+'&gold';
    const detail=pipeLabel({id:'p',from:'a',to:'b',nickname:'冷却'.repeat(40),filter,priority:-1000,limit:2147483647},' mB');
    expect(detail.full).toContain(filter);
    expect(detail.condition).toContain('…');
    expect(detail.size.width).toBeLessThanOrEqual(260);
    expect(detail.limit).toBe('2147483647 mB');
  });
  it('reserves only visible rows on clear runs and a single row in a tight gap',()=>{
    const detail=pipeLabel({id:'p',from:'a',to:'b'},' 件');
    const plan=(y:number)=>planPipes([{id:'p',source:'a',target:'b',start:{x:0,y:0},end:{x:0,y},
      label:'管道',size:detail.size,compactSize:detail.compactSize}],
      [{left:-100,right:100,top:-60,bottom:0},{left:-100,right:100,top:y,bottom:y+60}]).get('p')!;
    expect(plan(160)).toMatchObject({compact:false,label:{x:0,y:80}});
    expect(plan(36)).toMatchObject({compact:true,label:{x:0,y:18}});
    expect(plan(58)).toMatchObject({compact:false,label:{x:0,y:29}});
  });
  it('detours around another container instead of routing through its centre', () => {
    const {points}=pipeRoute({x:0,y:20},{x:0,y:390},[{left:-70,right:70,top:80,bottom:200}]);
    expect(points.some(p=>Math.abs(p.x)>70)).toBe(true);
  });
});
