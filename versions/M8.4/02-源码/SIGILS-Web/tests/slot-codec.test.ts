import {describe,it,expect} from 'vitest';
import {encodeFactory,decodeFactory,encodeSlots,decodeSlots} from '../packages/factory-model/src/slotCodec';
import {EMPTY_FACTORY,type Factory} from '../packages/factory-model/src/index';
const series = (n:number,periphId='仓') => Array.from({length:n},(_,i)=>({periphId,slot:i+1}));
function sample(n:number,size:number):Factory {
  const f = structuredClone(EMPTY_FACTORY);
  for (let i=0;i<n;i++) {
    const id = 'vault_'+i;
    f.machines[id]={id,groups:[id]}; f.groups[id]={id,slots:series(size,id)};
  }
  if(n>1) f.pipes.p={id:'p',from:'vault_0',to:'vault_1',priority:-100,enabled:false,filter:'!&铁 | #abc',limit:72};
  return f;
}
describe('ordered ranges V2',()=>{
  it.each([1,63,64,1620,10000,65536])('contiguous %i',n=>{
    const s=series(n); expect(encodeSlots(s).runs).toEqual([['仓',1,n]]);
    expect(decodeSlots(encodeSlots(s))).toEqual(s);
  });
  it('retains holes, reversed segments, fluid pin and custom per-slot data',()=>{
    const s=[...series(1620).filter(s=>s.slot%2),...series(20,'b').reverse(),{periphId:'tank'}, {periphId:'c',slot:1,filter:'a'}, {periphId:'c',slot:2}];
    expect(decodeSlots(encodeSlots(s))).toEqual(s);
  });
  it.each([[10,1620],[2,10000]])('scale %i x %i',(n,size)=>{
    const f=sample(n,size); const doc=JSON.stringify(encodeFactory(f));
    expect(doc.length).toBeLessThan(2048); expect(decodeFactory(JSON.parse(doc))).toEqual(f);
  });
  it('rejects legacy, collisions, negative, huge or ill-typed ranges before allocation',()=>{
    expect(()=>decodeFactory(EMPTY_FACTORY)).toThrow();
    for(const run of [['x',3,2],['x',0,1],['x',1,65537],['x',1,1.2],['x',1],['x',1,2147483647],['x',1,1,2],{raw:{}}]) expect(()=>decodeSlots({runs:[run]})).toThrow();
    const f=sample(2,1); f.groups.vault_1!.slots=f.groups.vault_0!.slots;
    expect(()=>encodeFactory(f)).toThrow();
    expect(()=>decodeSlots({runs:[['a',1,10]]},{left:9})).toThrow();
  });
});
