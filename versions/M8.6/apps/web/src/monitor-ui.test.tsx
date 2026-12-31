// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { Position, type Node } from 'reactflow';
import type { PipeSample, StockSample } from './monitor';
import { PipeSamples, PipeStats, pipeState } from './PipeStats';
import { Stocks, StockDetail, stockNumber, StockSummary, visibleStockIds } from './StockSummary';
import { edgeTypes } from './VerticalPipe';
import { factoryToFlow } from './factoryToFlow';
import { sampleFactory } from './sampleFactory';

beforeEach(() => { vi.stubGlobal('React',React); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const base: PipeSample = {state:'moving',unit:'item',total:1024,last:5,ageMs:5100,recent5:21,recent60:90};
const edge = factoryToFlow(sampleFactory).edges[0]!;
const flags = edge.data!;
const Pipe = edgeTypes.verticalPipe;
function route(sample?: PipeSample, selected=false, overrides={}) {
  return <PipeSamples.Provider value={sample ? {[edge.id]:sample} : {}}>
    <svg><Pipe id={edge.id} source={edge.source} target={edge.target} data={{...flags,...overrides}}
      sourcePosition={Position.Bottom} targetPosition={Position.Top} selected={selected}
      sourceX={20} sourceY={10} targetX={20} targetY={300} /></svg>
  </PipeSamples.Provider>;
}

describe('read-only pipe telemetry', () => {
  it('animates only a new receipt, never a first sample, selection, reset or replay', () => {
    vi.useFakeTimers();
    const view = render(route(base));
    const flow = () => view.container.querySelector('.pipe-flow');
    const path = () => view.container.querySelector('.react-flow__edge-path')!.getAttribute('d');
    const before = path();
    expect(flow()).toBeNull();
    view.rerender(route({...base},true));
    expect(flow()).toBeNull();
    const next = {...base,total:1029};
    view.rerender(route(next,true));
    expect(flow()?.getAttribute('d')).toBe(before);
    view.rerender(route(next,false));
    expect(flow()).not.toBeNull();
    act(() => vi.advanceTimersByTime(1100));
    expect(flow()).toBeNull();
    view.rerender(route(base));
    expect(flow()).toBeNull();
    view.rerender(route(undefined));
    view.rerender(route(next));
    expect(flow()).toBeNull();
    expect(path()).toBe(before);
  });
  it('separates dispatch from receipts and hides obsolete diagnostics', () => {
    const show=(s:Partial<PipeSample>,disabled=false)=><PipeSamples.Provider value={{p:{...base,...s}}}>
      <PipeStats id="p" flags={{missing:false,disabled}}/></PipeSamples.Provider>;
    const view=render(show({dispatchAgeMs:-1}));
    expect(view.getByText('当前配置尚未调度')).toBeTruthy();
    for (const [s,text] of [
      [{feedResult:'zero'},'末次投料实收 0'], [{feedResult:'partial'},'末次投料部分接收'],
      [{feedResult:'unknown'},'投料回执不确定'], [{state:'filtered'},'已调度，无匹配物品'],
      [{state:'empty'},'已调度，来源为空'], [{state:'idle',ageMs:240000},'已调度，4 分钟无实收']
    ] as const) {
      view.rerender(show({dispatchAgeMs:0,...s}));expect(view.getByText(text)).toBeTruthy();
    }
    view.rerender(show({dispatchAgeMs:-1},true));expect(view.queryByText('调度诊断')).toBeNull();
    view.rerender(show({}));expect(view.queryByText('最近调度')).toBeNull();
  });
  it('prioritizes missing and disabled flags over a late receipt', () => {
    const view=render(route(base));
    for(const state of ['disabled','missing'] as const) {
      view.rerender(route({...base,total:1040},false,{[state]:true}));
      expect(view.container.querySelector('.pipe-status')?.getAttribute('data-state')).toBe(state);
      expect(view.container.querySelector('.pipe-flow')).toBeNull();
    }
    expect(pipeState({missing:true,disabled:true},base)).toBe('missing');
    for (const state of ['idle','empty','blocked','filtered','error'] as const)
      expect(pipeState(flags,{...base,state})).toBe(state);
  });
  it.each([['item','件'],['fluid','mB'],['package','包']] as const)('uses the reported %s unit, independent of topology', (unit,label) => {
    const stats = (sample?:PipeSample) => <PipeSamples.Provider value={sample ? {p:sample} : {}}>
      <PipeStats id="p" flags={flags}/></PipeSamples.Provider>;
    const view = render(stats({...base,unit}));
    const values = () => Array.from(view.container.querySelectorAll('dd'),dd=>dd.textContent);
    expect(values()).toEqual(['4.2 '+label+'/秒','90 '+label,'1,024 '+label,'5 秒前','5 '+label]);
    fireEvent.click(view.container.querySelector('summary')!);
    view.rerender(stats({...base,unit,ageMs:-1}));
    expect(view.container.querySelector('details')!.open).toBe(false);
    expect(values().slice(-2)).toEqual(['从未','—']);
    view.rerender(stats());
    expect(view.container.textContent).toContain('无数据');
    expect(values()).toEqual([]);
  });
});

describe('viewport inventory', () => {
  it('卡片大数有近似标记，检视区和辅助说明保留精确计数',()=>{
    const g:StockSample={state:'ok',items:[{name:'create:brass_ingot',count:2147483647}],other:0};
    const view=render(<Stocks.Provider value={{groups:{g},refresh:vi.fn()}}><StockSummary id="g" missing={false}/><StockDetail sample={g}/></Stocks.Provider>);
    expect(view.getByText('≈21.5亿').parentElement?.title).toBe('2,147,483,647');
    expect(view.getByText('2,147,483,647 件')).toBeTruthy();
    expect(stockNumber(99999)).toBe('99,999');expect(stockNumber(100000)).toBe('10万');
    expect(stockNumber(99999999)).toBe('≈1亿');expect(stockNumber(100000000)).toBe('1亿');
  });
  it('renders only known tank totals as a fill ratio, including empty and unknown capacity',()=>{
    const card=(sample:StockSample)=><Stocks.Provider value={{groups:{g:sample},refresh:vi.fn()}}><StockSummary id="g" missing={false}/></Stocks.Provider>;
    const water:StockSample={state:'ok',fluid:true,items:[{name:'minecraft:water',count:12000}],total:12000,other:0};
    const view=render(card({...water,capacity:20000}));
    expect(view.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('12000');
    expect(view.getByText('60%')).toBeTruthy();expect(view.getByText('水')).toBeTruthy();
    view.rerender(card(water));expect(view.queryByRole('progressbar')).toBeNull();expect(view.getByText('12,000 mB')).toBeTruthy();
    view.rerender(card({...water,items:[],total:0,capacity:1000}));expect(view.getByText('空罐')).toBeTruthy();expect(view.getByText('0%')).toBeTruthy();
  });
  it('uses absolute coordinates at current pan/zoom, including fluids, excluding folded and hidden cards', () => {
    const node:Node={id:'g',type:'group',parentId:'m',position:{x:0,y:0},positionAbsolute:{x:120,y:100},width:150,height:85,data:{}};
    const nodes=[node,{...node,id:'off',positionAbsolute:{x:501,y:100}},
      {...node,id:'fluid',data:{fluid:true}},{...node,id:'fold',data:{collapsed:true}},
      {...node,id:'hidden',hidden:true},{...node,id:'machine',type:'machine'}];
    expect(visibleStockIds(nodes,[-500,-200,2],500,500)).toEqual(['g','fluid']);
    expect(visibleStockIds(nodes,[-540,-200,2],500,500)).toEqual(['off']);
    expect(visibleStockIds(nodes,[0,0,1],0,0)).toEqual([]);
  });
  it('displays only names, formatted counts and remaining kinds; refresh stays available after a manual read', () => {
    const refresh=vi.fn();
    const summary=(sample?:StockSample,missing=false)=><Stocks.Provider value={{groups:sample ? {g:sample} : {},refresh}}>
      <StockSummary id="g" missing={missing} /></Stocks.Provider>;
    const view=render(summary({state:'manual',items:[],other:0}));
    fireEvent.click(view.getByRole('button',{name:'刷新'}));
    expect(refresh).toHaveBeenCalledWith('g');
    const name='mod:very_long_registered_item_name_1001';
    const sample:StockSample={state:'ok',manual:true,items:[{name,count:1234567},{name:'铁',count:9},{name:'铜',count:4}],other:7};
    view.rerender(summary(sample));
    expect(view.container.querySelectorAll('.stock-row')).toHaveLength(3);
    expect(view.getByTitle(name).textContent).toBe(name);
    expect(view.getByText('1,234,567')).toBeTruthy();
    expect(view.getByText('其他 7 种')).toBeTruthy();
    expect(view.container.querySelector('img,svg,progress')).toBeNull();
    expect(view.getByRole('button',{name:'刷新'})).toBeTruthy();
    view.rerender(summary(sample,true));
    expect(view.container.textContent).toBe('外设缺失');
    view.rerender(summary({state:'ok',items:[],other:0}));
    expect(view.container.textContent).toBe('空容器');
    view.rerender(summary());
    expect(view.container.textContent).toBe('无数据');
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
