import {useCallback, useEffect, useRef, useState} from 'react';
import type {Factory} from '../../../packages/factory-model/src/index';
import type {useSigilsConnection} from './websocket/useSigilsConnection';

const pipeStates=['moving','idle','empty','blocked','filtered','satisfied','reserved','waiting','missing','disabled','error'] as const;
const stockStates=['ok','missing','unavailable','manual'] as const;
export type PipeSample={state:typeof pipeStates[number];unit:'item'|'fluid'|'package';total:number;last:number;ageMs:number;recent5:number;recent60:number};
export type StockSample={fluid?:boolean;total?:number;capacity?:number;manual?:boolean;state:typeof stockStates[number];items:Array<{name:string;count:number}>;other:number};
const groupStates=[...pipeStates,'paused','unavailable'] as const;
type MemberSample={pipeId:string;state:typeof groupStates[number];total:number;recent5:number;recent60:number};
export type DistributionSample=Omit<MemberSample,'pipeId'> & {enabled:boolean;available:number;members:MemberSample[]};
type View={groups:Record<string,StockSample>;pipes:Record<string,PipeSample>;distributions:Record<string,DistributionSample>};
type Connection=Pick<ReturnType<typeof useSigilsConnection>,'queryMonitor'|'status'|'sessionCode'|'stale'>;
const empty:View={groups:{},pipes:{},distributions:{}};
function counts(x:Record<string,unknown>){
  const {total,recent5,recent60}=x;
  return groupStates.some(s=>s===x.state) && number(total)&&number(recent5)&&number(recent60)
    && [total,recent5,recent60].every(Number.isSafeInteger) && recent5<=recent60 && recent60<=total;
}
function isDistributionSample(x:unknown, members:{pipeId:string}[]):x is DistributionSample {
  if(!map(x)||!counts(x)||typeof x.enabled!=='boolean'||!number(x.available)||!Number.isInteger(x.available)
      ||x.available>members.length||!Array.isArray(x.members)||x.members.length!==members.length)return false;
  return x.members.every((m:unknown,i:number)=>map(m)&&counts(m)&&m.pipeId===members[i]?.pipeId);
}
function map(x:unknown): x is Record<string,unknown> {return x!==null && typeof x==='object' && !Array.isArray(x);}
function number(x:unknown): x is number {return typeof x==='number' && Number.isFinite(x) && x>=0;}
function isPipe(x:unknown):x is PipeSample {
  return map(x) && pipeStates.some(s=>s===x.state) && ['item','fluid','package'].some(s=>s===x.unit)
    && (x.ageMs===-1||number(x.ageMs)) && [x.total,x.last,x.recent5,x.recent60].every(number);
}
function stock(x:unknown):StockSample|undefined {
  if(!map(x)||!stockStates.some(s=>s===x.state)||!number(x.other))return;
  // CC encodes the empty Lua table as {} rather than [].
  const items=map(x.items)&&Object.keys(x.items).length===0?[]:x.items;
  if(Array.isArray(items)&&items.length<=3&&items.every(i=>map(i)&&typeof i.name==='string'&&number(i.count)))
  {
    const row:StockSample={state:x.state as StockSample['state'],items,other:x.other};
    if(x.fluid===true){
      const sum=row.items.reduce((n,item)=>n+item.count,0);
      if(!number(x.total)||!Number.isSafeInteger(x.total)||x.total<sum||(!row.other&&x.total!==sum))return;
      row.fluid=true;row.total=x.total;
      if(number(x.capacity)&&Number.isSafeInteger(x.capacity)&&x.capacity>0&&x.capacity>=x.total)row.capacity=x.capacity;
    }
    return row;
  }
}
export function parseMonitor(raw:Record<string,unknown>, ids:string[], factory:Factory):View {
  const groups:View['groups']=Object.create(null),pipes:View['pipes']=Object.create(null);
  const distributions:View['distributions']=Object.create(null);
  if(raw.ok===true && raw.type==='MonitorSample') {
    if(map(raw.distributions))for(const [id,g] of Object.entries(factory.distributions??{})) {
      const row=raw.distributions[id];
      if(isDistributionSample(row,g.members)&&row.enabled===g.enabled)distributions[id]=row;
    }
    if(map(raw.pipes))for(const [id,p] of Object.entries(raw.pipes))if(Object.prototype.hasOwnProperty.call(factory.pipes,id)&&isPipe(p))pipes[id]=p;
    if(map(raw.groups))for(const id of ids){const item=stock(raw.groups[id]);if(item&&Object.prototype.hasOwnProperty.call(factory.groups,id))groups[id]=item;}
  }
  return {pipes,groups,distributions};
}

export function useMonitor({queryMonitor,status,sessionCode,stale}:Connection,groupIds:string[],factory:Factory|null|undefined) {
  const [view,setView]=useState<View>(empty);
  const manual=useRef<string[]>([]);
  const refresh=useCallback((id:string)=>{if (!manual.current.includes(id))manual.current.push(id);},[]);
  const scope=JSON.stringify([...new Set(groupIds)].sort());
  const visible=useRef<string[]>([]);
  useEffect(()=>{
    visible.current=JSON.parse(scope) as string[];
    const allowed=new Set(visible.current);
    manual.current=manual.current.filter(id=>allowed.has(id));
    setView(v=>({...v,groups:Object.fromEntries(Object.entries(v.groups).filter(([id])=>allowed.has(id)))}));
  },[scope]);
  const live=status==='connected'&&!stale&&!!factory;
  useEffect(()=>{
    setView(empty);
    manual.current=[];
    if(!live||!factory)return;
    let cursor=0,busyUntil=0,expires=0,active=true,serial=0;
    const tick=()=>{
      const now=Date.now();
      if(document.hidden){setView(empty);serial++;busyUntil=0;return;}
      if(expires&&now>=expires){setView(empty);expires=0;}
      if(now<busyUntil)return;
      const all=visible.current;
      const single=manual.current[0];
      const ids=single?[single]:Array.from({length:Math.min(8,all.length)},(_,i)=>all[(cursor+i)%all.length]!);
      const current=++serial;
      busyUntil=now+8000;
      const sent=queryMonitor(ids,!!single,raw=>{
        if(!active||serial!==current||Date.now()>=busyUntil)return;
        busyUntil=0;
        const result=parseMonitor(raw,ids,factory);
        if(raw.ok!==true){setView(empty);return;}
        expires=Date.now()+4500;
        setView(prev=>{
          const groups={...prev.groups};
          for(const id of ids){
            if(!visible.current.includes(id))continue;
            const row=result.groups[id];
            // Automatic polls never replace an explicit large-vault read with a prompt.
            if(!single&&row?.state==='manual'&&groups[id]?.state==='ok')continue;
            if(row)groups[id]=single?{...row,manual:true}:row;else delete groups[id];
          }
          return {groups,pipes:result.pipes,distributions:result.distributions};
        });
      });
      if(!sent)busyUntil=0;
      else if(single)manual.current.shift();
      else cursor=all.length?(cursor+ids.length)%all.length:0;
    };
    const timer=window.setInterval(tick,1100);
    return ()=>{active=false;window.clearInterval(timer);};
  },[live,queryMonitor,sessionCode,factory]);
  return {...(live?view:empty),refresh};
}
