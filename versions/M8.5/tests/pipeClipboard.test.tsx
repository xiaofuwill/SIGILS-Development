// @vitest-environment jsdom
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, fireEvent, act } from '@testing-library/react';
import { EMPTY_FACTORY, type Factory, type Pipe } from '../packages/factory-model/src/index';
import { buildPipePasteBatch, copyPipeConfig, pastePipeDraft } from '../apps/web/src/pipeClipboard.js';
import { PipeClipboard, usePipeClipboard, type PipeClipboardApi } from '../apps/web/src/PipeClipboard.jsx';

function fixture():Factory {
  const template:Pipe={id:'s',from:'a',to:'b',enabled:true,mode:'spread',filter:'&iron_ingot',nickname:'source',priority:50,
    limit:32,stockItem:'minecraft:iron_ingot',refillBelow:16,refillTo:64,reserve:512,intervalTicks:20};
  return {...EMPTY_FACTORY,groups:{
    a:{id:'a',slots:[{periphId:'chest_1',slot:1}]},b:{id:'b',slots:[{periphId:'chest_2',slot:1}]},
    f:{id:'f',fluid:true,slots:[{periphId:'tank'}]},g:{id:'g',fluid:true,slots:[{periphId:'tank2'}]},
    p:{id:'p',slots:[{periphId:'Create_Packager_12',slot:1}]},
  },pipes:{s:template,t:{id:'t',from:'b',to:'a',nickname:'target',enabled:false},u:{id:'u',from:'a',to:'b'},
    fluid:{id:'fluid',from:'f',to:'g'},pkg:{id:'pkg',from:'p',to:'a'}}};
}

describe('strict local template',()=>{
  it('does not copy identity, nickname, enabled, geometry or runtime fields, even on injected clipboard inputs',()=>{
    const f=fixture(); Object.assign(f.pipes.s!,{stats:{moved:8},waypoints:[{x:1,y:2}]});
    const clip=copyPipeConfig(f,'s');
    expect(Object.keys(clip).sort()).toEqual(['kind','filter','mode','priority','limit','stockItem','refillBelow','refillTo','reserve','intervalTicks'].sort());
    expect(Object.isFrozen(clip)).toBe(true);
    const malicious={...clip,from:'other',nickname:'wrong',enabled:true,id:'other',total:800};
    const draft=pastePipeDraft(f,'t',malicious);
    expect(draft.transport.enabled).toBe(false);expect(draft.filter).toBe('&iron_ingot');expect(draft.mode).toBe('spread');
    expect(draft.transport.policy).toMatchObject({refillTo:'64',reserve:'512',intervalTicks:'20'});
    const {kind:_,...fields}=clip;
    const batch=buildPipePasteBatch(f,['t','u','u','s'],malicious);
    expect(batch.requests.map(r=>r.type==='PipeEdit'&&r.pipeId)).toEqual(['t','u']);
    expect(batch.requests[0]).toMatchObject({type:'PipeEdit',pipeId:'t'});
    for(const req of batch.requests)expect(req.type==='PipeEdit'&&req.edits).toEqual(fields);
    expect(new Set([batch.reqId,...batch.requests.map(r=>r.reqId)]).size).toBe(3);
    expect(f.pipes.t).toEqual({id:'t',from:'b',to:'a',nickname:'target',enabled:false});
  });
  it('clears old policies and defaults without clearing identity',()=>{
    const f=fixture();const b=buildPipePasteBatch(f,['s'],copyPipeConfig(f,'u'));
    expect(b.requests[0]).toMatchObject({type:'PipeEdit',edits:{mode:'natural',priority:0,limit:0,filter:'',stockItem:'',refillBelow:0,refillTo:0,reserve:0,intervalTicks:0}});
    expect(()=>buildPipePasteBatch(f,['u','t'],copyPipeConfig(f,'u'))).toThrow(/相同/);
  });
  it('validates every target before allocating IDs and rejects stale or mixed routes',()=>{
    const f=fixture(), clip=copyPipeConfig(f,'s'), gen=vi.fn(()=> 'id');
    for(const id of ['fluid','pkg','deleted','__proto__']) expect(()=>buildPipePasteBatch(f,['t',id],clip,{},gen)).toThrow();
    expect(gen).not.toHaveBeenCalled();
    expect(()=>pastePipeDraft(f,'t',clip,{t:{unit:'package'}})).toThrow();
    expect(()=>copyPipeConfig(f,'t',{t:{unit:'fluid'}})).toThrow();
    expect(()=>pastePipeDraft(f,'pkg',{...clip,kind:'package'})).toThrow();
    expect(()=>pastePipeDraft(f,'u',{...clip,priority:1001})).toThrow();
    expect(copyPipeConfig(f,'pkg',{pkg:{unit:'item'}}).kind).toBe('package');
  });
});

beforeEach(()=>vi.stubGlobal('React',React));
afterEach(()=>{cleanup();vi.unstubAllGlobals()});
it('replaces a legacy clipboard with a multi-item template; invalid copies clear it',()=>{
  const f=fixture();
  f.pipes.u!.itemRules=[{itemId:'a:b',enabled:true,refillBelow:0,refillTo:0,reserve:0,limit:0,match:'all',conditions:[]}];
  let c!:PipeClipboardApi;
  function Harness({id}:{id:string}){
    c=usePipeClipboard({factory:f,scope:'test',selectedIds:[id],canWrite:true,onPaste:vi.fn(),sendRequest:vi.fn()});
    return <PipeClipboard clipboard={c}/>;
  }
  const view=render(<Harness id="s"/>);
  act(()=>{expect(c.copy()).toBe(true);});
  expect(c.config).toBeDefined();
  view.rerender(<Harness id="u"/>);
  act(()=>{expect(c.copy()).toBe(true);});
  expect(c.config?.itemRules).toEqual(f.pipes.u!.itemRules);
  expect(view.getByText(/多物品 · 1 项/)).toBeTruthy();
  expect(view.queryByText(/过滤：/)).toBeNull();
  f.pipes.u!.itemRules=[];
  act(()=>{expect(c.copy()).toBe(false);});
  expect(c.config).toBeUndefined();
  expect(c.feedback).toContain('itemRules');
});

it('stages one or several drafts without writing; submits one verified batch via explicit save',()=>{
  const f=fixture(),onPaste=vi.fn(),sendRequest=vi.fn(()=> 'request');let c!:PipeClipboardApi;
  function Harness({ids,scope='first',factory=f}:{ids:string[];scope?:string;factory?:Factory}){
    c=usePipeClipboard({factory,scope,selectedIds:ids,canWrite:true,enabled:false,onPaste,sendRequest});
    return <PipeClipboard clipboard={c}/>;
  }
  const view=render(<Harness ids={['s']}/>);
  fireEvent.click(view.getByText('复制配置'));view.rerender(<Harness ids={['t']}/>);
  fireEvent.click(view.getByText('粘贴配置'));expect(c.mode).toBe('spread');expect(onPaste.mock.calls[0]?.[0].transport.enabled).toBe(false);
  view.rerender(<Harness ids={['t','fluid']}/>);act(()=>{c.paste()});expect(c.changed).toBe(0);
  view.rerender(<Harness ids={['t','u']}/>);fireEvent.click(view.getByText('批量粘贴草稿'));
  expect(c.changed).toBe(2);expect(sendRequest).not.toHaveBeenCalled();
  view.rerender(<Harness ids={['t','u']} factory={fixture()}/>);act(()=>{c.save()});expect(sendRequest).not.toHaveBeenCalled();
  view.rerender(<Harness ids={['t','u']}/>);fireEvent.click(view.getByText('批量粘贴草稿'));
  fireEvent.click(view.getByText('保存批量配置'));expect(sendRequest).toHaveBeenCalledTimes(1);expect(sendRequest).toHaveBeenCalledWith(expect.objectContaining({type:'BatchRequest',requests:expect.any(Array)}));
  view.rerender(<Harness ids={['t']} scope="second"/>);expect(c.config).toBeUndefined();expect(c.paste()).toBe(false);
});
