import {deriveExpectedAfter,planMachineMerge} from './mergeReconcile';
import {FakeCc,type WireMessage} from '../../../tests/support/fake-cc';
import {DEVICE_PAGE_SIZE} from '../../../packages/protocol/src/index';
import {frames,Receiver} from '../../server/src/frames';
import {decodeSlots,FACTORY_LIMIT,encodeFactory,decodeFactory} from '../../../packages/factory-model/src/slotCodec';
import {validateFactoryReferences,type Factory,type Distribution} from '../../../packages/factory-model/src/index';
import {LOGISTICS_CAPABILITIES} from '../../server/src/capabilities';
import type {PipeSample} from './monitor';

export function mergeExample():Factory {
  const factory:Factory={machines:{},groups:{},pipes:{},distributions:{},missing:{},available:{}};
  const slots=(periphId:string,first:number,count:number)=>Array.from({length:count},(_,i)=>({periphId,slot:first+i}));
  for(const [id,x] of [['basin_17',0],['basin_18',515]] as const){
    const item=id+'_items',fluid=id+'_fluid';
    factory.machines[id]={id,x,y:0,groups:[item,fluid]};
    factory.groups[item]={id:item,nickname:'Inventory',autoFull:{[id]:18},slots:slots(id,1,18)};
    factory.groups[fluid]={id:fluid,nickname:'Fluid tank',fluid:true,slots:[{periphId:id}]};
  }
  const id='chest_12';
  factory.machines[id]={id,nickname:'分格仓库',groups:['main','spare'],x:190,y:335};
  factory.groups.main={id:'main',nickname:'主槽',x:16,y:68,slots:slots(id,1,9)};
  factory.groups.spare={id:'spare',nickname:'备用槽',x:318,y:68,slots:slots(id,10,9)};
  return factory;
}

export function mergeMachines(before:Factory,source:string,target:string):Factory {
  const result=planMachineMerge(before,source,target);
  if(!result.ok)throw Error(result.reason);
  const after=deriveExpectedAfter(before,result.plan);
  const next=structuredClone(before);
  delete next.machines[source];
  next.machines[target]=after.targetMachine;
  for(const id of after.deletedGroups)delete next.groups[id];
  Object.assign(next.groups,after.hostGroups,after.transferredGroups);
  return next;
}

export function example():Factory {
  const f:Factory={machines:{},groups:{},pipes:{},distributions:{},available:{create_depot_18:true,create_depot_19:true,minecraft_barrel_32:true,minecraft_barrel_33:true,create_fluid_tank_5:true},missing:{minecraft_barrel_12:true}};
  const rows:[string,string,string,number,number,number][]=[
    ['minecraft_chest_04','原料仓','铁锭供料',175,0,9],
    ['create_depot_06','辊压线 A','主线输入',0,290,6],
    ['create_depot_07','辊压线 B','备用输入',360,290,6],
    ['create_fluid_tank_2','冷却水塔','清水储罐',700,0,0],
    ['create_fluid_tank_3','冷却回路','进水罐',700,290,0],
    ['minecraft_barrel_12','成品缓存','离线储桶',0,570,6],
    ['minecraft_barrel_13','返工仓','待复检',360,570,6],
    ['create_fluid_tank_4','备用水箱','回流水',700,570,0]];
  for(const [id,nickname,g,x,y,n] of rows){
    f.machines[id]={id,nickname,groups:[g],x,y};
    f.groups[g]={id:g,nickname:g,x:32,y:76,...(n?{}:{fluid:true}),slots:n?Array.from({length:n},(_,i)=>({periphId:id,slot:i+1})):[{periphId:id}]};
  }
  for(const [id,a,b,nickname] of [['a',0,1,'主供料'],['b',0,2,'分流'],['c',3,4,'循环水'],['d',1,5,'入库'],['e',2,6,'复检'],['f',4,7,'补水']] as const){
    f.pipes[id]={id,from:rows[a]![2],to:rows[b]![2],nickname,enabled:id!=='f',mode:'natural',priority:1,limit:a===3?1000:16,...(a===0?{filter:'minecraft:iron_ingot'}:{})};
  }
  f.distributions={feed:{name:'铁锭供料',enabled:true,mode:'weighted',intervalTicks:10,limit:32,members:[{pipeId:'a',weight:2},{pipeId:'b',weight:1}]}};
  return f;
}
export function wireExample():Factory{
  const f:Factory={machines:{},groups:{},pipes:{},distributions:{},available:{},missing:{}};
  const rows:[string,number,number][]=[['原料总仓',390,0],['压制 A',0,370],['压制 B',390,370],['压制 C',780,370],['成品汇集',390,760],['返工缓存',0,760],['质检仓',780,760]];
  rows.forEach(([nickname,x,y],i)=>{
    const id='minecraft_barrel_'+(100+i),g='bin'+i;
    f.machines[id]={id,x,y,nickname,groups:[g]};
    f.groups[g]={id:g,x:32,y:76,nickname:'物料槽 '+(i+1),slots:Array.from({length:9},(_,slot)=>({periphId:id,slot:slot+1}))};
  });
  const links:[number,number,string][]=[[0,1,'铁锭'],[0,2,'铜锭'],[0,3,'金锭'],[1,4,'铁板'],[2,4,'铜板'],[3,4,'金板'],[1,6,'抽检'],[3,5,'回收'],[5,0,'返工'],[6,4,'合格品'],[2,4,'副产物']];
  links.forEach(([a,b,nickname],i)=>{const id='link'+i;f.pipes[id]={id,from:'bin'+a,to:'bin'+b,nickname,mode:'natural',priority:1,limit:32,enabled:true};});
  return f;
}
export function sample(f:Factory,query:WireMessage,atlas:boolean){
  const {reqId}=query;
  const paused=new Set(Object.values(f.distributions??{}).filter(d=>!d.enabled).flatMap(d=>d.members.map(m=>m.pipeId)));
  const tick=Math.floor(performance.now()/1000);
  const missing=(g:string)=>f.groups[g]?.slots.some(s=>f.missing[s.periphId]);
  const pipes:Record<string,PipeSample>={};
  for(const p of Object.values(f.pipes)){
    const fluid=f.groups[p.from]?.fluid;
    const state=missing(p.from)||missing(p.to)?'missing':p.enabled===false?'disabled':paused.has(p.id)?'idle':!atlas&&p.id==='b'?'blocked':!atlas&&p.id==='e'?'waiting':'moving';
    const rate=state==='moving'?Math.min(p.limit||Infinity,fluid?250:8):0;
    pipes[p.id]={unit:fluid?'fluid':'item',state,last:rate,ageMs:rate?450:-1,dispatchAgeMs:rate||state==='blocked'?450:-1,total:(180+tick)*rate,recent5:rate*5,recent60:rate*60};
  }
  const requested=new Set(Array.isArray(query.groupIds)?query.groupIds:Object.keys(f.groups));
  const groups=Object.fromEntries(Object.values(f.groups).flatMap((g,i)=>{
    if(!requested.has(g.id))return [];
    const count=g.fluid?5000+100*(tick%20):g.id==='create:precision_mechanism_assembly_buffer_0:g1'?2147483647:64+i*3+tick%8;
    return [[g.id,{state:missing(g.id)?'missing':'ok',items:[{name:g.fluid?'minecraft:water':'minecraft:iron_ingot',count}],other:0,...(g.fluid?{fluid:true,total:count,capacity:8000}:{})}]];
  }));
  const distributions=Object.fromEntries(Object.entries(f.distributions??{}).map(([id,d])=>{
    const members=d.members.map(({pipeId})=>({pipeId,...pipes[pipeId]!}));
    const available=members.filter(m=>m.state==='moving').length;
    const total=(key:'total'|'recent5'|'recent60')=>members.reduce((n,m)=>n+m[key],0);
    return [id,{enabled:d.enabled,available,members,state:!d.enabled?'paused':available?'moving':'unavailable',total:total('total'),recent5:total('recent5'),recent60:total('recent60')}];
  }));
  const id=String(query.devicePipeId??''),pipe=f.pipes[id],row=pipes[id];
  let devices;
  if(pipe&&row&&row.unit==='item'){
    const ids=(g:string)=>new Set(f.groups[g]!.slots.map(s=>s.periphId));
    const source=ids(pipe.from),target=ids(pipe.to);
    const offset=Number(query.deviceOffset??0);
    const rows=[...new Set([...source,...target])].map(id=>{
      const sent=id===source.values().next().value?row.total:0;
      const received=id===target.values().next().value?row.total:0;
      const refused=target.has(id)&&row.state==='blocked'?1:0;
      return {id,online:!f.missing[id],sent,received,refused,ageMs:sent||received?450:-1};
    });
    devices={pipeId:id,offset,total:rows.length,online:rows.filter(r=>r.online).length,recent:rows.filter(r=>r.ageMs>=0).length,
      rejected:rows.filter(r=>r.refused).length,rows:rows.slice(offset,offset+DEVICE_PAGE_SIZE)};
  }
  return {type:'MonitorSample',ok:true,reqId,pipes,groups,distributions,devices,safety:{state:'running',count:0,inflight:0}};
}
// Whole-record deltas keep the simulated controller on the same V2 wire format.
function changes(before:Factory,after:Factory,restored?:string){
  const a=encodeFactory(before).factory,b=encodeFactory(after).factory;
  const delta:Record<string,unknown>={};
  for(const key of Object.keys(b) as (keyof typeof b)[]){
    const fields:Record<string,unknown>={};
    for(const id of new Set([...Object.keys(a[key]),...Object.keys(b[key])])){
      const prev=a[key][id],next=b[key][id];
      if((key==='distributions'&&id===restored)||JSON.stringify(prev)!==JSON.stringify(next))fields[id]=prev===undefined?[next]:next===undefined?[prev,0,0]:[prev,next];
    }
    if(Object.keys(fields).length)delta[key]=fields;
  }
  return Object.keys(delta).length?[delta]:[];
}
function expand(m:WireMessage,budget={left:FACTORY_LIMIT}):WireMessage{
  if(m.type==='BatchRequest' && Array.isArray(m.requests))return {...m,requests:m.requests.map(r=>expand(r,budget))};
  const field=m.type==='GroupEdit'?'edits':m.type==='GroupAdd'?'group':undefined;
  if(!field)return m;
  const {ranges,...record}=m[field] as Record<string,unknown>;
  return ranges===undefined?m:{...m,[field]:{...record,slots:decodeSlots({runs:ranges},budget)}};
}
// The upstream fixture validates distribution references before its deletion cascade.
// Stage deletions privately and restore each surviving member list in its original order.
export function editPreview(cc:FakeCc,request:WireMessage){
  const before=cc.factory;
  if(request.type==='MachineMerge'){
    cc.factory=mergeMachines(before,String(request.sourceMachineId),String(request.targetMachineId));
    return;
  }
  const batch=request.type==='BatchRequest'&&Array.isArray(request.requests)?request.requests:[request];
  // FakeCc has no distribution handlers. Mirror the final membership write of a reconnect batch.
  const last=batch.at(-1);
  const restore=batch.length===3 && batch[0]?.type==='PipeDel' && batch[1]?.type==='PipeAdd' &&
    (last?.type==='DistributionAdd'||last?.type==='DistributionEdit')?last:undefined;
  const deleting=batch.some(m=>['PipeDel','GroupDel','MachineDel','PeriphDel'].includes(m.type));
  if(deleting)cc.factory={...before,distributions:{}};
  cc.receive(expand(restore?{...request,requests:batch.slice(0,2)}:request));const response=cc.sent.pop();
  if(!response?.ok){cc.factory=before;throw Error(String(response?.message??'该操作尚未提供模拟回执。'));}
  if(deleting){
    const groups:Record<string,Distribution>={};
    for(const [id,group] of Object.entries(before.distributions??{})){
      const members=group.members.filter(m=>cc.factory.pipes[m.pipeId]);
      if(members.length>=2)groups[id]={...group,members};
    }
    if(restore){
      const id=String(restore.distributionId),old=before.distributions?.[id];
      if(!old||restore.type!==(old.members.length===2?'DistributionAdd':'DistributionEdit')){
        cc.factory=before;throw Error('改接后分配组恢复失败。');
      }
      groups[id]=restore.distribution as Distribution;
      const problem=validateFactoryReferences({...cc.factory,distributions:groups}).find(i=>i.path.startsWith('distributions.'));
      if(problem){cc.factory=before;throw Error(problem.message);}
    }
    cc.factory.distributions=groups;
  }
}
export async function install(atlas:boolean){
  const factory=atlas?decodeFactory(await (await fetch(new URLSearchParams(location.search).has('stress')?'/stress.json':'/atlas.json')).json()):new URLSearchParams(location.search).has('merge')?mergeExample():new URLSearchParams(location.search).has('wires')?wireExample():example();
  const ids=Object.keys(factory.available);
  const cc=new FakeCc({factory,inventories:Object.fromEntries(ids.map(id=>[id,9])),fluids:ids.filter(id=>id.includes('tank'))});
  function reply(m:WireMessage){
    const {type,reqId}=m;
    const ack={type:'ConfirmationResponse',respondingTo:type,reqId,ok:true,...LOGISTICS_CAPABILITIES};
    if(type==='SessionJoin')return ack;
    if(type==='FactoryGet')return {...ack,factory:encodeFactory(cc.factory).factory};
    if(type==='MonitorGet')return sample(cc.factory,m,atlas);
    const before=cc.factory;
    try{
      if(['DistributionEdit','DistributionAdd','DistributionDel'].includes(type)){
        cc.factory=structuredClone(before);
        const map=cc.factory.distributions??={},id=String(m.distributionId);
        if(type==='DistributionDel')delete map[id];else map[id]=m.distribution as Distribution;
      }else{
        const {v:_,...request}=m;
        editPreview(cc,request);
      }
      const final=type==='BatchRequest'&&Array.isArray(m.requests)?m.requests.at(-1):undefined;
      return {...ack,diff:changes(before,cc.factory,final?.distributionId)};
    }catch(err){cc.factory=before;return {...ack,ok:false,message:String(err)};}
  }
  class Local extends EventTarget {
    static OPEN=1;static CLOSING=2;readyState=0;
    private incoming=new Receiver(()=>this.close());
    constructor(){super();setTimeout(()=>{if(this.readyState===0){this.readyState=1;this.dispatchEvent(new Event('open'));}},15);}
    close(){if(this.readyState===3)return;this.readyState=3;this.incoming.clear();setTimeout(()=>this.dispatchEvent(new CloseEvent('close')),0);}
    send(text:string){
      const full=text==='ping'?text:this.incoming.read(text);
      if(!full)return;
      const parts=full==='ping'?['pong']:frames(JSON.stringify({v:2,...reply(JSON.parse(full) as WireMessage)}));
      setTimeout(()=>{for(const data of parts)if(this.readyState===1)this.dispatchEvent(new MessageEvent('message',{data}));},35);
    }
  }
  window.WebSocket=Local as unknown as typeof WebSocket;
}
