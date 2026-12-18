import {describe,expect,it} from 'vitest';
import {EMPTY_FACTORY, type Factory} from '../packages/factory-model/src';
import {applyDiffs} from '../apps/web/src/websocket/useSigilsConnection';

function fixture():Factory {
  const factory=structuredClone(EMPTY_FACTORY);
  factory.machines.m={id:'m',groups:['g'],x:3};
  factory.groups.g={id:'g',slots:[{periphId:'p',slot:1}]};
  return factory;
}
describe('layout acknowledgements',()=>{
  it('reuses slot data while applying ordered machine and container moves immutably',()=>{
    const f=fixture();
    const moved=applyDiffs(f,[{machines:{m:{x:[3,20],y:[-20]}}},{groups:{g:{x:[40]}}},{machines:{m:{x:[20,0]}}}]);
    expect(moved.groups.g!.slots).toBe(f.groups.g!.slots);
    expect(moved.machines.m).toMatchObject({x:0,y:-20});
    expect(moved.groups.g!.x).toBe(40);
    expect(f).toEqual(fixture());
  });
  it('falls back for mixed changes and rejects invalid fields without partial publication',()=>{
    const f=fixture();
    const move={machines:{m:{x:[3,20]}}};
    const named=applyDiffs(f,[move,{groups:{g:{nickname:['new']}}}]);
    expect(named.groups.g!.nickname).toBe('new');
    expect(named.machines.m!.x).toBe(20);
    expect(()=>applyDiffs(f,[move,{groups:{g:{y:['bad']}}}])).toThrow();
    expect(()=>applyDiffs(f,[move,{groups:{g:{ranges:[[['p',1,1]], [['p',0,3]]]}}}])).toThrow();
    expect(f).toEqual(fixture());
  });
});
