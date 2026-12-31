import {describe,expect,it} from 'vitest';
import type {Node,Edge} from 'reactflow';
import {machineScene,machineLanding} from './alignment';
import {snapWire,type WireDrag} from './wireSnap';
import {edgeDelta} from './edgePan';
import {planWires,wireDefaults} from './wirePlan';
import {segments} from './pipeRoute';

const machine=(id:string,x:number,y:number,width=200,height=120):Node=>({id,type:'machine',position:{x,y},style:{width,height},data:{}});
const group=(id:string,parentId:string,x:number):Node=>({id,parentId,type:'group',position:{x,y:55},style:{width:60,height:50},data:{}});
const edge:Edge={id:'pipe',source:'out',target:'in'};
const scene=machineScene([machine('m',0,0),machine('n',300,300),group('out','m',33),group('in','n',28)],[edge],['m'])!;

describe('M8.5 机器对齐与等距辅助',()=>{
  it('优先对齐已连接端口，考虑容器偏移与缩放',()=>{
    const snap=machineLanding(scene,{x:302,y:9},.75);
    expect(snap.box.x).toBe(295);expect(snap.guides[0]?.kind).toBe('port');
    expect(snap.box.x+33+30).toBe(300+28+30);
    expect(machineLanding(scene,{x:302,y:9},2).box.x).toBe(300);
  });
  it('左右边缘和中心线可在不同尺寸的机器间对齐',()=>{
    const s=machineScene([machine('m',0,0,160,100),machine('n',310,330,200,140)],[],['m'])!;
    expect(machineLanding(s,{x:314,y:10},1).box.x).toBe(310);
    expect(machineLanding(s,{x:327,y:5},1).box.x).toBe(330);
    expect(machineLanding(s,{x:352,y:8},1).box.x).toBe(350);
    expect(machineLanding(s,{x:0,y:353},1).box.y).toBe(350);
  });
  it('自动补齐行内和列末等距间隔',()=>{
    const s=machineScene([machine('m',0,0),machine('n',0,300),machine('o',540,300)],[],['m'])!;
    const a=machineLanding(s,{x:266,y:306},1);
    expect(a.box).toMatchObject({x:270,y:300});expect(a.guides.filter(g=>g.kind==='gap').map(g=>g.distance)).toEqual([70,70]);
    const col=machineScene([machine('m',0,0),machine('n',300,0),machine('o',300,169)],[],['m'])!;
    expect(machineLanding(col,{x:302,y:343},1).box).toMatchObject({x:300,y:338});
  });
  it('多选共用包围盒，Alt 保留原始落点，不改节点',()=>{
    const s=machineScene([machine('m',0,0),machine('n',230,12),machine('o',300,500)],[],['m','n'])!;
    const result=machineLanding(s,{x:302.5,y:41.5},1,true);
    expect(result.original).toEqual({x:0,y:0,width:430,height:132});
    expect(result.guides).toHaveLength(0);expect(result.box).toMatchObject({x:302.5,y:41.5});
  });
  it('吸附不会把本来分开的两个机器推到一起',()=>{
    const s=machineScene([machine('m',0,0),machine('n',216,0)],[],['m'])!;
    expect(machineLanding(s,{x:15,y:0},1).box.x).toBeLessThanOrEqual(16);
  });
});

describe('M8.5 管道编辑辅助',()=>{
  const drag:WireDrag={segment:true,index:0,entry:16,gap:14,points:[{x:0,y:0},{x:0,y:240}],neighbors:[{a:{x:90,y:30},b:{x:90,y:220}}]};
  it.each([12,14,16])('平行管道使用当前 %i 单位间距',gap=>{
    const result=snapWire({...drag,gap},{x:90-gap+3,y:125},1,false);
    expect(result.points[2]!.x).toBe(90-gap);expect(result.guides[0]?.kind).toBe('lane');
    expect(result.points[0]).toEqual(drag.points[0]);expect(result.points.at(-1)).toEqual(drag.points[1]);
  });
  it('近直线消除折弯，Alt 拖动保留微调',()=>{
    const points=snapWire(drag,{x:46,y:114},1,false).points;
    const d={...drag,points,index:2};
    expect(snapWire(d,{x:3,y:112},1,false).points).toEqual(drag.points);
    expect(snapWire(d,{x:3,y:112},1,true).points[2]!.x).toBe(3);
  });
  it('拐点同时显示水平和垂直参考且保持正交',()=>{
    const d={...drag,index:1,segment:false,points:[{x:0,y:0},{x:0,y:130},{x:0,y:240}],neighbors:[...drag.neighbors,{a:{x:12,y:78},b:{x:110,y:78}}]};
    const result=snapWire(d,{x:77,y:91},1,false);
    expect(result.guides).toHaveLength(2);
    expect(segments(result.points).every(({a,b})=>a.x===b.x||a.y===b.y)).toBe(true);
  });
  it('平移只在画布内的边缘启动并逐渐加速',()=>{
    expect(edgeDelta({x:200,y:150},400,300)).toEqual({x:0,y:0});
    expect(edgeDelta({x:8,y:290},400,300).x).toBeGreaterThan(edgeDelta({x:24,y:290},400,300).x);
    expect(edgeDelta({x:8,y:290},400,300).y).toBeLessThan(0);
    expect(edgeDelta({x:401,y:100},400,300).x).toBe(0);
  });
  it('交叉点让出标签空间，同排标签对齐',()=>{
    const request=(id:string,x:number,y:number)=>({id,source:id+'s',target:id+'t',label:id,start:{x,y:0},end:{x,y},size:{width:80,height:22},compactSize:{width:44,height:18}});
    const first=request('a',0,300),second=request('b',200,326);
    const aligned=planWires([first,second],[],wireDefaults,new Map());
    expect(aligned.get('a')!.label.y).toBe(aligned.get('b')!.label.y);
    const cross={...request('x',130,230),start:{x:-130,y:70}};
    const plan=planWires([first,cross],[],wireDefaults,new Map());
    for(const line of plan.values()){
      expect(line.badgeOnly).toBeFalsy();expect(Math.abs(line.label.y-150)>18||Math.abs(line.label.x)>45).toBe(true);
    }
  });
});
