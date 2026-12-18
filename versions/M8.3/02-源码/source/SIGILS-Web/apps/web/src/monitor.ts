import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import type {Factory, Pipe} from '../../../packages/factory-model/src/index';
import type {useSigilsConnection} from './websocket/useSigilsConnection';

import { ITEM_REASONS, monitorSelectorError, validDistributionDetails, type ItemDetails, type DistributionDetails,
  type MonitorSelector, PIPE_STATES as pipeStates, DISTRIBUTION_STATES as groupStates } from '../../../packages/protocol/src/index';
const stockStates=['ok','missing','unavailable','manual'] as const;
export type PipeSample={state:typeof pipeStates[number];unit:'item'|'fluid'|'package';total:number;last:number;ageMs:number;recent5:number;recent60:number};
export type StockSample={fluid?:boolean;total?:number;capacity?:number;manual?:boolean;state:typeof stockStates[number];items:Array<{name:string;count:number}>;other:number};
type MemberSample={pipeId:string;state:typeof groupStates[number];total:number;recent5:number;recent60:number};
export type DistributionSample=Omit<MemberSample,'pipeId'> & {enabled:boolean;available:number;members:MemberSample[]};
type View={itemDetails?:ItemDetails;distributionDetails?:DistributionDetails;groups:Record<string,StockSample>;pipes:Record<string,PipeSample>;distributions:Record<string,DistributionSample>};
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
function integer(x:unknown): x is number {return number(x)&&Number.isSafeInteger(x);}

// Match observations against the saved rule, never the draft or another pipe's row index.
export function matchesPipeDetail(detail:unknown, pipe:Pipe):detail is ItemDetails {
  const rules=pipe.itemRules;
  if(!rules?.length||!map(detail)||detail.pipeId!==pipe.id||!integer(detail.sampledAtMs)
    ||!Array.isArray(detail.rows)||detail.rows.length!==rules.length||rules.length>16)return false;
  return detail.rows.every((row:unknown,i:number)=>{
    const rule=rules[i]!;
    if(!map(row)||row.itemId!==rule.itemId||!ITEM_REASONS.some(reason=>reason===row.reason)
      ||!integer(row.total)||!integer(row.recent5)||!integer(row.recent60)
      ||row.recent5>row.recent60||row.recent60>row.total)return false;
    for(const key of ['source','target','available','atMs'])if(key in row&&!integer(row[key]))return false;
    return !('checks' in row)||(Array.isArray(row.checks)&&row.checks.length<=rule.conditions.length
      &&row.checks.every((check:unknown,j:number)=>map(check)&&check.index===j+1&&(!('value' in check)||integer(check.value))
        &&['true','false','unknown'].some(result=>result===check.result)));
  });
}

export function matchesGroupDetail(detail:unknown, factory:Factory, id:string, selected?:string):detail is DistributionDetails {
  const group=factory.distributions?.[id];
  const order=group?.itemOrder;
  if(!group||!order?.length||!validDistributionDetails(detail,{itemDistributionId:id,...(selected===undefined?{}:{distributionItemId:selected})}))return false;
  if(selected===undefined)return detail.rows.length===order.length&&detail.rows.every((row,i)=>
    row.itemId===order[i]&&row.available<=group.members.length);
  const members=detail.rows[0]?.members;
  return order.includes(selected)&&members?.length===group.members.length&&members.every((member,i)=>{
    const rule=factory.pipes[member.pipeId]?.itemRules?.find(r=>r.itemId===selected);
    return member.pipeId===group.members[i]?.pipeId&&!!rule&&(member.checks?.length??0)<=rule.conditions.length;
  });
}

function currentSelector(factory:Factory|null|undefined, pipe?:string, group?:string, item?:string):MonitorSelector {
  const selector:MonitorSelector={};
  if(pipe!==undefined)selector.itemPipeId=pipe;
  if(group!==undefined)selector.itemDistributionId=group;
  if(item!==undefined)selector.distributionItemId=item;
  if(!factory||monitorSelectorError({type:'MonitorGet',...selector}))return {};
  if(pipe)return factory.pipes[pipe]?.itemRules?.length?selector:{};
  const order=group?factory.distributions?.[group]?.itemOrder:undefined;
  return order?.length&&(item===undefined||order.includes(item))?selector:{};
}

export function parseMonitor(raw:Record<string,unknown>, ids:string[], factory:Factory, selector:MonitorSelector={}):View {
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
  const view:View={pipes,groups,distributions};
  if(raw.ok===true&&raw.type==='MonitorSample'&&!('itemDetails' in raw&&'distributionDetails' in raw)){
    const {itemPipeId:pipe,itemDistributionId:group,distributionItemId:item}=currentSelector(factory,
      selector.itemPipeId,selector.itemDistributionId,selector.distributionItemId);
    if(pipe&&matchesPipeDetail(raw.itemDetails,factory.pipes[pipe]!))view.itemDetails=raw.itemDetails;
    if(group&&matchesGroupDetail(raw.distributionDetails,factory,group,item))view.distributionDetails=raw.distributionDetails;
  }
  return view;
}

type Snapshot=View & {factory?:Factory;sessionCode?:string;focus?:MonitorSelector;expires?:number};
export function useMonitor({queryMonitor,status,sessionCode,stale}:Connection,groupIds:string[],factory:Factory|null|undefined,
  selector?:MonitorSelector) {
  const [view,setView]=useState<Snapshot>(empty);
  const {itemPipeId,itemDistributionId,distributionItemId}=selector??{};
  const focus=useMemo(()=>currentSelector(factory,itemPipeId,itemDistributionId,distributionItemId),
    [factory,itemPipeId,itemDistributionId,distributionItemId]);
  const selected=useRef(focus);
  useEffect(()=>{selected.current=focus;},[focus]);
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
  // Expire the last observation even if polling has stopped on disconnect.
  useEffect(()=>{
    const expires=view.expires;
    if(!expires)return;
    const timeout=window.setTimeout(()=>setView(v=>v.expires===expires?empty:v),Math.max(0,expires-Date.now()));
    return ()=>window.clearTimeout(timeout);
  },[view.expires]);
  const live=status==='connected'&&!stale&&!!factory;
  useEffect(()=>{
    manual.current=[];
    if(!live||!factory)return;
    setView(empty);
    let cursor=0,busyUntil=0,active=true,serial=0;
    const hide=()=>{
      if(document.hidden){setView(empty);serial++;busyUntil=0;}
    };
    const tick=()=>{
      const now=Date.now();
      if(document.hidden){hide();return;}
      if(now<busyUntil)return;
      const all=visible.current;
      const single=manual.current[0];
      const ids=single?[single]:Array.from({length:Math.min(8,all.length)},(_,i)=>all[(cursor+i)%all.length]!);
      // One callback slot per socket. Changing focus invalidates the old result,
      // but never starts a second request while the first is outstanding.
      const current=++serial, request=selected.current;
      busyUntil=now+8000;
      const sent=queryMonitor(ids,!!single,raw=>{
        if(!active||serial!==current||Date.now()>=busyUntil)return;
        busyUntil=0;
        if(document.hidden||request!==selected.current)return;
        if(raw.ok!==true||raw.type!=='MonitorSample'){setView(empty);return;}
        const result=parseMonitor(raw,ids,factory,request);
        const expires=Date.now()+4500;
        setView(prev=>{
          const groups={...prev.groups};
          for(const id of ids){
            if(!visible.current.includes(id))continue;
            const row=result.groups[id];
            // Automatic polls never replace an explicit large-vault read with a prompt.
            if(!single&&row?.state==='manual'&&groups[id]?.state==='ok')continue;
            if(row)groups[id]=single?{...row,manual:true}:row;else delete groups[id];
          }
          return {...result,groups,expires,factory,sessionCode,focus:request};
        });
      },request.itemPipeId,request.itemDistributionId,request.distributionItemId);
      if(!sent)busyUntil=0;
      else if(single)manual.current.shift();
      else cursor=all.length?(cursor+ids.length)%all.length:0;
    };
    document.addEventListener('visibilitychange',hide);
    const timer=window.setInterval(tick,1100);
    return ()=>{active=false;window.clearInterval(timer);document.removeEventListener('visibilitychange',hide);};
  },[live,queryMonitor,sessionCode,factory]);
  const same=view.factory===factory&&view.sessionCode===sessionCode;
  const {groups,pipes,distributions}=same&&live?view:empty;
  const {itemDetails,distributionDetails}=same&&view.focus===focus?view:empty;
  return {groups,pipes,distributions,itemDetails,distributionDetails,refresh};
}
