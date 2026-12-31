// @vitest-environment jsdom
import {renderHook,act,cleanup} from '@testing-library/react';
import {vi,it,expect,afterEach} from 'vitest';
import {parseMonitor,useMonitor} from '../apps/web/src/monitor';
import type {Factory} from '../packages/factory-model/src';
const factory={groups:{a:{},b:{}},pipes:{p:{}}} as unknown as Factory;
const stock={state:'ok',items:[{name:'minecraft:iron_ingot',count:3200}],other:2};
const pipe={state:'moving',unit:'item',last:64,ageMs:1,recent5:320,recent60:768,total:1024};
const data={type:'MonitorSample',ok:true,pipes:{p:pipe},groups:{a:stock,b:{state:'ok',items:{},other:0}}};
afterEach(()=>{cleanup();vi.useRealTimers();});
it('checks membership, numbers and CC empty tables',()=>{
 expect(parseMonitor(data,['b'],factory).groups).toEqual({b:{state:'ok',items:[],other:0}});
 expect(parseMonitor({...data,pipes:{p:{...pipe,last:-1},unknown:pipe}},['a'],factory).pipes).toEqual({});
 expect(parseMonitor({...data,groups:{a:{...stock,items:[{count:NaN,name:'x'}]}}},['a'],factory).groups).toEqual({});
});
it('only polls visible groups; refuses stale or late packets and expires data',()=>{
 vi.useFakeTimers();const replies:((d:typeof data)=>void)[]=[];
 const queryMonitor=vi.fn((_ids:string[],_manual:boolean,receive:(v:Record<string,unknown>)=>void)=>{replies.push(receive);return true;});
 const view=renderHook(({stale})=>useMonitor({queryMonitor,status:'connected',sessionCode:'LABX',stale},['a'],factory),{initialProps:{stale:false}});
 const advance=(ms=1100)=>act(()=>{vi.advanceTimersByTime(ms);});advance();expect(queryMonitor.mock.calls[0]?.[0]).toEqual(['a']);
 act(()=>replies[0]!(data));expect(view.result.current.pipes.p?.total).toBe(1024);
 advance(6600);expect(replies).toHaveLength(2);expect(view.result.current.pipes).toEqual({});
 view.rerender({stale:true});act(()=>replies[1]!(data));advance();expect(view.result.current.groups).toEqual({});expect(replies).toHaveLength(2);
});
