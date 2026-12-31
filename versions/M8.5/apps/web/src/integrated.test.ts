import {describe,expect,it} from 'vitest';
import type {Edge,Node} from 'reactflow';
import {defaults,isProblem,readDisplay,traceLinks,zoomTier} from './CanvasDisplay';
import {example,sample} from './simulation';
import {parseMonitor} from './monitor';
import {factoryToFlow} from './factoryToFlow';
import {COMPACT_GROUP_WIDTH} from './distributionCanvas';
import {encodeFactory,decodeFactory} from '../../../packages/factory-model/src/slotCodec';

describe('M8.5 画布',()=>{
  it('只接受已知布尔显示偏好，损坏时恢复默认',()=>{
    expect(readDisplay('{')).toEqual(defaults);
    expect(readDisplay('{"ids":false,"labels":0,"extra":true}')).toEqual({...defaults,ids:false});
  });
  it('旧的显示设置默认启用像素字体，可单独关闭并保留其他选择',()=>{
    const existing=readDisplay('{"animation":false}');
    expect(existing.pixel).toBe(true);
    expect(readDisplay(JSON.stringify({...existing,pixel:false}))).toEqual({...defaults,animation:false,pixel:false});
  });
  it('缩放边界包含当前层级',()=>{
    expect([1,.999,.7,.6,.4,.399,.2,.199,.1,.099].map(zoomTier)).toEqual(['full','compact','compact','compact','compact','summary','summary','blocks','blocks','map']);
  });
  it('同时跟踪入线和出线，止于相邻机器',()=>{
    const nodes=['A','B','C','D'].flatMap(id=>[{id},{id:id+'1',parentId:id}]) as Node[];
    const edges=['AB','BC','CD'].map(id=>({id,source:id[0]+'1',target:id[1]+'1'})) as Edge[];
    const result=traceLinks(nodes,edges,'B');
    expect([...result.lines]).toEqual(['AB','BC']);
    expect([...result.nodes]).toEqual(['A','A1','B','B1','C','C1']);
    expect([...traceLinks(nodes,edges,'BC').nodes]).toEqual(['B','B1','C','C1']);
  });
  it('V2 样例可往返，异常与正常等待分开，设备回执可校验',()=>{
    const f=example();expect(decodeFactory(encodeFactory(f))).toEqual(f);
    const focus={devicePipeId:'b',deviceOffset:0};
    const data=sample(f,{type:'MonitorGet',...focus},false);
    const view=parseMonitor(data,Object.keys(f.groups),f,focus);
    expect(view.devices?.rejected).toBe(1);
    expect(view.distributions.feed?.available).toBe(1);
    expect(Object.keys(view.pipes).filter(id=>isProblem(view.pipes[id]))).toEqual(['b','d']);
    expect(view.groups['进水罐']?.capacity).toBe(8000);
    expect(isProblem(undefined,true)).toBe(true);
  });
  it('单行标签只为分配组成员预留独立的组按钮位置',()=>{
    const f=example();
    const compact=()=>new Map(factoryToFlow(f).edges.map(e=>[e.id,e.data!.compactSize]));
    const grouped=compact();
    f.distributions={};
    const plain=compact();
    for(const id of ['a','b']){
      const base=plain.get(id)!;
      expect(grouped.get(id)).toEqual({...base,width:base.width+COMPACT_GROUP_WIDTH});
    }
    expect(grouped.get('c')).toEqual(plain.get('c'));
  });
  it('暂停分配组后模拟成员不再报运输中',()=>{
    const f=example();f.distributions!.feed!.enabled=false;
    const data=sample(f,{type:'MonitorGet'},false);
    expect(data.pipes.a?.state).toBe('idle');expect(data.distributions.feed?.state).toBe('paused');
  });
});
