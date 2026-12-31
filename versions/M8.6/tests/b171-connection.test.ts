// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LOGISTICS_CAPABILITIES as caps } from '../apps/server/src/capabilities';
import { useSigilsConnection } from '../apps/web/src/websocket/useSigilsConnection';
import { reconnectBatch } from '../apps/web/src/pipeReconnect';
import { buildPipePasteBatch, copyPipeConfig } from '../apps/web/src/pipeClipboard';
import { encodeFactory } from '../packages/factory-model/src/slotCodec';
import type { Factory } from '../packages/factory-model/src/index';

type Sent = { type:string; reqId:string };
class Wire extends EventTarget {
  static OPEN = 1;
  static CLOSING = 2;
  static latest: Wire;
  sent: Sent[] = [];
  readyState = Wire.OPEN;
  constructor() { super(); Wire.latest=this; }
  send(text:string) { this.sent.push(JSON.parse(text)); }
  close(code=1000) {
    this.readyState=3;
    this.dispatchEvent(new CloseEvent('close',{code}));
  }
  receive(data:object) {
    act(()=>{this.dispatchEvent(new MessageEvent('message',{data:JSON.stringify({v:2,...data})}));});
  }
  last() {
    const q=this.sent.at(-1);
    if (!q) throw Error('no outbound request');
    return q;
  }
  ack(data:object={}, q=this.last()) {
    this.receive({type:'ConfirmationResponse',respondingTo:q.type,reqId:q.reqId,ok:true,...data});
  }
}
const factory:Factory={available:{},missing:{},machines:{a:{id:'a',groups:['g'],x:1,y:2},b:{id:'b',groups:['h'],x:3,y:4}},
  groups:{g:{id:'g',slots:[{periphId:'c',slot:1}]},h:{id:'h',slots:[{periphId:'d',slot:1}]}},
  pipes:{p:{id:'p',from:'g',to:'h'},q:{id:'q',from:'g',to:'h'},r:{id:'r',from:'g',to:'h',mode:'spread',filter:'iron',limit:5}}};
const snapshot={...caps,factory:encodeFactory(factory).factory};

it.each(['missing','settings','correct'])('改接回执校验 %s',kind=>{
  const {result,ws,send}=start();
  const ends={id:'r',from:'h',to:'g'};
  const next={...factory.pipes.r!,...ends};
  const original=result.current.factory;
  send(reconnectBatch(factory,ends));
  ws.ack({diff:kind==='missing'?[]:[{pipes:{r:[factory.pipes.r,0,0]}},
    {pipes:{r:[kind==='correct'?next:{...next,filter:''}]}}]});
  expect(result.current.stale).toBe(kind!=='correct');
  expect(result.current.lastResult?.ok).toBe(kind==='correct');
  if(kind==='correct')expect(result.current.factory?.pipes.r).toEqual(next);
  else expect(result.current.factory).toBe(original);
});
it.each([
  {type:'PipeEdit',pipeId:'r',edits:{nickname:'新名称'}},
  {type:'PipeEdit',pipeId:'r',edits:{limit:12}},
  {type:'PipeEdit',pipeId:'r',edits:{filter:''}},
  {type:'PipeDel',pipeId:'p'},
  {type:'PipeAdd',pipe:{id:'z',from:'g',to:'h'}},
  {type:'MachineMerge',sourceMachineId:'a',targetMachineId:'b'},
  {type:'MachineEdit',machineId:'a',edits:{x:203}},
])('空成功回执不能确认单笔写入 %o',request=>{
  const {result,ws,send}=start(),before=result.current.factory;
  const q=send(request);ws.ack({diff:[]});
  expect(result.current.requestResults[q.reqId]).toMatchObject({ok:false,aborted:true});
  expect(result.current.factory).toBe(before);expect(result.current.stale).toBe(true);
  expect(()=>send(request)).toThrow();send({type:'FactoryGet'});ws.ack(snapshot);
  expect(result.current.stale).toBe(false);
});
it('单笔保存逐字段核对，重复回执不回滚当前工厂',()=>{
  const {result,ws,send}=start();
  const q=send({type:'PipeEdit',pipeId:'r',edits:{nickname:'成品',limit:12}});
  ws.ack({diff:[{pipes:{r:{nickname:['成品'],limit:[5,12]}}}]});
  const saved=result.current.factory;
  expect(saved?.pipes.r).toMatchObject({nickname:'成品',limit:12});
  ws.ack({diff:[{pipes:{r:{limit:[12,5]}}}]},q);
  expect(result.current.factory).toBe(saved);
  send({type:'PipeEdit',pipeId:'r',edits:{nickname:'原料',limit:15}});
  ws.ack({diff:[{pipes:{r:{nickname:['成品','原料']}}}]});
  expect(result.current.stale).toBe(true);expect(result.current.factory).toBe(saved);
});
it('同步屏障期间忽略旧推送和旧库存，释放上一份普通快照',()=>{
  const {result,ws,send}=start(),read=vi.fn(),old=ws.last(),before=result.current.factory;
  expect(result.current.queryMonitor(['g'],false,read)).toBe(true);const monitor=ws.last();
  send({type:'FactoryGet'});
  ws.receive({type:'MonitorSample',reqId:monitor.reqId,ok:true});
  ws.receive({type:'CcUpdatedFactory',diff:[moved]});
  expect(read).not.toHaveBeenCalled();expect(result.current.factory).toBe(before);
  ws.ack(snapshot);expect(result.current.requestResults[old.reqId]?.snapshot).toBeUndefined();
  expect(result.current.lastResult?.snapshot?.machines.a).toBeDefined();
});
it('发送抛错后冻结，不重发，必须用新快照恢复',()=>{
  const {result,ws,send}=start();
  vi.spyOn(ws,'send').mockImplementationOnce(()=>{throw Error('closed');});
  act(()=>{expect(()=>result.current.sendRequest(layout)).toThrow('closed');});
  expect(result.current.stale).toBe(true);
  expect(()=>send(layout)).toThrow();send({type:'FactoryGet'});ws.ack(snapshot);
  expect(result.current.stale).toBe(false);expect(ws.sent.some(q=>q.type==='BatchRequest')).toBe(false);
});
it('保留草稿重连仅可重入原会话，握手和新快照前禁止写入',()=>{
  const {result,ws,send}=start();const original=result.current.factory;
  act(()=>{ws.close(4009);result.current.connect('WXYZ',true);vi.advanceTimersByTime(0);});
  expect(Wire.latest).toBe(ws);expect(result.current.sessionCode).toBe('ABCD');
  act(()=>{result.current.connect('ABCD',true);vi.advanceTimersByTime(0);});
  const next=Wire.latest;expect(next).not.toBe(ws);expect(result.current.factory).toBe(original);
  act(()=>{next.dispatchEvent(new Event('open'));});next.ack(caps);
  expect(()=>send(layout)).toThrow();expect(next.last().type).toBe('FactoryGet');
  next.ack(snapshot);expect(result.current.status).toBe('connected');
  expect(next.sent.map(x=>x.type)).toEqual(['SessionJoin','FactoryGet']);
});
const layout={type:'BatchRequest',requests:[
  {type:'MachineEdit',machineId:'a',edits:{x:11,y:12}},
  {type:'MachineEdit',machineId:'b',edits:{x:13}},
  {type:'MachineEdit',machineId:'a',edits:{y:22}},
]};
const moved={machines:{a:{x:[1,11],y:[2,22]},b:{x:[3,13]}}};
beforeEach(()=>{vi.useFakeTimers();vi.stubGlobal('WebSocket',Wire);});
afterEach(()=>{cleanup();vi.useRealTimers();vi.unstubAllGlobals();});
function start(join=true) {
  const {result}=renderHook(()=>useSigilsConnection());
  act(()=>{result.current.connect('ABCD');vi.advanceTimersByTime(0);});
  const ws=Wire.latest;
  act(()=>{ws.dispatchEvent(new Event('open'));});
  if (join) {
    ws.ack(caps);
    expect(ws.last().type).toBe('FactoryGet');
    ws.ack(snapshot);
    expect(result.current.status).toBe('connected');
  }
  const send=<T extends {type:string}>(request:T)=>{act(()=>{result.current.sendRequest(request);});return ws.last();};
  return {result,ws,send};
}
it('CC 换代撤销旧证明和在途读取，只接受新快照，绝不重放写入',()=>{
  const {result,ws,send}=start();
  const pending=send(layout);
  ws.receive({type:'CcConnectionChanged',online:false});
  expect(result.current.requestResults[pending.reqId]?.aborted).toBe(true);
  expect(result.current.stale).toBe(true);
  const old=send({type:'FactoryGet'});
  ws.receive({type:'CcConnectionChanged',online:true});
  ws.ack(snapshot,old);
  expect(result.current.stale).toBe(true);
  expect(()=>send(layout)).toThrow();
  send({type:'FactoryGet'});ws.ack(snapshot);
  expect(result.current.stale).toBe(false);
  expect(ws.sent.filter(q=>q.type==='BatchRequest')).toHaveLength(1);
  send(layout);ws.ack({diff:[moved]});
  expect(result.current.lastResult?.ok).toBe(true);
});
it.each([{error:'PeerNotConnected'},{error:'UnknownError',message:'M8.3 controller snapshot required before policy edits'}])('旧中继拒写 %o 后必须重取快照',failure=>{
  const {result,ws,send}=start();send(layout);ws.ack({ok:false,...failure});
  expect(result.current.stale).toBe(true);
  expect(()=>send(layout)).toThrow();
  send({type:'FactoryGet'});ws.ack(snapshot);
  expect(result.current.stale).toBe(false);
});
it('在线替换无离线事件也冻结；旧写入回执和推送不能改变当前工厂',()=>{
  const {result,ws,send}=start();
  const before=result.current.factory;
  const old=send(layout);
  ws.receive({type:'CcConnectionChanged',online:true});
  ws.ack({diff:[moved]},old);
  ws.receive({type:'CcUpdatedFactory',diff:[moved]});
  expect(result.current.factory).toBe(before);
  expect(result.current.stale).toBe(true);
  expect(()=>send(layout)).toThrow();
  send({type:'FactoryGet'});ws.ack(snapshot);
  expect(result.current.stale).toBe(false);
  expect(ws.sent.filter(q=>q.type==='BatchRequest')).toHaveLength(1);
});
it('加入超时后迟到确认和手动同步不能绕过重新加入',()=>{
  const {result,ws,send}=start(false);
  act(()=>vi.advanceTimersByTime(15001));
  ws.ack(caps);
  expect(()=>send({type:'FactoryGet'})).toThrow(/加入/);
  expect(result.current.status).not.toBe('connected');
  expect(()=>send(layout)).toThrow();
  act(()=>vi.advanceTimersByTime(3000));
  const next=Wire.latest;
  expect(next).not.toBe(ws);
  act(()=>{next.dispatchEvent(new Event('open'));});
  next.ack(caps);next.ack(snapshot);
  expect(result.current.status).toBe('connected');
});
it('合并同一机器的末次各轴坐标，允许一条增量覆盖多项',()=>{
  const {result,ws,send}=start();send(layout);ws.ack({diff:[moved]});
  expect(result.current.lastResult?.ok).toBe(true);
  expect(result.current.factory?.machines.a).toMatchObject({x:11,y:22});
});
it.each([{machines:{a:moved.machines.a}},{machines:{...moved.machines,a:{x:[1,11],y:[2,12]}}}])('布局缺项或停在中间态时不发布部分工厂 %o',delta=>{
  const {result,ws,send}=start();const before=result.current.factory;
  send(layout);ws.ack({diff:[delta]});
  expect(result.current.lastResult?.ok).toBe(false);
  expect(result.current.factory).toBe(before);
  expect(result.current.stale).toBe(true);
  send({type:'FactoryGet'});ws.ack(snapshot);
  expect(result.current.stale).toBe(false);
});
it('明确业务失败不冻结；超时后迟到的完整成功不解冻',()=>{
  const {result,ws,send}=start();send(layout);ws.ack({ok:false,error:'UnknownError',message:'invalid position'});
  expect(result.current.stale).toBe(false);
  send(layout);act(()=>vi.advanceTimersByTime(15001));ws.ack({diff:[moved]});
  expect(result.current.stale).toBe(true);
  expect(result.current.lastResult?.timedOut).toBe(true);
  expect(result.current.factory?.machines.a?.x).toBe(1);
});
it('同管多次编辑逐字段取末值，清空字段可回落到缺省值',()=>{
  const {result,ws,send}=start();
  send({type:'BatchRequest',requests:[
    {type:'PipeEdit',pipeId:'r',edits:{limit:20,mode:'natural',filter:''}},
    {type:'PipeEdit',pipeId:'r',edits:{limit:0}},
  ]});
  ws.ack({diff:[{pipes:{r:{mode:['spread',0,0],filter:['iron',0,0],limit:[5,0,0]}}}]});
  expect(result.current.lastResult?.ok).toBe(true);
  expect(result.current.factory?.pipes.r).toEqual({id:'r',from:'g',to:'h'});
});
it.each([false,true])('普通批贴需要每条管道的明确配置终态（完整=%s）',complete=>{
  const {result,ws,send}=start();const before=result.current.factory;
  send(buildPipePasteBatch(factory,['p','q'],copyPipeConfig(factory,'r')));
  const p={filter:['iron'],limit:[5],mode:['spread']};
  ws.ack({diff:[{pipes:{p,q:complete?p:{filter:['iron'],mode:['spread']}}}]});
  expect(result.current.lastResult?.ok).toBe(complete);
  expect(result.current.stale).toBe(!complete);
  if(!complete) expect(result.current.factory).toBe(before);
});
