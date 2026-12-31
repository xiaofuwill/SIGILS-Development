// @vitest-environment jsdom
import * as React from 'react';
import { act, cleanup, fireEvent, render, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Factory } from '../../../packages/factory-model/src/index';
import type { MonitorSample, TransportSafety } from '../../../packages/protocol/src/index';
import { parseMonitor, useMonitor } from './monitor';
import { SafetyCenter } from './SafetyCenter';

const factory: Factory = {groups:{},pipes:{},available:{},missing:{},machines:{}};
const legacy: MonitorSample = {type:'MonitorSample',ok:true,reqId:'test'};
const safety: TransportSafety = {state:'running',count:0,inflight:0};
const sample: MonitorSample = {...legacy,safety};
const read = (value:unknown) => parseMonitor({...legacy,safety:value},[],factory).safety;
beforeEach(() => vi.stubGlobal('React',React));
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it('accepts bounded physical IDs even when the pipe graph is empty and normalizes Lua empty tables', () => {
  const devices=Array.from({length:12},(_,i)=>'chest_'+i);
  const row={...safety,count:20,devices,reason:'list failed'};
  expect(read(row)).toEqual(row);
  expect(read({...safety,devices:{}})).toEqual({...safety,devices:[]});
  expect(parseMonitor({...legacy},[],factory).safety).toBeUndefined();
  expect(parseMonitor({...sample,ok:false},[],factory).safety).toBeUndefined();
  expect(parseMonitor({...sample,type:'Other'},[],factory).safety).toBeUndefined();
});

it('does not present malformed data as running or discard independent inventory data', () => {
  for(const value of [null,[],{},1,'running',{state:'running'},
    ...[{state:'normal'},{state:'toString'},{count:-1},{count:Infinity},{count:NaN},{count:1.5},
      {inflight:Number.MAX_SAFE_INTEGER+1},{inflight:-1},{inflight:'0'},{reason:1},{reason:' '.repeat(3)},
      {reason:'x'.repeat(513)},{devices:null},{devices:{one:'x'}},{devices:['a','a']},{devices:['']},
      {devices:[1]},{devices:['a\nb']},{devices:Array.from({length:13},(_,i)=>String(i))}].map(p=>({...safety,...p}))]) {
    expect(read(value)).toBeUndefined();
  }
  const stock={state:'ok',items:[],other:0};
  const view=parseMonitor({...legacy,safety:false,groups:{g:stock}},['g'],{...factory,groups:{g:{id:'g',slots:[]}}});
  expect(view.groups.g).toEqual(stock);
});

it('uses the existing poll and clears safety on omission, invalid data, expiry or a stale connection', () => {
  vi.useFakeTimers();
  const replies:Array<(value:Record<string,unknown>)=>void>=[];
  const queryMonitor=vi.fn((_ids:string[],_manual:boolean,receive:typeof replies[number])=>{replies.push(receive);return true;});
  const hook=renderHook(({stale})=>useMonitor({queryMonitor,status:'connected',sessionCode:'TEST',stale},[],factory),
    {initialProps:{stale:false}});
  for(const value of [safety,undefined,safety,null,safety]){
    act(()=>vi.advanceTimersByTime(1100));
    expect(replies).toHaveLength(1);
    act(()=>replies.shift()!(value===undefined?{...legacy}:{...legacy,safety:value}));
    expect(hook.result.current.safety).toEqual(value??undefined);
  }
  act(()=>vi.advanceTimersByTime(4500));
  expect(hook.result.current.safety).toBeUndefined();
  act(()=>replies.shift()!({...sample}));
  expect(hook.result.current.safety).toEqual(safety);
  hook.rerender({stale:true});
  expect(hook.result.current.safety).toBeUndefined();
});

it('reports automatic retries only for controllers that support them', () => {
  const view=render(<SafetyCenter safety={{...safety,state:'audit',reason:'recovering',count:5}}/>);
  for(const reason of ['recovering','busy','unavailable','unstable','reconfigured']) {
    view.rerender(<SafetyCenter safety={{...safety,state:'audit',reason,count:5}}/>);
    expect(view.container.querySelector('summary')!.textContent).toContain('自动恢复中');
    expect(view.getByText(/无需按键/)).toBeTruthy();
    expect(view.getByText('检查设备 5 · 在途 0')).toBeTruthy();
    expect(view.container.textContent).not.toMatch(/按 C|R 暂停|人工核账/);
  }
  view.rerender(<SafetyCenter safety={{...safety,state:'audit',reason:'unclean'}}/>);
  expect(view.queryByText(/无需按键/)).toBeNull();
  expect(view.getByText(/未报告自动恢复/)).toBeTruthy();
  view.rerender(<SafetyCenter safety={{...safety,state:'audit',reason:'unknown'}}/>);
  expect(view.getByText(/不会重发/)).toBeTruthy();
  expect(view.queryByText(/无需按键/)).toBeNull();
  view.rerender(<SafetyCenter safety={safety}/>);
  expect(view.queryByText(/不会重发/)).toBeNull();
});

it('shows all guard states without remote controls', () => {
  const view=render(<SafetyCenter safety={undefined}/>);
  const summary=view.container.querySelector('summary')!;
  expect(summary.textContent).toContain('状态未知');
  fireEvent.click(summary);
  expect(view.container.querySelector('details')!.open).toBe(true);
  for(const [state,label] of [['running','运行中'],['halt','已停运'],['audit','全局待核账'],['blocked','启动受阻'],['review','复核中']] as const){
    view.rerender(<SafetyCenter safety={{...safety,state}}/>);
    expect(summary.textContent).toContain(label);
  }
  view.rerender(<SafetyCenter safety={{...safety,count:15,inflight:2,reason:'<b>unknown</b>',devices:['gone']}}/>);
  expect(summary.textContent).toContain('局部隔离');
  expect(view.getByText('隔离设备 15 · 在途 2')).toBeTruthy();
  expect(view.getByText('gone')).toBeTruthy();
  expect(view.getByText('<b>unknown</b>')).toBeTruthy();
  expect(view.queryByText(/人工核账须在 CC 本地执行/)).toBeNull();
  expect(view.getByText(/等待在途操作结算/)).toBeTruthy();
  expect(view.container.querySelector('button,a,input,form,b')).toBeNull();
  view.rerender(<SafetyCenter safety={undefined}/>);
  expect(view.queryByText('gone')).toBeNull();
  expect(view.container.querySelector('details')!.open).toBe(true);
});
