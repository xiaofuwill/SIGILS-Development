// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { DISTRIBUTION_MODES, EMPTY_FACTORY, distributionError, validateFactoryReferences, type Factory, type ItemRule } from '../../../packages/factory-model/src/index';
import { decodeFactory, encodeFactory } from '../../../packages/factory-model/src/slotCodec';
import { compactRequest } from '../../../packages/protocol/src/compact';
import { validDistributionDetails, type MonitorGetRequest, type MonitorSample } from '../../../packages/protocol/src/index';
import { LOGISTICS_CAPABILITIES, requiresLogistics, supportsLogistics, writesPolicy } from '../../server/src/capabilities';
import { configKey, newDistribution } from './distributionCanvas';
import { distributionIssues, draftOf, draftValue, moveMember } from './distributionEdit';
import { applyDiffs, useSigilsConnection } from './websocket/useSigilsConnection';
import { buildMachineDetach } from './machineDetach';

const iron = 'minecraft:iron_ingot', coal = 'minecraft:coal';
function fixture(count = 2, kinds = 2) {
  const f: Factory = structuredClone(EMPTY_FACTORY);
  const rule = (itemId: string, i: number): ItemRule => ({itemId, enabled:true, refillBelow:3, refillTo:8,
    reserve:i+1, limit:0, match:'all', conditions:[]});
  const rules = Array.from({length:kinds}, (_,i) => rule([iron,coal][i] ?? 'm:i'+i, i));
  f.groups.src = {id:'src',slots:[{periphId:'source',slot:1}]};
  f.machines.main = {id:'main',groups:['src']};
  f.machines.targets = {id:'targets',groups:[]};
  for (let i=0;i<count;i++) {
    const id='p'+i, to='t'+i;
    f.machines.targets.groups.push(to);
    f.groups[to] = {id:to,slots:[{periphId:to,slot:1}]};
    const itemRules = structuredClone(rules);
    if (i % 2) {
      Object.assign(itemRules[0]!, {enabled:false, refillBelow:0, refillTo:0, limit:12});
      itemRules.reverse();
    }
    f.pipes[id] = {id,from:'src',to,itemRules};
  }
  const d = newDistribution(f,Object.keys(f.pipes));
  f.distributions = {d};
  return { f, d };
}

describe('M8.3 多物品分配组规则', () => {
  it.each(DISTRIBUTION_MODES)('%s：成员排序与组物品序独立；禁用行无需补货线', mode => {
    const {f,d}=fixture(); d.mode=mode;
    expect(d.itemOrder).toEqual([iron,coal]);
    expect(newDistribution(f,['p1','p0']).itemOrder).toEqual([coal,iron]);
    expect(distributionIssues(f,'d',d)).toEqual([]);
    expect(validateFactoryReferences(f)).toEqual([]);
    const moved = draftValue(moveMember(draftOf(d),0,1));
    expect(moved.members[0]!.pipeId).toBe('p1');
    expect(moved.itemOrder).toEqual(d.itemOrder);
    expect(distributionIssues(f,'d',moved)).toEqual([]);
    moved.itemOrder!.reverse();
    expect(d.itemOrder).toEqual([iron,coal]);
    expect(configKey({...d,itemOrder:moved.itemOrder!})).not.toBe(configKey(d));
    expect(decodeFactory(JSON.parse(JSON.stringify(encodeFactory(f))))).toEqual(f);
  });
  it('只接受 1–16 个无重复合法注册 ID 的密集有序表，拒绝批次子请求畸形表', () => {
    const {d}=fixture();
    for (const itemOrder of [[],{},null,undefined,false,[0],['ABC:id'],[iron,iron],['a:'+'x'.repeat(255)],
      Array(2),Object.assign([iron],{bad:true}),Array.from({length:17}, (_,i)=>'a:b'+i)]) {
      const distribution={...d,itemOrder};
      expect(distributionError(distribution)).toContain('itemOrder');
      expect(()=>compactRequest({type:'BatchRequest',requests:[{type:'DistributionEdit',distributionId:'d',distribution}]})).toThrow(/itemOrder/);
    }
    const {f}=fixture(64,16);
    f.groups.src!.slots=Array.from({length:63000},(_,i)=>({periphId:'source',slot:i+1}));
    const doc=encodeFactory(f);
    expect(doc.factory.groups.src!.ranges).toEqual([['source',1,63000]]);
    expect(decodeFactory(doc).distributions).toEqual(f.distributions);
  });
  it('预检与全量校验都拒绝缺项、多项、混用、禁用项保留冲突、启用项均衡缺补货', () => {
    for (const change of ['omit','missing','extra','mixed','legacy','reserve','balance','priority']) {
      const {f,d}=fixture();
      const p=f.pipes.p1!;
      switch (change) {
        case 'omit': delete d.itemOrder; break;
        case 'missing': d.itemOrder=[coal]; break;
        case 'extra': d.itemOrder=[coal,iron,'m:extra']; break;
        case 'mixed': delete p.itemRules; break;
        case 'legacy': delete p.itemRules; delete f.pipes.p0!.itemRules; break;
        case 'reserve': p.itemRules![1]!.reserve++; break;
        case 'balance': d.mode='balance'; p.itemRules![1]!.enabled=true; p.enabled=false; break;
        case 'priority': p.priority=4; break;
      }
      expect(distributionIssues(f,'d',d),change).not.toEqual([]);
      expect(validateFactoryReferences(f),change).not.toEqual([]);
      expect(()=>encodeFactory(f)).toThrow();
    }
  });
  it('整批完成后才验成员规则；拒绝单端改保留、局部数组补丁或无序回执，不污染现有快照', () => {
    const {f,d}=fixture(); const before=structuredClone(f);
    const deltas=Object.values(f.pipes).map(p=>({pipes:{[p.id]:{itemRules:[p.itemRules,p.itemRules!.map(row=>({...row,reserve:7}))]}}}));
    expect(()=>applyDiffs(f,[deltas[0]])).toThrow(/reserve/);
    expect(()=>applyDiffs(f,[{pipes:{p0:{itemRules:{_t:'a',0:{limit:[0,2]}}}}}])).toThrow(/itemRules/);
    expect(()=>applyDiffs(f,[{distributions:{d:{itemOrder:{_t:'a'}}}}])).toThrow();
    const updated=applyDiffs(f,[...deltas,{distributions:{d:[0,{...d,itemOrder:[coal,iron]}]}}]);
    expect(updated.pipes.p0!.itemRules![0]!.reserve).toBe(7);
    expect(updated.distributions!.d!.itemOrder).toEqual([coal,iron]);
    expect(f).toEqual(before);
  });
  it('拆机还原整组，删管缩组或自动解散时保留幸存管规则', () => {
    const {f,d}=fixture(3);
    const batch=buildMachineDetach(f,'targets','t0',{x:0,y:0});
    expect(batch.requests.at(-1)).toMatchObject({type:'DistributionAdd',distribution:d});
    expect(batch.requests.find(q=>q.type==='PipeAdd')).toMatchObject({pipe:f.pipes.p0});
    const shrunk=applyDiffs(f,[{pipes:{p0:[0,0,0]},distributions:{d:[0,{...d,members:d.members.slice(1)}]}}]);
    const dissolved=applyDiffs(shrunk,[{pipes:{p1:[0,0,0]},distributions:{d:[0,0,0]}}]);
    expect(dissolved.distributions).toEqual({});
    expect(dissolved.pipes.p2).toEqual(f.pipes.p2);
  });
});

describe('M8.3 第二轮能力及监控', () => {
  it('握手、重连和成功快照均要求四个整数能力；组变动及隐式级联均需写保护', () => {
    expect(LOGISTICS_CAPABILITIES).toEqual({stockPolicy:1,distributionPolicy:1,itemRules:1,itemDistribution:1});
    for (const key of Object.keys(LOGISTICS_CAPABILITIES)) for (const value of [undefined,'1',true,0,2])
      expect(supportsLogistics({...LOGISTICS_CAPABILITIES,[key]:value})).toBe(false);
    for (const type of ['SessionCreate','SessionJoin','SessionRejoin','FactoryGet']) {
      expect(requiresLogistics({type})).toBe(true);
      expect(requiresLogistics({type:'ConfirmationResponse',respondingTo:type,ok:true})).toBe(true);
      expect(requiresLogistics({type:'ConfirmationResponse',respondingTo:type,ok:false})).toBe(false);
    }
    for (const type of ['DistributionEdit','DistributionDel','PipeDel','GroupDel','MachineDel','PipeEdit','BatchRequest'])
      expect(writesPolicy({type})).toBe(true);
    expect(writesPolicy({type:'MonitorGet'})).toBe(false);
  });
  const query:MonitorGetRequest={type:'MonitorGet',reqId:'r',manual:false,groupIds:[],itemDistributionId:'d'};
  const detail={...query,distributionItemId:iron};
  it('组、组物品与单管三种按需查询互斥', () => {
    for (const request of [query,detail,{type:'MonitorGet',itemPipeId:'p0'}])
      expect(compactRequest({...request})).toEqual({...request,v:2});
    for (const extra of [{itemPipeId:'p0'}, {itemDistributionId:undefined}, {itemDistributionId:null}, {itemDistributionId:''},
      {itemDistributionId:'组'.repeat(171)}, {distributionItemId:1}, {distributionItemId:'m:IRON'}, {distributionItemId:null}])
      expect(()=>compactRequest({...query,...extra})).toThrow();
    expect(()=>compactRequest({type:'MonitorGet',distributionItemId:iron})).toThrow();
  });
  it('使用匹配的监控请求，不为错误组序的合法增量发布成功回执', () => {
    const sent: Record<string,unknown>[] = [];
    class Socket extends EventTarget {
      static OPEN = 1;
      readyState = 1;
      send(msg: string) { sent.push(JSON.parse(msg)); }
      close() { this.readyState=3; }
      deliver(msg: object) {
        const last=sent.at(-1)!;
        act(()=>{ this.dispatchEvent(new MessageEvent('message',{data:JSON.stringify({v:2,reqId:last.reqId,
          type:'ConfirmationResponse',respondingTo:last.type,ok:true,...LOGISTICS_CAPABILITIES,...msg})})); });
      }
    }
    let socket: Socket;
    vi.useFakeTimers();
    vi.stubGlobal('WebSocket', class extends Socket { constructor(){super();socket=this;} });
    const {result,unmount}=renderHook(()=>useSigilsConnection());
    try {
      act(()=>{ result.current.connect('ABCD'); vi.advanceTimersByTime(0); });
      act(()=>{ socket.dispatchEvent(new Event('open')); });
      const {f,d}=fixture();
      socket!.deliver({});
      expect(()=>result.current.sendRequest({type:'DistributionDel',distributionId:'d'})).toThrow(/协商/);
      socket!.deliver({factory:encodeFactory(f).factory});
      const receive=vi.fn();
      expect(result.current.queryMonitor([],false,receive,'p0','d')).toBe(false);
      expect(result.current.queryMonitor([],false,receive,undefined,'d',iron)).toBe(true);
      expect(sent.at(-1)).toMatchObject({type:'MonitorGet',itemDistributionId:'d',distributionItemId:iron});
      socket!.deliver({type:'MonitorSample',distributionDetails:{distributionId:'d',sampledAtMs:1,rows:[]}});
      expect(receive).toHaveBeenCalledWith(expect.objectContaining({ok:false}));
      expect(result.current.pendingCount).toBe(0);
      expect(result.current.stale).toBe(false);
      const distribution={...d,enabled:false};
      act(()=>{result.current.sendRequest({type:'DistributionEdit',distributionId:'d',distribution});});
      socket!.deliver({diff:[{distributions:{d:[0,{...distribution,itemOrder:[coal,iron]}]}}]});
      expect(result.current.lastResult?.ok).toBe(false);
      expect(result.current.error).toContain('itemOrder');
      expect(result.current.stale).toBe(true);
      expect(result.current.factory?.distributions?.d).toEqual(d);
    } finally { unmount(); vi.unstubAllGlobals(); vi.useRealTimers(); }
  });
  it('组摘要不带成员，下钻仅返回所选物品和最多 64 个成员，校验行与组 ID', () => {
    const counts={total:12,recent5:1,recent60:8};
    const row={...counts,itemId:iron,state:'waiting',available:1};
    const sample:MonitorSample={type:'MonitorSample',ok:true,reqId:'r',distributionDetails:{distributionId:'d',sampledAtMs:10,rows:[row]}};
    const data=sample.distributionDetails!;
    const members=Array.from({length:64},(_,i)=>({...counts,pipeId:'p'+i,itemId:iron,reason:['paused','groupLimit','remainder','waiting'][i%4]!,
      checks:[{index:1,result:'unknown' as const}]}));
    expect(validDistributionDetails(data,query)).toBe(true);
    expect(validDistributionDetails(data,detail)).toBe(false);
    const full={...data,rows:[{...row,members}]};
    expect(validDistributionDetails(full,detail)).toBe(true);
    expect(validDistributionDetails(full,query)).toBe(false);
    expect(validDistributionDetails(full,{...detail,distributionItemId:coal})).toBe(false);
    expect(validDistributionDetails(full,{...detail,itemDistributionId:'other'})).toBe(false);
    for (const rows of [[row,row],Array.from({length:17},(_,i)=>({...row,itemId:'a:b'+i})),[{...row,available:65}],[{...row,state:'groupLimit'}]])
      expect(validDistributionDetails({...data,rows},query)).toBe(false);
    for (const invalid of [[...members,{...members[0],pipeId:'p64'}],[members[0],members[0]],[{...members[0],itemId:coal}]])
      expect(validDistributionDetails({...data,rows:[{...row,members:invalid}]},detail)).toBe(false);
  });
});
