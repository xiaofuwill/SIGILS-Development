import {expect,it} from 'vitest';
import {parseMonitor} from '../apps/web/src/monitor';
import type {Factory} from '../packages/factory-model/src';

it('accepts only current, ordered distribution histories with valid counters',()=>{
  const members=['a','b'].map(pipeId=>({pipeId,weight:1}));
  const factory:Factory={pipes:{},groups:{},machines:{},available:{},missing:{},distributions:{d:{members,
    mode:'equal',enabled:true,name:'Iron',limit:10,intervalTicks:0}}};
  const sample={state:'moving',total:8,recent5:1,recent60:3};
  const row={enabled:true,available:2,...sample,total:16,recent5:2,recent60:6,
    members:members.map(({pipeId})=>({pipeId,...sample}))};
  const parse=(d:unknown)=>parseMonitor({type:'MonitorSample',ok:true,distributions:{d,old:row}},[],factory).distributions;
  expect(parse(row)).toEqual({d:row});
  for(const patch of [{available:3},{members:[...row.members].reverse()},{recent5:9},{enabled:false},{total:NaN}])
    expect(parse({...row,...patch})).toEqual({});
});
