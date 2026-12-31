import { describe,expect,it } from 'vitest';
import type {Factory} from '../../../packages/factory-model/src/index';
import { configKey, enabledBatch, membershipIndex, newDistribution, shortTag } from './distributionCanvas';
import { searchIndex } from './navigation';
import { factoryToFlow } from './factoryToFlow';
function fixture(){
  const f:Factory={machines:{},pipes:{a:{id:'a',from:'S',to:'A'},b:{id:'b',from:'S',to:'B',enabled:false}},groups:{},missing:{},available:{},distributions:{}};
  f.distributions!.g=newDistribution(f,['b','a']);
  return f;
}
describe('分配画布',()=>{
  it('点选顺序、组检索与唯一默认名',()=>{
    const f=fixture(),d=newDistribution(f,['a','b']);
    expect(d.name).toBe('分配组 02');expect(d.members.map(m=>m.pipeId)).toEqual(['a','b']);
    expect(searchIndex(f).find(h=>h.kind==='分配组')?.id).toBe('g');
    expect(membershipIndex(f).get('b')?.index).toBe(0);
  });
  it('批量启停只提交独立开关差异，不修改工厂',()=>{
    const f=fixture();const before=JSON.stringify(f);
    const batch=enabledBatch(f,['a','b','b'],true);
    expect(batch.requests).toEqual([{type:'PipeEdit',pipeId:'b',edits:{enabled:true},reqId:expect.any(String)}]);
    expect(JSON.stringify(f)).toBe(before);expect(()=>enabledBatch(f,['a','bad'],false)).toThrow();
  });
  it('只为成员加高标签，组暂停不覆写单管',()=>{
    const f=fixture();f.distributions!.g!.enabled=false;
    const normal=factoryToFlow({...f,distributions:{}}).edges[0]!;
    const paused=factoryToFlow(f).edges[0]!;
    expect(paused.data!.size.height-normal.data!.size.height).toBe(21);
    expect(paused.className).toContain('pipe-disabled');expect(paused.data!.disabled).toBe(false);
  });
  it('比例按全体权重；均衡在库存摘要截断时不推测',()=>{
    const f=fixture();const d=f.distributions!.g!;d.mode='weighted';d.members[0]!.weight=2;
    const link=membershipIndex(f).get('b')!, pipe={...f.pipes.b!,refillTo:100,stockItem:'item:x'};
    expect(shortTag(link,pipe)).toBe('比例 2/3');d.mode='balance';
    expect(shortTag(link,pipe,{state:'ok',items:[],other:1})).toContain('未知');
    expect(shortTag(link,pipe,{state:'ok',items:[{name:'item:x',count:25}],other:1})).toBe('均衡 25%');
  });
  it('重连仅键顺序变化不丢草稿，重排成员能识别',()=>{
    const d=fixture().distributions!.g!;const key=configKey(d);
    expect(configKey({...d,members:d.members.map(({weight,pipeId})=>({weight,pipeId}))})).toBe(key);
    expect(configKey({...d,members:[...d.members].reverse()})).not.toBe(key);
  });
});
