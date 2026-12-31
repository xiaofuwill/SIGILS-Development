// @vitest-environment jsdom
import * as React from 'react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {cleanup,render} from '@testing-library/react';
import {monitorRows} from './monitorRows';
import {PipeSamples,usePipeMotion} from './PipeStats';
import type {PipeSample} from './monitor';

beforeEach(()=>vi.stubGlobal('React',React));
afterEach(()=>{cleanup();vi.unstubAllGlobals();});

it('renders only changed or expired monitor rows on a full snapshot',()=>{
  const rows=monitorRows<{count:number}>();
  const renders:string[]=[];
  const Cell=React.memo(function Cell({id}:{id:string}){const row=rows.useRow(id);renders.push(id);return <span>{row?.count??'-'}</span>;});
  const show=(value:Record<string,{count:number}>)=><rows.Provider value={value}><Cell id="a"/><Cell id="b"/><Cell id="constructor"/></rows.Provider>;
  const view=render(show({a:{count:1},b:{count:2}}));
  renders.length=0;view.rerender(show({a:{count:1},b:{count:3}}));
  expect(renders).toEqual(['b']);expect(view.container.textContent).toBe('13-');
  renders.length=0;view.rerender(show({b:{count:3}}));
  expect(renders).toEqual(['a']);expect(view.container.textContent).toBe('-3-');
});

it('stops pulses offscreen, still updates faults and never replays intervening receipts',()=>{
  let calls=0;
  const Motion=React.memo(function Motion({active}:{active:boolean}){
    const {state,pulse}=usePipeMotion('p',undefined,active);calls++;return <div>{state}/{pulse??'-'}</div>;
  });
  const show=(active:boolean,total:number,state:PipeSample['state']='moving')=><PipeSamples.Provider value={{p:{state,total,unit:'item',last:1,ageMs:0,recent5:2,recent60:3}}}><Motion active={active}/></PipeSamples.Provider>;
  const view=render(show(true,100));const text=()=>view.container.textContent;
  view.rerender(show(true,101));expect(text()).toBe('moving/101');
  view.rerender(show(false,101));expect(text()).toBe('moving/-');
  const before=calls;view.rerender(show(false,120));expect(calls).toBe(before);
  view.rerender(show(false,120,'blocked'));expect(text()).toBe('blocked/-');
  view.rerender(show(false,121));view.rerender(show(true,121));expect(text()).toBe('moving/-');
  view.rerender(show(true,122));expect(text()).toBe('moving/122');
});
