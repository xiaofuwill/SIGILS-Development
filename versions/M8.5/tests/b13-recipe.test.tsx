// @vitest-environment jsdom
import * as React from 'react';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {cleanup, fireEvent, render, renderHook, act} from '@testing-library/react';
import {EMPTY_FACTORY, recipeGroupError, type Factory, type Pipe} from '../packages/factory-model/src';
import {decodeFactory, encodeFactory} from '../packages/factory-model/src/slotCodec';
import {compactRequest} from '../packages/protocol/src/compact';
import {validDevicePage} from '../packages/protocol/src';
import {pipeDraft, transportEdits} from '../apps/web/src/pipeSettings';
import {buildPipePasteBatch, copyPipeConfig, pastePipeDraft} from '../apps/web/src/pipeClipboard.js';
import {PipeModeFields, RecipeStatus} from '../apps/web/src/PipeModeFields';
import {DeviceMonitor} from '../apps/web/src/DeviceMonitor';
import {parseMonitor, useMonitor} from '../apps/web/src/monitor';
import {applyDiffs} from '../apps/web/src/websocket/useSigilsConnection';
import {FakeCc} from './support/fake-cc';

const pipe={id:'p',from:'a',to:'b',mode:'container',perContainerLimit:4,limit:3,
  recipeId:'alloy_1-A',recipeRatio:3,stockItem:'minecraft:iron_ingot'} satisfies Pipe;
const other:Pipe={...pipe,id:'q',recipeRatio:1,stockItem:'mod:copper',enabled:false,rotate:true,skipOffline:false};
const ids=['source',...Array.from({length:16},(_,i)=>'chest_'+i)];
const factory:Factory={...EMPTY_FACTORY,distributions:{},machines:{m:{id:'m',groups:['a','b']}},groups:{
  a:{id:'a',slots:[{periphId:'source',slot:1},{periphId:'source',slot:2}]},
  b:{id:'b',slots:ids.slice(1).map(periphId=>({periphId,slot:1}))},
},pipes:{p:pipe,q:other,r:{id:'r',from:'a',to:'b'}}};
const add=(data:object)=>compactRequest({type:'PipeAdd',pipe:data});
const edit=(edits:object)=>({type:'PipeEdit',reqId:'e',pipeId:'p',edits});
beforeEach(()=>vi.stubGlobal('React',React));
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.useRealTimers()});

it('V2 保留可选字段、待配及停用状态，拒绝非法标量、模式、库存和上限',()=>{
  expect(decodeFactory(encodeFactory(factory))).toEqual(factory);
  expect(add({...pipe,skipOffline:true})).toMatchObject({pipe:{skipOffline:true}});
  expect(add({...pipe,recipeId:'x'.repeat(40),limit:0,recipeRatio:4})).toBeTruthy();
  for(const bad of [{skipOffline:0},{skipOffline:null},{recipeId:null},{recipeId:''},{recipeId:'a b'},
    {recipeId:'配方'},{recipeId:'x'.repeat(41)},{recipeRatio:0},{recipeRatio:1.5},{recipeRatio:'2'},
    {recipeRatio:2147483648},{recipeRatio:4},{perContainerLimit:2},{reserve:1},{refillBelow:1,refillTo:2},
    {stockItem:'bad'},{stockItem:'x:大写'},{stockItem:''},{filter:' '},{mode:'spread',perContainerLimit:0}])
    expect(()=>add({...pipe,...bad})).toThrow();
  expect(()=>add({...factory.pipes.r,skipOffline:true})).toThrow();
  const ordinary = {...pipe,recipeId:'',recipeRatio:0,skipOffline:true};
  expect(()=>add({...ordinary,reserve:1})).toThrow(/跳过离线/);
  expect(()=>add({...ordinary,refillBelow:1,refillTo:2})).toThrow(/跳过离线/);
  expect(()=>compactRequest(edit({skipOffline:true,reserve:1}))).toThrow(/跳过离线/);
  expect(compactRequest(edit({skipOffline:true,reserve:0}))).toBeTruthy();
  expect(()=>compactRequest(edit({recipeRatio:-1}))).toThrow();
  expect(compactRequest(edit({recipeRatio:2}))).toMatchObject({v:2});
  expect(()=>compactRequest(edit({recipeId:'',recipeRatio:1}))).toThrow();
});

it('按工厂校验配方成员；最终态拒绝冲突，不拒绝单条和停用',()=>{
  expect(recipeGroupError({p:pipe})).toBeUndefined();
  expect(recipeGroupError(factory.pipes)).toBeUndefined();
  for(const change of [{stockItem:pipe.stockItem},{to:'a'},{priority:1},{intervalTicks:1},{rotate:false},{skipOffline:true}]){
    const f={...factory,pipes:{p:pipe,q:{...other,...change}}};
    expect(()=>encodeFactory(f)).toThrow(/配方组/);
  }
  const members=Object.fromEntries(Array.from({length:8},(_,i)=>[i,{...pipe,id:String(i),stockItem:'mod:x'+i}]));
  expect(recipeGroupError(members)).toBeUndefined();
  expect(recipeGroupError({...members,p:pipe})).toBeTruthy();
  const cc=new FakeCc({factory:structuredClone(factory)});
  cc.receive(edit({skipOffline:true}));expect(cc.lastSent?.ok).toBe(false);
  cc.receive(edit({recipeRatio:1}));expect(cc.lastSent?.ok).toBe(true);
  expect(applyDiffs(factory,cc.lastSent?.diff)).toEqual(cc.factory);
});

it('保存及粘贴保留配方；切回旧模式清除全部配方、物品、离线和容器设置',()=>{
  const p={...pipe,skipOffline:true};const f={...factory,pipes:{p,r:factory.pipes.r!}};
  expect(transportEdits(p,pipeDraft(p))).toEqual({});
  const clip=copyPipeConfig(f,'p');
  // The copied source has since been removed: its pending recipe may be restored.
  const target={...f,pipes:{r:f.pipes.r}};
  const next=pastePipeDraft(target,'r',clip).transport;
  expect(next).toMatchObject({recipeId:p.recipeId,recipeRatio:'3',recipeItem:p.stockItem,skipOffline:true});
  expect(()=>transportEdits(f.pipes.r,next,true,'&iron')).toThrow();
  expect(transportEdits(f.pipes.r,next)).toMatchObject({recipeId:p.recipeId,recipeRatio:3,stockItem:p.stockItem,skipOffline:true});
  expect(()=>pastePipeDraft(f,'r',clip)).toThrow(/重复/);
  expect(()=>buildPipePasteBatch(f,['r'],clip)).toThrow(/重复/);
  const clear={mode:'natural',perContainerLimit:0,rotate:false,skipOffline:false,recipeId:'',recipeRatio:0,stockItem:''};
  expect(transportEdits(p,{...pipeDraft(p),mode:'natural'})).toMatchObject(clear);
  expect(buildPipePasteBatch(f,['p'],copyPipeConfig(f,'r')).requests[0]).toMatchObject({edits:clear});
});

it('普通休眠计数物品随单贴、批贴保留，覆盖配方时不残留隐藏字段',()=>{
  const source={...factory.pipes.r!,stockItem:other.stockItem!};
  const f={...factory,pipes:{...factory.pipes,r:source}};
  const clip=copyPipeConfig(f,'r');
  expect(transportEdits(source,pipeDraft(source))).toEqual({});
  const draft=pastePipeDraft(f,'p',clip).transport;
  const single=transportEdits(pipe,draft);
  expect(single).toMatchObject({mode:'natural',recipeId:'',recipeRatio:0,stockItem:source.stockItem});
  expect(buildPipePasteBatch(f,['p'],clip).requests[0]).toMatchObject({edits:single});
  expect(recipeGroupError({...f.pipes,p:{...pipe,...single}})).toBeUndefined();
  const empty=copyPipeConfig(factory,'r');
  expect(transportEdits(source,pastePipeDraft(f,'r',empty).transport)).toEqual({stockItem:''});
});

it('停用配方也按最终图检查重复和组参数；批贴失败前不分配 ID',()=>{
  const clip=copyPipeConfig(factory,'q'),alloc=vi.fn(()=> 'id');
  for(const bad of [clip,{...clip,stockItem:'mod:tin',priority:1}]){
    expect(()=>pastePipeDraft(factory,'r',bad)).toThrow(/配方组/);
    expect(()=>buildPipePasteBatch(factory,['r'],bad,{},alloc)).toThrow(/配方组/);
  }
  const valid={...clip,stockItem:'mod:tin'};
  expect(()=>buildPipePasteBatch(factory,['q','r'],valid,{},alloc)).toThrow(/重复/);
  expect(alloc).not.toHaveBeenCalled();
  const draft=pastePipeDraft(factory,'r',valid).transport;
  const single=transportEdits(factory.pipes.r!,draft);
  expect(buildPipePasteBatch(factory,['r'],valid).requests[0]).toMatchObject({edits:single});
});

it('编辑器呈现待配、停用、非原子和库存互斥提示',()=>{
  const view=render(<RecipeStatus pipes={{p:pipe}} id="p" recipeId={pipe.recipeId!} enabled/>);
  view.getByText(/单成员待配.*整组等待/);
  view.rerender(<RecipeStatus pipes={factory.pipes} id="p" recipeId={pipe.recipeId!} enabled/>);
  view.getByText(/有成员停用.*不会单独发送/);
  view.rerender(<PipeModeFields draft={pipeDraft(pipe)} disabled={false} blocked="" onChange={()=>{}}/>);
  view.getByText(/非原子/);view.getByDisplayValue(pipe.stockItem!);
  view.rerender(<PipeModeFields stockPolicy draft={pipeDraft({...pipe,recipeId:''})} disabled={false} blocked="" onChange={()=>{}}/>);
  expect((view.getByLabelText(/跳过已知/) as HTMLInputElement).disabled).toBe(true);
});

const selector={devicePipeId:'p'};
const rows=ids.map((id,i)=>({id,online:i!==1,sent:i===0?5:0,received:i===2?5:0,refused:i===1?2:0,ageMs:i===0?100:i===2?70000:-1}));
const page={pipeId:'p',offset:0,total:17,online:16,recent:1,rejected:1,rows:rows.slice(0,16)};
const last={...page,offset:16,rows:[{...rows[16]!,missingItem:'mod:copper',needed:2}]};
const sample={type:'MonitorSample',ok:true,devices:page};
it('设备选择器、页长、去重、汇总及明细匹配',()=>{
  const get=(q:object)=>compactRequest({type:'MonitorGet',groupIds:[],manual:false,...q});
  expect(get(selector)).toMatchObject(selector);
  for(const bad of [{deviceOffset:0},{devicePipeId:''},{devicePipeId:null},{...selector,itemPipeId:'p'},
    ...[-1,1.2,'1',null,2147483648].map(deviceOffset=>({...selector,deviceOffset}))])expect(()=>get(bad)).toThrow();
  expect(parseMonitor(sample,[],factory,selector).devices).toEqual(page);
  expect(parseMonitor(sample,[],factory).devices).toBeUndefined();
  expect(parseMonitor({...sample,itemDetails:{}},[],factory,selector).devices).toBeUndefined();
  for(const patch of [{pipeId:'q'},{offset:16},{total:15},{online:0},{rejected:0},{recent:3},{rows},
    {rows:page.rows.slice(1)}, {rows:page.rows.map(()=>rows[0])},
    ...[{ageMs:-2},{ageMs:-1},{sent:-1},{received:1.2},{unknown:1},{needed:-1},{missingItem:'bad'}].map(data=>({rows:[{...rows[0],...data},...page.rows.slice(1)]}))])
    expect(validDevicePage({...page,...patch},selector)).toBe(false);
  expect(validDevicePage(last,{...selector,deviceOffset:16})).toBe(true);
});
it('流体、包裹及失效端点不请求物理设备，运行时非物品样本也不展示明细',()=>{
  vi.useFakeTimers();
  const queryMonitor=vi.fn((..._args:unknown[])=>true);
  const source=factory.groups.a!;
  const routes=[{...source,fluid:true},{...source,slots:[{periphId:'create:packager_1',slot:1}]},{...source,slots:[]}];
  for(const a of routes){
    const f={...factory,groups:{...factory.groups,a}};
    const hook=renderHook(()=>useMonitor({queryMonitor,status:'connected',sessionCode:'LABX',stale:false},[],f,selector));
    act(()=>{vi.advanceTimersByTime(1100)});
    expect(queryMonitor.mock.calls.at(-1)!.slice(6)).toEqual([]);
    hook.unmount();
  }
  for(const unit of ['package','fluid','item']){
    const pipes={p:{unit,state:'idle',total:0,last:0,ageMs:-1,recent5:0,recent60:0}};
    expect(parseMonitor({...sample,pipes},[],factory,selector).devices).toEqual(unit==='item'?page:undefined);
  }
});
it('按需请求下一页；切页丢弃旧回复，收起停止设备请求',()=>{
  vi.useFakeTimers();const queryMonitor=vi.fn((..._args:unknown[])=>true);
  const hook=renderHook(({offset}:{offset?:number})=>useMonitor({queryMonitor,status:'connected',sessionCode:'LABX',stale:false},[],factory,
    offset===undefined?{}:{...selector,deviceOffset:offset}),{initialProps:{offset:0} as {offset?:number}});
  const tick=()=>act(()=>{vi.advanceTimersByTime(1100)});tick();
  expect(queryMonitor.mock.calls[0]!.slice(6)).toEqual(['p',0]);
  hook.rerender({offset:16});act(()=>{(queryMonitor.mock.calls[0]![2] as Function)(sample)});
  expect(hook.result.current.devices).toBeUndefined();tick();
  expect(queryMonitor.mock.calls[1]!.slice(6)).toEqual(['p',16]);
  act(()=>{(queryMonitor.mock.calls[1]![2] as Function)({...sample,devices:last})});
  expect(hook.result.current.devices).toEqual(last);
  hook.rerender({});tick();expect(hook.result.current.devices).toBeUndefined();
  expect(queryMonitor.mock.calls[2]!.slice(6)).toEqual([]);
  const select=vi.fn();const view=render(<DeviceMonitor offset={0} page={page} select={select} stale={false}/>);
  fireEvent.click(view.getByText('下一页'));expect(select).toHaveBeenCalledWith(16);
  view.rerender(<DeviceMonitor offset={16} page={last} select={select} stale={false}/>);
  view.getByText(/缺少 mod:copper × 2/);
  fireEvent.click(view.getByText('上一页'));expect(select).toHaveBeenCalledWith(0);
});
