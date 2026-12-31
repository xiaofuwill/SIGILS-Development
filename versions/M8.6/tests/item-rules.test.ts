import { describe, expect, it } from 'vitest';
import {
  DISTRIBUTION_MODES, EMPTY_FACTORY, ITEM_CONDITION_OPS, itemRulesError, pipeControlError,
  validateFactoryReferences, validateFactoryShape, type Distribution, type Factory, type ItemRule,
} from '../packages/factory-model/src/index';
import { decodeFactory, encodeFactory } from '../packages/factory-model/src/slotCodec';
import { compactRequest } from '../packages/protocol/src/compact';
import type { MonitorGetRequest, MonitorSample, PipeEditRequest } from '../packages/protocol/src/index';
import { LOGISTICS_CAPABILITIES, requiresLogistics, supportsLogistics } from '../apps/server/src/capabilities';
import { applyDiffs } from '../apps/web/src/websocket/useSigilsConnection';
import { distributionIssues } from '../apps/web/src/distributionEdit';
import { buildPipePasteBatch, copyPipeConfig, pastePipeDraft } from '../apps/web/src/pipeClipboard';
import { pipeDraft, transportEdits } from '../apps/web/src/pipeSettings';
import { FakeCc } from './support/fake-cc';

const iron: ItemRule = {itemId:'minecraft:iron_ingot',enabled:true,refillBelow:16,refillTo:64,reserve:128,
  limit:24,match:'all',conditions:[{side:'target',itemId:'minecraft:coal',op:'ge',value:8}]};
const coal: ItemRule = {itemId:'minecraft:coal',enabled:true,refillBelow:8,refillTo:32,reserve:32,
  limit:16,match:'any',conditions:[]};
const rules = [iron, coal];
const condition = iron.conditions[0]!;
const max = 2147483647;
function factory(): Factory {
  const f = structuredClone(EMPTY_FACTORY);
  f.machines.m = {id:'m', groups:['s','a','b','c']};
  for (const id of f.machines.m.groups) f.groups[id] = {id, slots:[{periphId:id,slot:1}]};
  for (const id of ['a','b','c']) f.pipes[id] = {id,from:'s',to:id,limit:32,intervalTicks:20};
  return f;
}
const edit = (itemRules: ItemRule[] | false): PipeEditRequest => ({type:'PipeEdit',reqId:'r',pipeId:'a',edits:{itemRules}});

describe('M8.3 single-pipe item rules', () => {
  it('round trips ordered rows, empty conditions, disabled rules, maximum sizes and all operations', () => {
    const extended = Array.from({length:16}, (_,i) => ({...iron, enabled:false, itemId:'a:b/'+i,
      refillBelow:0,refillTo:0,reserve:max,limit:max,conditions:Array(4).fill(condition)}));
    const f = factory();
    for (const itemRules of [rules,extended,[{...coal,itemId:'a:'+'z'.repeat(254),refillTo:max}]]) {
      Object.assign(f.pipes.a!, {itemRules,stockItem:'',refillBelow:0,refillTo:0,reserve:0});
      expect(decodeFactory(JSON.parse(JSON.stringify(encodeFactory(f))))).toEqual(f);
    }
    for (const op of ITEM_CONDITION_OPS) for (const side of ['source','target']) {
      expect(itemRulesError([{...iron,conditions:[{side,itemId:'a.b:c/d',op,value:max}]}])).toBeNull();
    }
  });
  it('requires all fields, plain dense lists and strict enums even on disabled rules', () => {
    for (const key of Object.keys(iron)) {
      const row:Record<string,unknown> = {...iron}; delete row[key];
      expect(itemRulesError([row])).toContain(key);
    }
    for (const key of Object.keys(condition)) {
      const c:Record<string,unknown> = {...condition}; delete c[key];
      expect(itemRulesError([{...iron,conditions:[c]}])).toContain(key);
    }
    for (const itemRules of [undefined,null,true,false,0,{},[],[null],Array(2),Object.assign([iron],{bad:1}),
      [iron,iron], Array.from({length:17}, (_,i)=>({...iron,itemId:'a:b'+i}))]) {
      expect(pipeControlError({itemRules})).not.toBeNull();
      expect(()=>compactRequest({type:'PipeAdd',pipe:{id:'a',itemRules}})).toThrow();
    }
    for (const extra of [{foo:true},{enabled:1},{match:'some'},{conditions:{}},{conditions:Array(1)},
      {conditions:Array(5).fill(condition)},{refillBelow:0},{refillTo:0},{refillTo:16},{refillBelow:65}])
      expect(itemRulesError([{...iron, ...extra}])).not.toBeNull();
    for (const extra of [{side:'other'},{op:'gte'},{value:'8'},{surplus:1}])
      expect(itemRulesError([{...iron,enabled:false,conditions:[{...condition,...extra}]}])).toContain('conditions[1]');
    for (const itemId of ['',null,1,'A:b','a:b ','a:b:c','a:','a:'+'z'.repeat(255)]) {
      expect(itemRulesError([{...iron,itemId}])).not.toBeNull();
      expect(itemRulesError([{...iron,conditions:[{...condition,itemId}]}])).not.toBeNull();
    }
  });
  it('rejects every malformed number and non-default legacy setting', () => {
    for (const value of [null,false,'1',-1,0.5,NaN,Infinity,max+1]) {
      for (const key of ['refillBelow','refillTo','reserve','limit'])
        expect(itemRulesError([{...iron,[key]:value}])).toContain(key);
      expect(itemRulesError([{...iron,conditions:[{...condition,value}]}])).toContain('value');
    }
    for (const extra of [{stockItem:'a:b'},{refillBelow:1},{refillTo:1},{reserve:1}])
      expect(pipeControlError({itemRules:rules,...extra})).toContain('互斥');
  });
  it('requires itemOrder in every multi-item mode, even with identical rules, and rejects non-item endpoints', () => {
    const f = factory();
    f.pipes.a!.itemRules = f.pipes.b!.itemRules = rules;
    for (const mode of DISTRIBUTION_MODES) {
      const d:Distribution = {name:'d',mode,enabled:false,limit:0,intervalTicks:0,members:[{pipeId:'a',weight:1},{pipeId:'b',weight:1}]};
      expect(distributionIssues(f,'d',d).join()).toContain('多物品');
      expect(()=>applyDiffs(f,[{distributions:{d:[d]}}])).toThrow();
      expect(validateFactoryReferences({...f,distributions:{d}}).filter(x=>x.message.includes('多物品'))).toHaveLength(2);
    }
    for (const id of ['s','a']) for (const extra of [{fluid:true},{slots:[]},{slots:[{periphId:'create:re_packager_0',slot:1}]}]) {
      const bad = structuredClone(f); Object.assign(bad.groups[id]!,extra);
      expect(validateFactoryReferences(bad)[0]?.message).toContain('普通物品');
    }
  });
  it('uses false only as the edit sentinel and applies add, replace, delete deltas atomically', () => {
    const f = factory();
    const add = applyDiffs(f,[{pipes:{a:{itemRules:[rules]}}}]);
    const replace = applyDiffs(add,[{pipes:{a:{itemRules:[rules,[coal,iron]]}}}]);
    expect(replace.pipes.a?.itemRules).toEqual([coal,iron]);
    expect(applyDiffs(replace,[{pipes:{a:{itemRules:[[coal,iron],0,0]}}}])).toEqual(f);
    expect(add.pipes.a?.itemRules).toEqual(rules);
    expect(()=>applyDiffs(add,[{pipes:{a:{itemRules:[rules,false]}}}])).toThrow();
    expect(()=>applyDiffs(add,[{pipes:{a:{reserve:[1]}}}])).toThrow();
    expect(validateFactoryShape({...f,pipes:{a:{...f.pipes.a,itemRules:false}}})).not.toEqual([]);
    expect(compactRequest({...edit(false)})).toMatchObject({v:2,edits:{itemRules:false}});
    expect(()=>compactRequest({type:'BatchRequest',requests:[edit([])]})).toThrow(/itemRules/);
  });
  it('checks final factory state on conversion, preserves rules after unrelated edits and rolls back bad batches', () => {
    const f = factory(); Object.assign(f.pipes.a!,{stockItem:iron.itemId,reserve:8});
    const cc = new FakeCc({factory:f});
    cc.receive({...edit(rules)});
    expect(cc.lastSent?.ok).toBe(false); expect(cc.factory).toEqual(f);
    cc.receive({type:'BatchRequest',reqId:'r2',requests:[edit(rules),{type:'PipeEdit',pipeId:'a',edits:{stockItem:'',reserve:0}}]});
    expect(cc.lastSent?.ok).toBe(true);
    expect(applyDiffs(f,cc.lastSent?.diff)).toEqual(cc.factory);
    cc.receive({type:'PipeEdit',pipeId:'a',edits:{nickname:'new'}});
    const before = structuredClone(cc.factory);
    expect(before.pipes.a?.itemRules).toEqual(rules);
    cc.receive({type:'BatchRequest',reqId:'r3',requests:[edit([coal]),edit([iron,iron])]});
    expect(cc.lastSent?.ok).toBe(false); expect(cc.factory).toEqual(before);
    cc.receive({...edit(false)});
    expect(cc.lastSent?.ok).toBe(true); expect(cc.factory.pipes.a).not.toHaveProperty('itemRules');
    expect(applyDiffs(before,cc.lastSent?.diff)).toEqual(cc.factory);
  });
  it('checks shared reserves by ID only after the last batch edit', () => {
    const f = factory();
    f.pipes.a!.itemRules = rules;
    f.pipes.b!.itemRules = [coal, iron];
    f.distributions = {d:{name:'d', mode:'weighted', enabled:true, limit:30, intervalTicks:0,
      itemOrder:[iron.itemId,coal.itemId],members:[{pipeId:'a',weight:1},{pipeId:'b',weight:2}]}};
    const cc = new FakeCc({factory:f});
    const updated = {...iron,reserve:100};
    cc.receive({...edit([updated,coal])});
    expect(cc.lastSent?.ok).toBe(false); expect(cc.factory).toEqual(f);
    cc.receive({type:'BatchRequest',reqId:'sync',requests:[edit([updated,coal]),
      {...edit([coal,updated]),pipeId:'b',reqId:'b'}]});
    expect(cc.lastSent?.ok).toBe(true);
    expect(applyDiffs(f,cc.lastSent?.diff)).toEqual(cc.factory);
  });
  it('copies nested conditions by value and pastes editable rules, not the source identity',()=>{
    const f=factory(); const a=f.pipes.a!, b=f.pipes.b!;
    Object.assign(a,{itemRules:structuredClone(rules),filter:'&old',nickname:'from',enabled:true});
    Object.assign(b,{enabled:false,nickname:'to',stockItem:coal.itemId,reserve:50,filter:'&coal'});
    const clip=copyPipeConfig(f,'a');
    expect(clip.filter).toBe('');expect(Object.isFrozen(clip.itemRules![0]!.conditions[0])).toBe(true);
    a.itemRules![0]!.conditions[0]!.value=14;
    const draft=pastePipeDraft(f,'b',clip);
    expect(draft).toMatchObject({itemRules:rules,filter:'',transport:{enabled:false,policy:{stockItem:'',reserveEnabled:false}}});
    draft.itemRules![0]!.conditions[0]!.value=20;
    expect(clip.itemRules).toEqual(rules);expect(a.itemRules![0]!.conditions[0]!.value).toBe(14);
    const req=buildPipePasteBatch(f,['b','c'],clip);
    expect(req.requests[0]).toMatchObject({pipeId:'b',edits:{itemRules:rules,stockItem:'',reserve:0,filter:''}});
    const cc=new FakeCc({factory:f});cc.receive({ ...req });expect(cc.lastSent?.ok).toBe(true);
    expect(cc.factory.pipes.b).toMatchObject({itemRules:rules,enabled:false,nickname:'to',to:'b'});
    expect(()=>buildPipePasteBatch(cc.factory,['b','c'],clip)).toThrow(/相同/);
    expect(()=>pastePipeDraft(f,'b',{...clip,itemRules:[{...iron,conditions:[{...condition,value:-1}]}]})).toThrow(/value/);
  });
  it('checks the complete group before pasting, not an intermediate state',()=>{
    const f=factory();f.pipes.a!.itemRules=rules;f.pipes.b!.itemRules=[coal,iron];
    f.pipes.c!.itemRules=[{...iron,reserve:77},coal];
    f.distributions={d:{name:'d',mode:'weighted',enabled:true,limit:0,intervalTicks:0,
      itemOrder:[iron.itemId,coal.itemId],members:[{pipeId:'a',weight:1},{pipeId:'b',weight:2}]}};
    const clip=copyPipeConfig(f,'c');
    expect(()=>pastePipeDraft(f,'b',clip)).toThrow(/分配组冲突/);
    expect(()=>buildPipePasteBatch(f,['b','c'],clip)).toThrow(/reserve/);
    const batch=buildPipePasteBatch(f,['a','b','c'],clip);expect(batch.requests).toHaveLength(2);
    const cc=new FakeCc({factory:f});cc.receive({ ...batch });expect(cc.lastSent?.ok).toBe(true);
  });
  it('guards multi-item pipes against destructive legacy pastes, but allows common controls', () => {
    const f = factory(); const a=f.pipes.a!; a.itemRules=rules;
    const config=copyPipeConfig(f,'b');
    expect(copyPipeConfig(f,'a').itemRules).toEqual(rules);
    expect(()=>pastePipeDraft(f,'a',config)).toThrow(/多物品/);
    expect(()=>buildPipePasteBatch(f,['b','a'],config)).toThrow(/多物品/);
    const draft=pipeDraft(a); draft.limit='17'; draft.policy.intervalTicks='30';
    expect(transportEdits(a,draft)).toEqual({limit:17,intervalTicks:30});
    draft.policy.reserveEnabled=true;
    expect(()=>transportEdits(a,draft)).toThrow(/多物品/);
  });
  it('requires exactly version 1 on both handshake and successful FactoryGet, never on a failure', () => {
    expect(supportsLogistics(LOGISTICS_CAPABILITIES)).toBe(true);
    for (const type of ['SessionCreate','SessionRejoin','SessionJoin','FactoryGet']) expect(requiresLogistics({type})).toBe(true);
    for (const ok of [true,false]) expect(requiresLogistics({type:'ConfirmationResponse',respondingTo:'FactoryGet',ok})).toBe(ok);
    for (const itemRules of [undefined,true,'1',0,2]) expect(supportsLogistics({...LOGISTICS_CAPABILITIES,itemRules})).toBe(false);
  });
  it('supports one optional monitor pipe and indexed unknown readings', () => {
    const request:MonitorGetRequest={type:'MonitorGet',reqId:'r',groupIds:[],manual:false,itemPipeId:'a'};
    const response:MonitorSample={type:'MonitorSample',reqId:'r',ok:true,itemDetails:{pipeId:'a',sampledAtMs:100,
      rows:[{itemId:iron.itemId,reason:'waiting',total:0,recent5:0,recent60:0,checks:[{index:1,result:'unknown'}]}]}};
    expect(compactRequest({...request}).itemPipeId).toBe(response.itemDetails?.pipeId);
    for (const itemPipeId of ['',false,[],['a'],null]) expect(()=>compactRequest({...request,itemPipeId})).toThrow();
  });
});
