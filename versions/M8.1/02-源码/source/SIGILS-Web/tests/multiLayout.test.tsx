// @vitest-environment jsdom
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { layoutMachines, moveMachines, type LayoutRect } from '../apps/web/src/multiLayout';
import { MultiToolbar } from '../apps/web/src/MultiToolbar';
import { LIMIT } from '../apps/web/src/board';

const machines:LayoutRect[]=[
  {id:'a',x:0,y:0,width:80,height:40},
  {id:'b',x:150,y:120,width:140,height:80},
  {id:'c',x:360,y:300,width:40,height:60},
];

describe('multi-machine geometry',()=>{
  it.each([
    ['left','x',[0,0,0]],['right','x',[320,260,360]],['centerX','x',[160,130,180]],
    ['top','y',[0,0,0]],['bottom','y',[320,280,300]],['centerY','y',[160,140,150]],
  ] as const)('aligns %s using real outer bounds', (action,axis,expected)=>{
    const placed=layoutMachines(machines,action), other=axis==='x'?'y':'x';
    expect(machines.map(r=>placed.get(r.id)![axis])).toEqual(expected);
    expect(machines.map(r=>placed.get(r.id)![other])).toEqual(machines.map(r=>r[other]));
  });

  it('never piles up mixed frames when switching alignment repeatedly',()=>{
    let input=machines.map((r,i)=>({...r,x:i*200,y:0}));
    for(const action of ['left','centerX','right','top','centerY','bottom','grid','left','bottom'] as const){
      const moved=layoutMachines([...input].reverse(),action,{snap:true});
      expect(moved.size).toBe(input.length);
      input=input.map(r=>({...r,...moved.get(r.id)!}));
      const axis=['left','right','centerX'].includes(action)?'y':'x';
      if(action!=='grid')for(let i=1;i<input.length;i++){
        const prev=input[i-1]!;
        expect(input[i]![axis]-prev[axis]-prev[axis==='x'?'width':'height']).toBeGreaterThanOrEqual(40);
      }
    }
  });
  it('keeps fixed machines clear and refuses an impossible track',()=>{
    const fixed={id:'fixed',x:0,y:120,width:80,height:80};
    const moved=layoutMachines(machines,'left',{obstacles:[fixed]});
    expect(moved.size).toBe(3);
    for(const r of machines){const p=moved.get(r.id)!;expect(p.x).toBe(0);expect(p.y+r.height<=120 || p.y>=200).toBe(true);}
    expect(layoutMachines(machines,'left',{extent:[[0,0],[500,170]]}).size).toBe(0);
  });

  it('distributes by border-to-border space in spatial order, not ID or selection order',()=>{
    const input=[...machines].reverse(), before=JSON.stringify(input);
    const x=layoutMachines(input,'distributeX'),y=layoutMachines(input,'distributeY');
    expect(machines.map(r=>x.get(r.id)!.x)).toEqual([0,150,360]);
    expect(machines.map(r=>y.get(r.id)!.y)).toEqual([0,130,300]);
    expect(JSON.stringify(input)).toBe(before);
  });

  it('grows a crowded selection only as far as a single shared extent allows',()=>{
    const input=machines.map((r,i)=>({...r,x:220+i}));
    const x=layoutMachines(input,'distributeX',{extent:[[0,0],[280,400]]});
    expect(machines.map(r=>x.get(r.id)!.x)).toEqual([0,90,240]);
    expect(layoutMachines(input,'distributeX',{extent:[[0,0],[259,400]]}).size).toBe(0);
  });

  it('places a variable-size grid by maximum row and column dimensions',()=>{
    const layout=layoutMachines([...machines].reverse(),'grid',{columns:2,gap:5});
    expect(layout.get('a')).toEqual({x:0,y:0});
    expect(layout.get('b')).toEqual({x:85,y:0});
    expect(layout.get('c')).toEqual({x:0,y:85});
    const narrow=layoutMachines(machines,'grid',{extent:[[0,0],[140,350]]});
    expect([...narrow.values()].map(p=>p.x)).toEqual([0,0,0]);
  });

  it('clamps all 50 machines as one rigid body on both axes',()=>{
    const input=Array.from({length:50},(_,i)=>({id:String(i),x:i*50,y:i*23,width:45,height:20}));
    const out=moveMachines(input,{x:999999,y:-999999},{snap:true});
    expect(out.size).toBe(50);
    expect(out.get('49')!.x+45).toBe(LIMIT);
    expect(out.get('0')!.y).toBe(-LIMIT);
    for (const r of input) {
      expect(out.get(r.id)!.x-out.get('0')!.x).toBe(r.x);
      expect(out.get(r.id)!.y-out.get('0')!.y).toBe(r.y);
    }
  });

  it('snaps the common anchor, including negative coordinates, without rounding individual frames',()=>{
    const input=machines.map(r=>({...r,x:r.x+3,y:r.y-5}));
    const out=moveMachines(input,{x:-16,y:26},{snap:true});
    expect(out.get('a')).toEqual({x:-20,y:20});
    expect(out.get('b')).toEqual({x:130,y:140});
    const spaced=layoutMachines(input,'distributeX',{snap:true});
    expect([...spaced.values()].map(p=>p.x)).toEqual([0,150,360]);
    expect(spaced.get('a')!.y).toBe(-5);
  });

  it('never returns partial positions for malformed or impossible requests',()=>{
    expect(layoutMachines([], 'grid').size).toBe(0);
    expect(layoutMachines([machines[0]!,machines[0]!], 'left').size).toBe(0);
    expect(moveMachines(machines,{x:NaN,y:20}).size).toBe(0);
    expect(moveMachines(machines,{x:0,y:0},{extent:[[0,0],[300,300]]}).size).toBe(0);
    expect(layoutMachines(machines,'grid',{gap:-1}).size).toBe(0);
  });
});

describe('multi-selection toolbar',()=>{
  beforeEach(()=>{vi.stubGlobal('React',React);});
  afterEach(()=>{cleanup();vi.unstubAllGlobals();});
  it('hides on single selection, emits one command per click and keeps cancel enabled while busy',()=>{
    const props={onLayout:vi.fn(),onCreateArea:vi.fn(),onCancel:vi.fn(),onSnapChange:vi.fn(),snap:false};
    const view=render(<MultiToolbar count={1} {...props}/>);
    expect(view.container.textContent).toBe('');
    view.rerender(<MultiToolbar count={3} {...props}/>);
    expect(view.getByText('已选择 3 台机器')).toBeTruthy();
    expect(view.container.querySelectorAll('button[data-action]')).toHaveLength(9);
    fireEvent.click(view.getByText('横向均分'));fireEvent.click(view.getByText('创建区域'));fireEvent.click(view.getByText('吸附关'));
    expect(props.onLayout.mock.calls).toEqual([['distributeX']]);
    expect(props.onCreateArea).toHaveBeenCalledTimes(1);
    expect(props.onSnapChange).toHaveBeenCalledWith(true);
    view.rerender(<MultiToolbar count={3} {...props} disabled/>);
    fireEvent.click(view.getByText('左对齐'));fireEvent.click(view.getByText('创建区域'));fireEvent.click(view.getByText('取消选择'));
    expect(props.onCreateArea).toHaveBeenCalledTimes(1);
    expect(props.onLayout).toHaveBeenCalledTimes(1);
    expect(props.onCancel).toHaveBeenCalledTimes(1);
  });
});
