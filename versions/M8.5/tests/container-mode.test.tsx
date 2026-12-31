// @vitest-environment jsdom
import * as React from 'react';
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { EMPTY_FACTORY, validateFactoryReferences, type Factory, type Pipe, type ItemRule } from '../packages/factory-model/src/index';
import { decodeFactory, encodeFactory } from '../packages/factory-model/src/slotCodec';
import { compactRequest } from '../packages/protocol/src/compact';
import { applyDiffs } from '../apps/web/src/websocket/useSigilsConnection';
import { distributionChecks } from '../apps/web/src/distributionEdit';
import { PipeModeFields } from '../apps/web/src/PipeModeFields';
import { modeDraft, pipeDraft, transportEdits } from '../apps/web/src/pipeSettings';
import { ruleEdits } from '../apps/web/src/ruleConversion';
import { buildPipePasteBatch, copyPipeConfig, pastePipeDraft } from '../apps/web/src/pipeClipboard.js';
import { pipeLabel } from '../apps/web/src/pipeLabel';
import { FakeCc } from './support/fake-cc';

const plain: Pipe = {id:'p',from:'a',to:'b'};
const settings = {mode:'container',perContainerLimit:64} as const;
const policy = {stockItem:'minecraft:iron_ingot',reserve:32,refillBelow:10,refillTo:90,intervalTicks:25};
const filter = '(@minecraft & #forge:ingots) | !&stone';
const rules: ItemRule[] = [{itemId:'a:b',enabled:true,limit:0,reserve:0,refillBelow:0,refillTo:0,match:'all',conditions:[]}];
function fixture(): Factory {
  return {...EMPTY_FACTORY, distributions:{}, machines:{m:{id:'m',groups:['a','b','c']}},groups:{
    a:{id:'a',slots:[{periphId:'src',slot:2},{periphId:'src',slot:14}]},
    b:{id:'b',slots:[{periphId:'one',slot:5},{periphId:'two',slot:3},{periphId:'one',slot:2}]},
    c:{id:'c',slots:[{periphId:'three',slot:1}]},
  },pipes:{p:{...plain,...settings},q:{id:'q',from:'a',to:'c'},r:{id:'r',from:'a',to:'b',mode:'spread'}}};
}
function grouped(f:Factory) {
  return f.distributions!.d = {name:'d',enabled:false,mode:'equal',limit:0,intervalTicks:0,
    members:[{pipeId:'p',weight:1},{pipeId:'q',weight:1}]};
}
const edit = (edits: object) => ({type:'PipeEdit',pipeId:'p',reqId:'e',edits});

describe('B13-A 按容器：V2 与最终态', () => {
  it('保留缺省、双上限、复杂过滤和库存策略，不重排同一物理目标的分段槽位', () => {
    const f=fixture();
    for (const extra of [{}, {rotate:true,perContainerLimit:1,limit:0}, {rotate:false,perContainerLimit:2147483647,limit:99}]) {
      f.pipes.p={...plain,...settings,...policy,filter,...extra};
      expect(decodeFactory(encodeFactory(f))).toEqual(f);
      expect(compactRequest({type:'PipeAdd',pipe:f.pipes.p})).toEqual({type:'PipeAdd',v:2,pipe:f.pipes.p});
      expect(transportEdits(f.pipes.p,pipeDraft(f.pipes.p))).toEqual({});
    }
  });
  it('拒绝缺失、错误类型、越界、规则表及旧模式残留；允许明确清空', () => {
    const f=fixture();
    for (const bad of [
      ...[undefined,null,'1',0,-1,1.5,2147483648,true,NaN,Infinity].map(perContainerLimit=>({...settings,perContainerLimit})),
      ...[0,1,'true',null].map(rotate=>({...settings,rotate})), {...settings,itemRules:rules},
      {mode:'other'}, {mode:'natural',rotate:true},{mode:'spread',perContainerLimit:1},{perContainerLimit:1},{rotate:true},
    ]) {
      const pipe={...plain,...bad};
      const doc=structuredClone(encodeFactory(f));
      Object.assign(doc.factory.pipes,{p:pipe});
      expect(()=>decodeFactory(doc)).toThrow();
      expect(()=>compactRequest({type:'PipeAdd',pipe})).toThrow();
    }
    for (const mode of ['natural','spread'] as const) {
      f.pipes.p={...plain,mode,perContainerLimit:0,rotate:false};
      expect(decodeFactory(encodeFactory(f))).toEqual(f);
      expect(transportEdits(f.pipes.p,pipeDraft(f.pipes.p))).toEqual({});
    }
    expect(()=>compactRequest({type:'BatchRequest',requests:[edit({...settings,rotate:1})]})).toThrow();
    expect(compactRequest(edit({...settings,itemRules:false}))).toMatchObject({v:2});
  });
  it('来源和目标都必须是普通编号物品组；禁用分配组也不能收进按容器管道', () => {
    for (const id of ['a','b']) for (const bad of [{fluid:true},{slots:[]},{slots:[{periphId:'x'}]},
      {slots:[{periphId:'x',slot:0}]},{slots:[{periphId:'create:re_packager_3',slot:1}]}]) {
      const f=fixture(); Object.assign(f.groups[id]!,bad);
      expect(validateFactoryReferences(f).some(i=>i.path==='pipes.p')).toBe(true);
      expect(()=>encodeFactory(f)).toThrow();
      expect(()=>copyPipeConfig(f,'p')).toThrow();
    }
    const f=fixture(), d=grouped(f);
    expect(()=>encodeFactory(f)).toThrow(/按容器/);
    expect(distributionChecks(f,'d').issues(d).join()).toContain('按容器');
  });
  it('允许单字段编辑，旧模式遗留值或规则冲突时回滚整批，并检查 V2 增量', () => {
    const f=fixture(), cc=new FakeCc({factory:f});
    cc.receive(edit({rotate:false}));
    expect(cc.lastSent?.ok).toBe(true);
    expect(applyDiffs(f,cc.lastSent?.diff)).toEqual(cc.factory);
    const before=structuredClone(cc.factory);
    for(const bad of [{mode:'spread'}, {perContainerLimit:0}, {itemRules:rules}]) {
      cc.receive({type:'BatchRequest',reqId:'b',requests:[edit({nickname:'new'}),edit(bad)]});
      expect(cc.lastSent?.ok).toBe(false);expect(cc.factory).toEqual(before);
    }
    expect(()=>applyDiffs(f,[{pipes:{p:{mode:['container','natural']}}}])).toThrow();
    cc.receive(edit({mode:'spread',perContainerLimit:0,rotate:false}));
    expect(cc.lastSent?.ok).toBe(true);
    expect(applyDiffs(before,cc.lastSent?.diff)).toEqual(cc.factory);
  });
});

beforeEach(()=>vi.stubGlobal('React',React));
afterEach(()=>{cleanup();vi.unstubAllGlobals()});
describe('B13-A 配置与剪贴板',()=>{
  it('切入默认 64 和轮换；整管仍不限，切回显式清空；支持禁选',()=>{
    function Editor({blocked=''}:{blocked?:string}) {
      const [draft,set]=React.useState(modeDraft());
      return <PipeModeFields draft={draft} onChange={set} blocked={blocked} disabled={false}/>;
    }
    const view=render(<Editor/>);
    const select=view.getByLabelText('运输模式');
    fireEvent.change(select,{target:{value:'container'}});
    const input=view.getByLabelText(/每容器上限/) as HTMLInputElement;
    const rotate=view.getByLabelText('轮换起始容器') as HTMLInputElement;
    expect(input.value).toBe('64');expect(rotate.checked).toBe(true);
    fireEvent.change(input,{target:{value:'2'}});fireEvent.click(rotate);
    expect(input.value).toBe('2');expect(rotate.checked).toBe(false);
    fireEvent.change(select,{target:{value:'spread'}});
    expect(view.queryByLabelText(/每容器上限/)).toBeNull();
    view.rerender(<Editor blocked="分配组禁用"/>);
    expect((view.getByRole('option',{name:'按容器'}) as HTMLOptionElement).disabled).toBe(true);
    const draft={...pipeDraft(),mode:'container' as const};
    expect(ruleEdits(plain,draft,true)).toEqual({...settings,rotate:true});
    expect(()=>ruleEdits(plain,draft,true,rules)).toThrow();
    expect(()=>ruleEdits(plain,draft,false)).toThrow();
    for (const perContainerLimit of ['','0','-1','0.5','1e2','2147483648'])
      expect(()=>ruleEdits(plain,{...draft,perContainerLimit},true)).toThrow();
    expect(pipeLabel({...plain,...settings},' 件').full).toContain('每容器 64');
  });
  it('单条和批量粘贴保持过滤及库存；按目标实际配置清空旧值',()=>{
    const f=fixture(); Object.assign(f.pipes.p!,policy,{filter});
    const clip=copyPipeConfig(f,'p');
    expect(clip).toMatchObject({...settings,rotate:true,filter,...policy});
    const single=pastePipeDraft(f,'q',clip);
    expect(single.filter).toBe(filter);
    expect(ruleEdits(f.pipes.q!,single.transport,true)).toEqual({...settings,rotate:true,...policy});
    expect(buildPipePasteBatch(f,['q','r'],clip).requests).toHaveLength(2);
    for(const id of ['q','r']) {
      const legacy=copyPipeConfig(f,id), clear={mode:legacy.mode,perContainerLimit:0,rotate:false};
      expect(ruleEdits(f.pipes.p!,pastePipeDraft(f,'p',legacy).transport,true)).toMatchObject(clear);
      expect(buildPipePasteBatch(f,['p'],legacy).requests[0]).toMatchObject({edits:clear});
    }
    expect(()=>pastePipeDraft(f,'q',{...clip,perContainerLimit:0})).toThrow();
    expect(()=>pastePipeDraft(f,'q',clip,{q:{unit:'package'}})).toThrow();
    f.pipes.p=plain;grouped(f);
    const alloc=vi.fn(()=> 'id');
    expect(()=>buildPipePasteBatch(f,['r','q'],clip,{},alloc)).toThrow(/分配组/);
    expect(alloc).not.toHaveBeenCalled();
    expect(()=>pastePipeDraft(f,'q',clip)).toThrow(/分配组/);
  });
});
