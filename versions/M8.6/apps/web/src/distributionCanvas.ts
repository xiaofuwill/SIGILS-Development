import type { Distribution, Factory } from '../../../packages/factory-model/src/index';
import type { BatchRequest } from '../../../packages/protocol/src/index';
import type { StockSample } from './monitor';

// The router, hit testing and the one-line SVG label share this extra width.
export const COMPACT_GROUP_WIDTH = 36;
export type Membership = { id:string; group:Distribution; index:number; sum:number };
export function membershipIndex(factory:Factory) {
  const map=new Map<string,Membership>();
  for(const [id,group] of Object.entries(factory.distributions??{})) {
    const sum=group.members.reduce((n,m)=>n+m.weight,0);
    group.members.forEach(({pipeId},index)=>map.set(pipeId,{id,group,index,sum}));
  }
  return map;
}
export function shortTag({group:g,index:i,sum}:Membership, pipe:Factory['pipes'][string], stock?:StockSample) {
  if (g.itemOrder) return ({weighted:'比例', equal:'平均', roundRobin:'轮询', overflow:'溢出', balance:'均衡'})[g.mode]+' · '+g.itemOrder.length+' 种';
  switch(g.mode){
    case 'weighted': return '比例 '+g.members[i]!.weight+'/'+sum;
    case 'equal': return '平均 1/'+g.members.length;
    case 'roundRobin': return '轮询 '+(i+1)+'/'+g.members.length;
    case 'overflow': return '溢出 #'+(i+1);
    case 'balance': {
      if(!pipe.refillTo||stock?.state!=='ok'||stock.manual)return '均衡 · 未知';
      const n=stock.items.find(item=>item.name===pipe.stockItem)?.count;
      if(n===undefined&&stock.other)return '均衡 · 未知';
      return '均衡 '+Math.round(100*(n??0)/pipe.refillTo)+'%';
    }
  }
}
export function newDistribution(factory:Factory,ids:string[]):Distribution {
  const names=new Set(Object.values(factory.distributions??{}).map(d=>d.name));
  let n=1;
  const name=()=> '分配组 '+String(n).padStart(2,'0');
  while(names.has(name()))n++;
  const itemOrder=ids.length ? factory.pipes[ids[0]!]?.itemRules?.map(row=>row.itemId) : undefined;
  return {...(itemOrder ? { itemOrder } : {}),name:name(),mode:'equal',enabled:true,limit:0,intervalTicks:0,members:ids.map(pipeId=>({pipeId,weight:1}))};
}
export function enabledBatch(factory:Factory,ids:string[],enabled:boolean):BatchRequest {
  const requests:BatchRequest['requests']=[];
  for(const pipeId of new Set(ids)){
    const pipe=factory.pipes[pipeId];
    if(!pipe)throw new Error('管道已变化，请重新选择。');
    if((pipe.enabled!==false)!==enabled)requests.push({type:'PipeEdit',reqId:crypto.randomUUID(),pipeId,edits:{enabled}});
  }
  if(!requests.length)throw new Error('所选管道已全部'+(enabled?'启用':'禁用')+'。');
  return {type:'BatchRequest',reqId:crypto.randomUUID(),requests};
}
// Only the saved configuration is compared. Object key order may change after a full snapshot.
export function configKey(d?:Distribution){
  return d && JSON.stringify([d.name,d.enabled,d.mode,d.limit,d.intervalTicks,d.itemOrder,d.members.map(m=>[m.pipeId,m.weight])]);
}
