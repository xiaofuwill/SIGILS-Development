import { describe, expect, it } from 'vitest';
import {
  DISTRIBUTION_MODES, EMPTY_FACTORY, distributionError, isDistributionId,
  validateFactoryShape, validateFactoryReferences, type Distribution, type Factory,
} from '../packages/factory-model/src/index';
import { encodeFactory, decodeFactory } from '../packages/factory-model/src/slotCodec';
import { compactRequest } from '../packages/protocol/src/compact';
import { distributionRequestError, type FactoryUpdateRequest } from '../packages/protocol/src/index';
import { classifyRequest } from '../apps/web/src/websocket/syncGuard';
import { applyDiffs } from '../apps/web/src/websocket/useSigilsConnection';
import { buildMachineDetach } from '../apps/web/src/machineDetach';
import { cloneFactory, reconcileMachineMerge } from '../apps/web/src/mergeReconcile';

function group(count = 2): Distribution {
  return { name: '铁锭', mode: 'weighted', enabled: true, limit: 0, intervalTicks: 0,
    members: Array.from({length: count}, (_, i) => ({pipeId: 'p' + i, weight: i + 1})) };
}
function factory(count = 2): Factory {
  const f = structuredClone(EMPTY_FACTORY);
  f.distributions = { d: group(count) };
  f.machines.source = {id: 'source', groups: ['s']};
  f.groups.s = {id: 's', slots: [{periphId:'s', slot:1}]};
  f.machines.targets = {id: 'targets', groups: []};
  for (const {pipeId} of f.distributions.d!.members) {
    const id = 'to-' + pipeId;
    f.machines.targets.groups.push(id);
    f.groups[id] = {id, slots:[{periphId:id, slot:1}]};
    f.pipes[pipeId] = {id:pipeId, from:'s', to:id, filter:pipeId};
  }
  return f;
}

describe('M8.2 distribution contract', () => {
  it('accepts only complete records, no duplicate ID, no runtime fields', () => {
    for (const mode of DISTRIBUTION_MODES) expect(distributionError({...group(),mode})).toBeNull();
    for (const key of Object.keys(group())) {
      const value: Record<string,unknown> = {...group()};
      delete value[key];
      expect(distributionError(value)).not.toBeNull();
    }
    for (const fields of [{id:'d'}, {cursor:1}, {mode:'spread'}, {enabled:1}, {name:''}, {name:'铁'.repeat(25)}, {name:'🌍'},
      {members:{}}, {members:[null,null]}, {members:[{pipeId:'a',weight:1},{pipeId:'a',weight:1}]},
      {members:[{pipeId:'a',weight:1},{pipeId:'b',weight:1,credit:0}]}])
      expect(distributionError({...group(),...fields})).not.toBeNull();
    for (const id of ['',null,'_t','__proto__','constructor','prototype']) expect(isDistributionId(id)).toBe(false);
    for (const distributions of [[], null, true, {d:null}, {d:group(1)}, {d:group(65)}, {_t:group()}])
      expect(validateFactoryShape({...EMPTY_FACTORY, distributions})).not.toEqual([]);
  });
  it('checks integer bounds, including every member even outside weighted mode', () => {
    for (const [key,max] of [['intervalTicks',72000],['limit',2147483647]] as const) {
      expect(distributionError({...group(64),[key]:max})).toBeNull();
      for (const n of [-1,1.1,'1',null,max+1,NaN]) expect(distributionError({...group(),[key]:n})).not.toBeNull();
    }
    for (const weight of [undefined,'1',0,10001,0.5,1,10000]) {
      const d = group(); d.mode = 'overflow';
      const members = [d.members[0], {pipeId:'p1',weight}];
      expect(distributionError({...d,members}) === null).toBe(weight === 1 || weight === 10000);
    }
  });
  it('validates final references, unique ownership, shared stock and ordinary endpoints', () => {
    const f = factory();
    Object.assign(f.pipes.p1!, {priority:0, reserve:0, stockItem:'', enabled:false});
    expect(validateFactoryReferences(f)).toEqual([]);
    for (const fields of [{priority:1},{from:'to-p0'},{to:'to-p0'},{to:'s'},{to:'absent'}, {stockItem:'a:b'}]) {
      const bad = structuredClone(f); Object.assign(bad.pipes.p1!, fields);
      expect(validateFactoryReferences(bad).some(i=>i.path.startsWith('distributions.d.'))).toBe(true);
      expect(()=>encodeFactory(bad)).toThrow();
    }
    for (const id of ['s','to-p0']) for (const unsupported of [{fluid:true},{slots:[]},{slots:[{periphId:'create:re_packager_1',slot:1}]}]) {
      const bad = structuredClone(f); Object.assign(bad.groups[id]!,unsupported);
      expect(validateFactoryReferences(bad)).not.toEqual([]);
    }
    expect(validateFactoryReferences({...f,distributions:{d:group(), other:group()}})).not.toEqual([]);
    delete f.pipes.p1;
    expect(validateFactoryReferences(f)[0]?.message).toContain('p1');
  });
  it('requires active refill on each balance pipe but allows distinct targets and filters', () => {
    const f = factory(); f.distributions!.d!.mode = 'balance';
    for (const p of Object.values(f.pipes)) Object.assign(p,{stockItem:'a:b',reserve:7});
    Object.assign(f.pipes.p0!,{refillBelow:10, refillTo:20});
    expect(validateFactoryReferences(f)).not.toEqual([]);
    Object.assign(f.pipes.p1!,{refillBelow:4, refillTo:10});
    expect(validateFactoryReferences(f)).toEqual([]);
    f.pipes.p1!.reserve = 8;
    expect(validateFactoryReferences(f)).not.toEqual([]);
  });
  it('routes complete single and batch writes and refuses partial/unknown payloads', () => {
    const base = {reqId:'r', distributionId:'dist:iron'};
    const requests: FactoryUpdateRequest[] = [
      {...base,type:'DistributionAdd',distribution:group()},
      {...base,type:'DistributionEdit',distribution:{...group(),enabled:false}},
      {...base,type:'DistributionDel'},
    ];
    for (const request of requests) {
      expect(classifyRequest(request)).toBe('mutation');
      expect(compactRequest({...request})).toEqual({...request,v:2});
    }
    expect(compactRequest({type:'BatchRequest',requests})).toEqual({v:2,type:'BatchRequest',requests});
    for (const bad of [{...requests[0],distributionId:''},{...requests[1],distribution:{enabled:false}},
      {...requests[1],edits:{}},{...requests[2],distribution:group()},{...requests[2],reqId:false}]) {
      expect(distributionRequestError(bad)).not.toBeNull();
      expect(()=>compactRequest({type:'BatchRequest',requests:[requests[0],bad]})).toThrow();
    }
  });
});

describe('V2 distribution snapshots and authoritative deltas', () => {
  it('round trips 64 ordered members and a 63,000-slot source without expanding the wire payload', () => {
    const f = factory(64);
    f.groups.s!.slots = Array.from({length:63000}, (_,i)=>({periphId:'s',slot:i+1}));
    const doc = encodeFactory(f);
    expect(doc.factory.groups.s!.ranges).toEqual([['s',1,63000]]);
    expect(decodeFactory(JSON.parse(JSON.stringify(doc))).distributions).toEqual(f.distributions);
    expect(()=>decodeFactory({...doc,factory:{...doc.factory,distributions:[]}})).toThrow();
  });
  it('uses whole-record deltas for create, replace, delete and preserves ungrouped pipes', () => {
    const f = factory(); delete f.distributions;
    const added = applyDiffs(f,[{distributions:{d:[group()]}}]);
    const d = {...group(),enabled:false,members:group().members.reverse()};
    const edited = applyDiffs(added,[{distributions:{d:[0,d]}}]);
    expect(added.distributions).toEqual({d:group()});
    expect(edited.distributions).toEqual({d});
    expect(applyDiffs(edited,[{distributions:{d:[0,0,0]}}])).toEqual({...f,distributions:{}});
    expect(f.distributions).toBeUndefined();
  });
  it('validates only the final graph; malformed or dangling deltas leave the previous snapshot intact', () => {
    const f = factory(), original = structuredClone(f);
    const first = {pipes:{p0:{priority:[5]}}};
    expect(applyDiffs(f,[first,{pipes:{p1:{priority:[5]}}}]).pipes.p0!.priority).toBe(5);
    for (const change of [first,{pipes:{p0:[0,0,0]}},{distributions:{d:[0,group(1)]}},
      {distributions:{d:{enabled:[true,false]}}},{distributions:{_t:'a'}},{distributions:{constructor:[group()]}}])
      expect(()=>applyDiffs(f,[change])).toThrow();
    expect(f).toEqual(original);
  });
  it('replays policies around cascaded pipe recreation, preserving the placement contract', () => {
    const f = factory();
    const {requests} = buildMachineDetach(f,'targets','to-p0',{x:0,y:0});
    expect(requests.map(q=>q.type)).toEqual(['MachineAdd','DistributionDel','GroupDel','GroupAdd','PipeAdd','DistributionAdd']);
    expect(requests.at(-1)).toMatchObject({distributionId:'d',distribution:group()});
    expect(new Set(requests.map(r=>r.reqId)).size).toBe(requests.length);
  });
  it('does not classify a changed policy as a verified machine merge', () => {
    const f = factory(), moved = cloneFactory(f);
    moved.machines.targets!.groups.push('s'); delete moved.machines.source;
    const request = {sourceMachineId:'source',targetMachineId:'targets'};
    expect(reconcileMachineMerge(f, request, moved).outcome).toBe('success');
    moved.distributions!.d!.enabled = false;
    expect(f.distributions!.d!.enabled).toBe(true);
    expect(reconcileMachineMerge(f, request, moved).outcome).toBe('unresolved');
  });
});
