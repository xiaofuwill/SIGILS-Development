import {randomUUID} from 'node:crypto';
import {Receiver} from './frames.mjs';

const caps={v:2,stockPolicy:1,distributionPolicy:1,itemRules:1,itemDistribution:1};
const isMap=o=>o&&typeof o==='object'&&!Array.isArray(o);
const values=o=>isMap(o)?Object.entries(o):[];
const label=(r,id)=>typeof r.nickname==='string'&&r.nickname.trim()?r.nickname.trim().slice(0,96):id;
const count=x=>Number.isSafeInteger(x)&&x>=0?x:null;
function check(ok){if(!ok)throw Error('invalid relay message')}
function lookup(o,id){return isMap(o)&&Object.hasOwn(o,id)?o[id]:undefined}
export function project(factory){
  check(isMap(factory)&&['machines','groups','pipes'].every(k=>isMap(factory[k])||(Array.isArray(factory[k])&&!factory[k].length)));
  const groups=values(factory.groups).map(([id,g])=>({id,name:label(g,id),fluid:g.fluid===true}));
  const ids=new Set(groups.map(g=>g.id));
  const machines=values(factory.machines).map(([id,m])=>({id,name:label(m,id),groups:Array.isArray(m.groups)?m.groups.filter(g=>ids.has(g)):[]}));
  const pipes=values(factory.pipes).map(([id,p])=>{check(ids.has(p.from)&&ids.has(p.to));return {id,from:p.from,to:p.to,enabled:p.enabled!==false,mode:typeof p.mode==='string'?p.mode:'',name:label(p,id)}});
  return {machines,groups,pipes,distributions:values(factory.distributions).length};
}
const pipeStates=new Set(['moving','idle','empty','blocked','filtered','satisfied','reserved','waiting','missing','disabled','error']);
const safetyStates=new Set(['running','audit','halt','review','blocked']);
export function sample(raw,graph,watched){
  const groups=new Map(graph.groups.map(g=>[g.id,g]));
  const stocks=watched.map(id=>{
    const g=lookup(raw.groups,id),invalid={id,state:'unavailable'};
    if(!isMap(g)||g.state!=='ok')return {id,state:['missing','manual'].includes(g?.state)?g.state:'unavailable'};
    // Empty Lua tables use {}, including a tank whose current balance is zero.
    const items=isMap(g.items)&&Object.keys(g.items).length===0?[]:g.items;
    if(!Array.isArray(items)||items.length>3||count(g.other)==null||items.some(x=>typeof x?.name!=='string'||!x.name||count(x?.count)==null))return invalid;
    const fluid=groups.get(id)?.fluid;
    if(fluid!==(g.fluid===true))return invalid;
    const stock={id,state:'ok',items:items.map(({name,count})=>({name,count})),other:g.other};
    if(fluid){
      const sum=items.reduce((a,i)=>a+i.count,0);
      if(count(g.total)==null||g.total<sum||(!g.other&&g.total!==sum))return invalid;
      stock.total=g.total;
      if(count(g.capacity)>0&&g.capacity>=g.total)stock.capacity=g.capacity;
    }
    return stock;
  });
  const routes=graph.pipes.map(({id})=>{
    const p=lookup(raw.pipes,id);
    if(!pipeStates.has(p?.state)||!['fluid','item','package'].includes(p.unit)||
       count(p.total)==null||count(p.recent60)==null||p.recent60>p.total)return {id,state:'unknown'};
    return {id,state:p.state,unit:p.unit,total:p.total,recent60:p.recent60};
  });
  const s=raw.safety;
  const safety=safetyStates.has(s?.state)&&count(s.count)!=null&&count(s.inflight)!=null
    ?{state:s.state,count:s.count}:{state:'unknown',count:null};
  // Recovery is executed by the CC. Publish only bounded UI states, never device names or raw reasons.
  if(safety.state==='running'&&safety.count>0){
    if(s.reason==='auto_read')safety.recovery='checking';
    else if(s.reason==='unknown')safety.recovery='uncertain';
    else safety.recovery='isolated';
  }else if(safety.state==='audit'&&s?.reason==='unknown')safety.recovery='uncertain';
  return {stocks,routes,safety};
}
// This is an editor adapter with a read-only browser protocol. The browser
// never supplies an upstream message, destination, request ID or capabilities.
export function attach(browser,{open,authorized,allowJoin,interval=2500}){
  check(typeof open==='function');
  let relay,closed=false,pending,next,timeout,graph,desired=[],revision=0,dirty=false;
  let budget=20,alive=true,readAfter=0;
  const decoder=new Receiver(()=>finish(4010));
  const heartbeat=setInterval(()=>{
    budget=20;if(!authorized())return finish(4001);
    if(!alive)return finish(4008);alive=false;browser.ping();
  },15000);
  browser.on('pong',()=>alive=true);
  const idle=setTimeout(()=>finish(4000),45000);
  function emit(type,data={}){
    if(closed)return;if(!authorized())return finish(4001);
    if(browser.readyState!==1||browser.bufferedAmount>3*1024*1024)return finish(4008);
    browser.send(JSON.stringify({type,...data}));
  }
  function finish(code=1000){
    if(closed)return;closed=true;
    clearTimeout(next);clearTimeout(timeout);clearTimeout(idle);clearInterval(heartbeat);decoder.clear();
    if(relay&&relay.readyState<2)relay.close();
    if(browser.readyState===1)browser.close(code);
  }
  function request(type,extra={}){
    if(closed)return;if(!authorized())return finish(4001);
    check(relay?.readyState===1&&!pending&&['SessionJoin','FactoryGet','MonitorGet'].includes(type));
    const reqId=randomUUID();pending={reqId,type,watched:desired,revision};
    timeout=setTimeout(()=>finish(4010),14000);
    relay.send(JSON.stringify({...caps,type,reqId,...extra}));
  }
  function poll(){
    if(closed||pending)return;
    // monitor.lua ignores reads less than 500 ms apart, even across a FactoryGet.
    const delay=Math.ceil(readAfter-performance.now());
    if(delay>0){next=setTimeout(poll,delay);return}
    request('MonitorGet',{groupIds:desired,manual:false});
  }
  function reload(){clearTimeout(next);graph=undefined;dirty=false;revision++;emit('sync');request('FactoryGet')}
  function accept(text){
    if(closed)return;const res=JSON.parse(text);check(res.v===2);
    if(['IdleTimeout','SessionClose'].includes(res.type))return finish(4000);
    if(res.type==='CcConnectionChanged'&&res.online===false)return finish(4011);
    if(res.type==='CcUpdatedFactory'||res.type==='CcConnectionChanged'){
      if(pending){dirty=true;emit('sync')}else if(graph)reload();return;
    }
    check(pending&&res.reqId===pending.reqId);
    const current=pending;pending=null;clearTimeout(timeout);
    if(!res.ok)return finish(current.type==='SessionJoin'?4004:4010);
    if(current.type==='SessionJoin'){
      check(res.type==='ConfirmationResponse'&&res.respondingTo==='SessionJoin'&&res.ok===true);return reload();
    }
    if(current.type==='MonitorGet')readAfter=performance.now()+550;
    if(dirty)return reload();
    if(current.type==='FactoryGet'){
      check(res.type==='ConfirmationResponse'&&res.respondingTo==='FactoryGet'&&res.ok===true);graph=project(res.factory);
      desired=graph.groups.filter(g=>!g.fluid).slice(0,3).map(g=>g.id);emit('snapshot',{graph});return poll();
    }
    check(res.type==='MonitorSample'&&res.ok===true);
    if(current.revision===revision)emit('sample',sample(res,graph,current.watched));
    next=setTimeout(poll,interval);
  }
  browser.on('message',(buf,binary)=>{
    if(closed)return;if(!authorized())return finish(4001);
    try{
      check(!binary&&--budget>=0&&buf.length<=4096);
      const data=JSON.parse(buf);check(isMap(data)&&Object.keys(data).length===2);
      if(data.op==='join'&&!relay){
        check(typeof data.code==='string'&&/^[A-Z]{4}$/.test(data.code));
        if(!allowJoin())return finish(4029);
        clearTimeout(idle);relay=open();
        relay.on('error',()=>finish(4011));relay.on('close',()=>finish(4011));
        relay.on('open',()=>{if(!closed)request('SessionJoin',{sessionId:data.code})});
        relay.on('message',(raw,bin)=>{try{check(!bin);const text=decoder.read(raw.toString());if(text)accept(text)}catch{finish(4010)}});return;
      }
      check(data.op==='watch'&&Array.isArray(data.groups)&&data.groups.length<=3);
      if(dirty||pending?.type==='FactoryGet')return; // A tab may have changed before sync arrived.
      check(graph);
      check(data.groups.every(id=>typeof id==='string'&&graph.groups.some(g=>g.id===id)));
      const ids=[...new Set(data.groups)];if(JSON.stringify(ids)===JSON.stringify(desired))return;
      desired=ids;revision++;
    }catch{finish(4008)}
  });
  browser.on('close',()=>finish());browser.on('error',()=>finish(4011));
  return finish;
}
