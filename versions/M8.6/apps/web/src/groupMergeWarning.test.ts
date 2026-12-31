import {expect,it} from 'vitest';
import type {Factory} from '../../../packages/factory-model/src/index';
import {deletionWarning} from './groupMergeWarning';

function factory():Factory{
  return {machines:{m:{id:'m',groups:['a','b']}},groups:{
    a:{id:'a',slots:[{periphId:'p',slot:1}]},b:{id:'b',slots:[{periphId:'p',slot:2},{periphId:'k',slot:1}]}},
    pipes:{x:{id:'x',from:'a',to:'b',enabled:false},y:{id:'y',from:'c',to:'b'},z:{id:'z',from:'c',to:'d'},w:{id:'w',from:'c',to:'e'}},
    distributions:{g:{name:'物流',enabled:true,mode:'weighted',limit:0,intervalTicks:0,members:['y','z','w'].map(pipeId=>({pipeId,weight:1}))}},missing:{},available:{}};
}
const names=new Map([['a','原料仓'],['b','工作台']]);
it('机器内部管道计一次，入站和禁用也计入，组保留两条成员',()=>{
  const result=deletionWarning(factory(),'machine-delete','m',names)!;
  expect(result.title).toContain('2 条管道');expect(result.details).toHaveLength(3);
  expect(result.details[0]).toContain('已停用 · 原料仓 → 工作台');expect(result.details[2]).toContain('剩余 2 条');
});
it('移除外设时混用其他外设的容器仍保留',()=>{
  const result=deletionWarning(factory(),'peripheral-delete','p',names)!;
  expect(result.details).toHaveLength(1);expect(result.summary).toContain('1 个容器');
  expect(deletionWarning(factory(),'peripheral-delete','k',names)).toBeNull();
});
it('少于两条时明确分配组会解散，未关联不打断',()=>{
  const f=factory();f.distributions!.g!.members.pop();
  expect(deletionWarning(f,'group-delete','b',names)!.details.at(-1)).toContain('剩余管道不会删除');
  expect(deletionWarning(f,'group-delete','unused',names)).toBeNull();
});
