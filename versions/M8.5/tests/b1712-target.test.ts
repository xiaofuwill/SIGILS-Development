// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LOGISTICS_CAPABILITIES as caps } from '../apps/server/src/capabilities';
import { encodeFactory } from '../packages/factory-model/src/slotCodec';
import { useSigilsConnection } from '../apps/web/src/websocket/useSigilsConnection';
import type { Factory } from '../packages/factory-model/src/index';

type Sent = { type:string; reqId:string };
class Wire extends EventTarget {
  static OPEN = 1;
  static CLOSING = 2;
  static latest: Wire;
  sent: Sent[] = [];
  readyState = Wire.OPEN;
  constructor(readonly url:string) { super(); Wire.latest=this; }
  send(text:string) { if (text === "ping") return; this.sent.push(JSON.parse(text)); }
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
beforeEach(()=>{vi.useFakeTimers();vi.stubGlobal('WebSocket',Wire);});
afterEach(()=>{cleanup();vi.useRealTimers();vi.unstubAllGlobals();});
import { createElement } from 'react';
import { fireEvent, render } from '@testing-library/react';
import App from '../apps/web/src/App';
const tick=(ms:number)=>act(()=>{vi.advanceTimersByTime(ms);});
it('keeps the M8.4 connection panel usable with the phone keyboard',()=>{
  vi.stubGlobal('innerWidth',390);
  vi.stubGlobal('ResizeObserver',class {observe(){} unobserve(){} disconnect(){}});
  const ui=render(createElement(App));
  const submit=ui.getByRole('button',{name:'连接'}) as HTMLButtonElement;
  const field=ui.getByLabelText('会话码') as HTMLInputElement;
  expect(ui.getByLabelText('服务端地址').getAttribute('inputmode')).toBe('url');
  expect(field.getAttribute('autocapitalize')).toBe('characters');
  expect(submit.disabled).toBe(true);
  fireEvent.change(field,{target:{value:'test'}});
  expect(field.value).toBe('TEST');
  expect(submit.disabled).toBe(false);
  fireEvent.click(ui.getByText('隐藏面板'));
  expect(ui.queryByLabelText('会话码')).toBeNull();
  fireEvent.click(ui.getByText('显示面板'));
  expect((ui.getByLabelText('会话码') as HTMLInputElement).value).toBe('TEST');
});
function oldSession() {
  vi.stubGlobal('innerWidth',1440);vi.stubGlobal('ResizeObserver',class {observe(){} unobserve(){} disconnect(){}});
  const ui=render(createElement(App));
  const endpoint=ui.container.querySelector('.float-card input.filter-input') as HTMLInputElement;
  const session=ui.container.querySelector('#session-code') as HTMLInputElement;
  const change=(input:HTMLInputElement,value:string)=>fireEvent.change(input,{target:{value}});
  change(endpoint,'ws://one.invalid');change(session,'MOCK');fireEvent.click(ui.getByText('连接'));tick(0);
  const ws=Wire.latest;expect(ws.url).toBe('ws://one.invalid');
  act(()=>{ws.dispatchEvent(new Event('open'));});ws.ack(caps);
  const fake={...snapshot,factory:{...snapshot.factory,available:{mock_device:true}}};ws.ack(fake);
  expect(ui.getByText('在线 · 已连接')).toBeTruthy();
  ws.receive({type:'CcConnectionChanged',online:true});
  return {ui,endpoint,session,change,ws,fake};
}
it('keeps the joined target locked across a CC error and resync',()=>{
  const {ui,endpoint,session,change,ws,fake}=oldSession();
  expect(endpoint.disabled).toBe(true);expect(session.disabled).toBe(true);
  change(endpoint,'ws://two.invalid');change(session,'NEXT');
  expect((ui.getByText('连接') as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(ui.getAllByText('重新同步工厂')[0]!);expect(ws.last().type).toBe('FactoryGet');ws.ack(fake);
  expect(ui.getByText('在线 · 已连接')).toBeTruthy();expect(endpoint.value).toBe(ws.url);expect(session.value).toBe('MOCK');
  fireEvent.click(ui.getByText('添加'));expect(ws.last().type).toBe('PeriphAdd');expect(Wire.latest).toBe(ws);
  expect(ws.sent.filter(x=>x.type==='SessionJoin')).toHaveLength(1);
});
it('switches targets only after disconnect and a new join and snapshot',()=>{
  const {ui,endpoint,session,change,ws,fake}=oldSession();
  fireEvent.click(ui.getByText('断开连接'));
  expect(ws.readyState).toBe(3);expect(endpoint.disabled).toBe(false);expect(session.disabled).toBe(false);
  change(endpoint,'ws://two.invalid');change(session,'NEXT');
  fireEvent.click(ui.getByText('连接'));tick(0);const next=Wire.latest;
  expect(next).not.toBe(ws);expect(next.url).toBe('ws://two.invalid');
  act(()=>{next.dispatchEvent(new Event('open'));});expect(next.last()).toMatchObject({type:'SessionJoin',sessionId:'NEXT'});
  next.ack(caps);expect(next.last().type).toBe('FactoryGet');expect(ui.queryByText('在线 · 已连接')).toBeNull();
  next.ack(fake);expect(ui.getByText('在线 · 已连接')).toBeTruthy();
  fireEvent.click(ui.getByText('添加'));expect(next.last().type).toBe('PeriphAdd');
  expect(ws.sent.some(x=>x.type==='PeriphAdd')).toBe(false);
});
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
const rename=(nickname:string)=>({type:'GroupEdit',groupId:'g',edits:{nickname}});
it('does not accept an empty successful batch reply for a changed group name',()=>{
  const {result,ws,send}=start();const before=result.current.factory;
  send({type:'BatchRequest',requests:[rename('new')]});ws.ack({diff:[]});
  expect(result.current.factory).toBe(before);expect(result.current.lastResult?.ok).toBe(false);expect(result.current.stale).toBe(true);
});
it('checks final group nickname, supporting repeated writes and clear',()=>{
  const {result,ws,send}=start();
  send({type:'BatchRequest',requests:[rename('first'),rename('last')]});
  ws.ack({diff:[{groups:{g:{nickname:['last']}}}]});
  expect(result.current.factory?.groups.g?.nickname).toBe('last');expect(result.current.lastResult?.ok).toBe(true);
  send({type:'BatchRequest',requests:[rename('')]});ws.ack({diff:[{groups:{g:{nickname:['last','']}}}]});
  expect(result.current.lastResult?.ok).toBe(true);expect(result.current.stale).toBe(false);
});
