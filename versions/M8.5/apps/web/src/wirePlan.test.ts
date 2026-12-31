import {describe,it,expect} from 'vitest';
import {drawLine,insertPoint,moveCorner,moveSegment,reconnect,removeCorner,type SavedLine} from './wireGeometry';
import {readLines,readOptions} from './Wiring';
import {planWires,wireDefaults,detour} from './wirePlan';
import {crosses,pipeObstacles,segments,type PipeRequest} from './pipeRoute';
import {dragRoutes} from './dragRoutes';
import {traceChain} from './CanvasDisplay';

const start={x:0,y:0},end={x:0,y:300};
const request=(id:string,x=0,target='b'):PipeRequest=>({id,source:'a',target,start,end:{x,y:300},label:id,size:{width:118,height:28},compactSize:{width:68,height:22}});
const orthogonal=(points:typeof start[])=>segments(points).every(({a,b})=>a.x===b.x||a.y===b.y);
const saved:SavedLine={source:'a',target:'b',points:[start,{x:0,y:20},{x:112,y:20},{x:112,y:270},{x:0,y:270},end],locked:true};

describe('outlet at the machine frame',()=>{
  const boxes=(bottom=19)=>pipeObstacles([
    {id:'parent',type:'machine',position:{x:-120,y:-154},style:{width:240,height:154+bottom},data:{}},
    {id:'a',type:'group',parentId:'parent',position:{x:16,y:68},width:208,height:81,data:{}},
  ]);
  const back={...request('1',450),end:{x:450,y:-120}};
  it('clears the frame for returns, parallel outlets and a shared trunk',()=>{
    const across={...request('2',-380,'other'),end:{x:-380,y:0}};
    for(const rows of [[back],[back,{...back,id:'2'}],[back,across,request('3',380,'next')]]){
      for(const avoid of [true,false]){
        const paths=planWires(rows,boxes(64),{...wireDefaults,avoid},new Map());
        for(const r of rows){
          const path=paths.get(r.id)!;
          expect(path.points[0]).toEqual(start);expect(path.points.at(-1)).toEqual(r.end);
          expect(path.points[1]!.x).toBe(start.x);expect(path.points[1]!.y).toBeGreaterThanOrEqual(80);
          expect(orthogonal(path.points)).toBe(true);expect(path.obstructed).toBe(false);
          for(const t of path.trunks)expect(t.dot.y).toBeGreaterThanOrEqual(80);
        }
      }
    }
  });
  it('rechecks the parent height even when the port itself has not moved',()=>{
    const old=planWires([back],boxes(),wireDefaults,new Map());
    const next=planWires([back],boxes(92),wireDefaults,new Map(),old);
    expect(next.get('1')!.points[1]!.y).toBeGreaterThanOrEqual(108);
    expect(next.get('1')!.points).not.toEqual(old.get('1')!.points);
  });
  it('keeps a straight drop and avoids a sibling stacked directly underneath',()=>{
    expect(planWires([request('1')],boxes(),wireDefaults,new Map()).get('1')!.points).toEqual([start,end]);
    const lower={left:-104,right:104,top:39,bottom:118};
    const line=planWires([back],[...boxes(142),lower],wireDefaults,new Map()).get('1')!;
    expect(line.points[1]!.y).toBeLessThan(lower.top);
    expect(segments(line.points).some(s=>crosses(s.a,s.b,lower))).toBe(false);
  });
  it('leaves a clear vertical connection straight when the two frame margins overlap',()=>{
    const next={left:-120,right:120,top:42,bottom:80,header:true};
    const row={...request('1'),end:{x:0,y:105}};
    expect(planWires([row],[...boxes(),next],wireDefaults,new Map()).get('1')!.points).toEqual([start,row.end]);
  });
  it('adjusts the displayed first elbow without replacing locked control points, also during drag',()=>{
    const r=request('1'),lines=new Map([['1',saved]]);
    const fixed=planWires([r],boxes(),wireDefaults,lines);
    const drag=dragRoutes([r],new Map(),boxes(),lines,id=>id==='a'?start:end);
    for(const map of [fixed,drag])expect(map.get('1')!.points).toEqual([start,{x:0,y:35},{x:112,y:35},...saved.points.slice(3)]);
    expect(saved.points[1]!.y).toBe(20);expect(saved.locked).toBe(true);
  });
});

describe('local routing',()=>{
  it('brings side, return, parallel and bundled inputs down from above the machine title',()=>{
    const title={left:-120,right:120,top:230,bottom:268,header:true};
    const incoming=(id:string,x:number,y:number)=>({...request(id),source:'src'+x,start:{x,y}});
    const one=incoming('1',410,195),two=incoming('2',410,40),back=incoming('3',-330,460);
    for(const rows of [[one],[back],[one,two],[one,two,back],[one,{...one,id:'4'}]]){
      const paths=planWires(rows,[title],wireDefaults,new Map());
      for(const p of paths.values()){
        expect(p.points.at(-1)).toEqual(end);
        expect(p.points.at(-2)!.x).toBe(end.x);
        expect(p.points.at(-2)!.y).toBeLessThanOrEqual(title.top-16);
        expect(orthogonal(p.points)).toBe(true);
      }
    }
  });
  it('staggers the last turns of two sources feeding the same side of a warehouse',()=>{
    const title={left:-120,right:120,top:230,bottom:268,header:true};
    const rows=[{...request('lo'),source:'lower',start:{x:410,y:196}},{...request('hi'),source:'higher',start:{x:410,y:-90}}];
    const paths=planWires(rows,[title],wireDefaults,new Map());
    const turn=(id:string)=>paths.get(id)!.points.at(-2)!.y;
    expect(turn('hi')).toBeLessThanOrEqual(turn('lo')-wireDefaults.gap);
  });
  it('lifts a saved last turn out of the title gap without changing the stored path',()=>{
    const title={left:-120,right:120,top:230,bottom:268,header:true};
    const line=planWires([request('1')],[title],wireDefaults,new Map([['1',saved]])).get('1')!;
    expect(line.points.at(-2)).toEqual({x:0,y:214});expect(saved.points.at(-2)!.y).toBe(270);
    expect(line.points.slice(0,3)).toEqual(saved.points.slice(0,3));
  });
  it('splits a fan from a common shelf and never changes the real endpoints',()=>{
    const rows=[request('left',-290,'L'),request('mid'),request('right',290,'R')];
    const routes=planWires(rows,[],wireDefaults,new Map());
    const trunks=[...routes.values()].flatMap(r=>r.trunks);
    expect(trunks).toHaveLength(1);expect(trunks[0]!.ids).toHaveLength(3);
    for(const r of rows){const p=routes.get(r.id)!.points;expect(p[0]).toEqual(start);expect(p.at(-1)).toEqual(r.end);expect(orthogonal(p)).toBe(true);}
    expect(routes.get('left')!.points[1]).toEqual(trunks[0]!.dot);
  });
  it('crosses busy horizontal lanes without forcing a vertical dogleg',()=>{
    const rows=[request('straight')];
    const lines=new Map<string,SavedLine>();
    for(const y of [40,100,160,215]){
      const r={...request('fixed'+y),source:'s'+y,target:'t'+y,start:{x:-100,y:y-20},end:{x:100,y:y+20}};
      rows.push(r);lines.set(r.id,{source:r.source,target:r.target,points:[r.start,{x:-100,y},{x:100,y},r.end],locked:true});
    }
    const plan=planWires(rows,[],wireDefaults,lines);
    expect(plan.get('straight')!.points).toEqual([start,end]);
    for(const [id,line] of lines)expect(plan.get(id)!.points).toEqual(line.points);
  });
  it('uses a single horizontal span between two trunks even across a short drop',()=>{
    const middle={...request('main',400),end:{x:400,y:148}};
    const incoming=(id:string,x:number)=>({...middle,id,source:id,start:{x,y:0}});
    const rows=[middle,request('left',-260,'l'),request('right',180,'r'),incoming('other',630),incoming('extra',820)];
    const route=planWires(rows,[],wireDefaults,new Map()).get('main')!;
    expect(route.points).toHaveLength(4);
    expect(route.points[1]!.y).toBe(route.points[2]!.y);
    expect(route.points[0]).toEqual(start);expect(route.points.at(-1)).toEqual(middle.end);
  });
  it('uses an open row beside an obstacle instead of stepping between two rows',()=>{
    const box={left:90,right:150,top:35,bottom:220};
    const rows=[request('main',320),request('l',-300,'l'),request('r',-600,'r')];
    const line=planWires(rows,[box],wireDefaults,new Map()).get('main')!;
    expect(line.points).toHaveLength(4);expect(line.points[1]!.y).toBeGreaterThan(box.bottom);
    expect(line.obstructed).toBe(false);
  });
  it.each([2,4])('keeps one straight lane for %i aligned parallel pipes',count=>{
    const rows=Array.from({length:count},(_,i)=>request(String(i)));
    const routes=planWires(rows,[],wireDefaults,new Map(),undefined,'*');
    const lines=[...routes.values()];
    expect(lines.filter(p=>p.points.length===2)).toHaveLength(1);
    expect(new Set(lines.map(p=>p.path)).size).toBe(count);
    expect(lines.every(p=>orthogonal(p.points))).toBe(true);
  });
  it('fans out parallel pipes on demand and docks their labels on opposite sides',()=>{
    const rows=['1','2','3','4'].map(id=>request(id));
    const p=planWires(rows,[],wireDefaults,new Map());
    expect([...p.values()].filter(r=>r.bundled)).toHaveLength(3);
    const open=planWires(rows,[],wireDefaults,new Map(),p,'*');
    expect(new Set([...open.values()].map(r=>r.path)).size).toBe(4);
    const two=planWires(rows.slice(0,2),[],wireDefaults,new Map());
    expect(two.get('1')!.label.x).toBeLessThan(-20);expect(two.get('2')!.label.x).toBeGreaterThan(20);
  });
  it('keeps two names readable on a shared trunk without covering its axis',()=>{
    const a=request('a'),b={...request('b'),source:'second'};
    const fixed={source:a.source,target:a.target,points:[start,end],locked:true};
    const paths=planWires([a,b],[],wireDefaults,new Map([['a',fixed],['b',{...fixed,source:b.source}]]));
    for(const p of paths.values()){
      expect(p.leaderPoint?.x).toBe(0);
      expect(Math.abs(p.label.x)).toBeGreaterThan(34);expect(p.badgeOnly).toBe(false);
    }
    expect(paths.get('a')!.label).not.toEqual(paths.get('b')!.label);
  });
  it('reserves manual paths first and skips a stale endpoint record',()=>{
    const lines=new Map([['1',saved]]);
    expect(planWires([request('1')],[],wireDefaults,lines).get('1')!.points).toEqual(saved.points);
    expect(planWires([request('1',0,'other')],[],wireDefaults,lines).get('1')!.points).toEqual([start,end]);
  });
  it('preserves unrelated clear paths as new pipes are inserted',()=>{
    const r=request('z',110),p=planWires([r],[],wireDefaults,new Map());
    const next=planWires([request('a',220,'c'),r],[],wireDefaults,new Map(),p);
    expect(next.get('z')!.points).toEqual(p.get('z')!.points);
  });
  it('finds a clear multi-turn path between staggered obstacles',()=>{
    const boxes=[{left:-220,right:50,top:70,bottom:108},{left:-50,right:220,top:185,bottom:230}];
    const pts=detour(start,end,boxes,14,[])!;expect(orthogonal(pts)).toBe(true);
    expect(segments(pts).some(s=>boxes.some(b=>crosses(s.a,s.b,b)))).toBe(false);
  });
  it('adds a bridge only to a true crossing, not a junction',()=>{
    const p=[start,{x:230,y:0}],vertical=[{a:{x:90,y:-40},b:{x:90,y:60}}];
    expect(drawLine(p,vertical,false).path).toContain('Q90,-11');
    expect(drawLine(p,[{a:{x:90,y:0},b:vertical[0]!.b}],false).path).not.toContain('Q');
    expect(drawLine(p,[],true).arrows).toHaveLength(1);
  });
  it('keeps port centres fixed when editing straight and bent lines',()=>{
    const pts=moveSegment([start,end],0,{x:30,y:80});
    for(const p of [pts,moveCorner(pts,1,{x:-12,y:14}),moveCorner(pts,2,{x:48,y:56}),moveSegment(pts,1,{x:0,y:34})]){
      expect(orthogonal(p)).toBe(true);expect(p[0]).toEqual(start);expect(p.at(-1)).toEqual(end);
    }
    const inserted=insertPoint([start,end],{x:4,y:130});expect(inserted[1]).toEqual({x:0,y:130});
    expect(orthogonal(moveCorner(inserted,1,{x:30,y:110}))).toBe(true);
    expect(removeCorner(inserted,1)).toEqual([start,end]);
    expect(orthogonal(reconnect(pts,{x:40,y:0},end))).toBe(true);
  });
  it('drops corrupt storage and isolates invalid preferences',()=>{
    expect(readLines('not json').size).toBe(0);
    const lines=readLines(JSON.stringify([['valid',saved],['diagonal',{...saved,points:[start,{x:9,y:9}]}]]));
    expect([...lines.keys()]).toEqual(['valid']);
    expect(readOptions('{"gap":-1,"view":"故障","rounded":false}')).toEqual({...wireDefaults,rounded:false});
  });
  it('traces through both ports of a machine without looping or including side branches',()=>{
    const nodes=['a','b','c','d','e'].map(id=>({id,position:start,data:{}}));
    const edges=['ab','bc','cb','cd','ae'].map(id=>({id,source:id[0]!,target:id[1]!}));
    expect([...traceChain(nodes,edges,'b','下游').lines].sort()).toEqual(['bc','cb','cd']);
    expect([...traceChain(nodes,edges,'b','上游').lines].sort()).toEqual(['ab','bc','cb']);
  });
});
