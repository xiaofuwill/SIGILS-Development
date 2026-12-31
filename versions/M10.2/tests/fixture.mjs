// Synthetic factory only. Never use a real pairing code, account or game save here.
import {randomInt,randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {WebSocket,WebSocketServer} from 'ws';
import assert from 'node:assert/strict';
import {frames,Receiver} from '../src/frames.mjs';

export const caps={v:2,stockPolicy:1,distributionPolicy:1,itemRules:1,itemDistribution:1};
export const testCode=()=>Array.from({length:4},()=>String.fromCharCode(65+randomInt(26))).join('');
export function factory(){
  const machines={},groups={},pipes={};
  for(let i=0;i<338;i++){
    const id=i===1?'create:creative_crate_0':'minecraft:barrel_'+i;
    machines[id]={id,nickname:['原料仓','石英供料器','成品仓'][i]||'仓库 '+i,groups:[],x:i*60,y:i*30};
  }
  const ids=Object.keys(machines);
  for(let i=0;i<418;i++){
    const fluid=i>=410,machine=ids[i%338],id=fluid?'fluidTank_'+(i-410)+':fluids':machine+':g'+(1+Math.floor(i/338));
    const nickname=fluid?(['冷却水储罐','熔岩缓存','备用储罐'][i-410]||'储罐 '+(i-410)):(['原料缓冲仓','石英供料','成品输出','合金暂存'][i]||'物料仓 '+i);
    groups[id]={id,nickname,fluid,ranges:[[machine,...(fluid?[]:[1,27])]]};machines[machine].groups.push(id);
  }
  const keys=Object.keys(groups);
  for(let i=0;i<124;i++){
    const id='pipe-'+(i+1),a=i===1?410:i;
    pipes[id]={id,from:keys[a],to:keys[a+1],enabled:i<6,nickname:['原料转运','冷却水补给','包装分拣'][i]||'运输线 '+(i+1),mode:'natural'};
  }
  return {machines,groups,pipes,distributions:{},available:{},used:{}};
}
export function monitor(f,ids){
  const groups={},pipes={};
  const all=Object.keys(f.groups);
  for(const id of ids){
    const i=all.indexOf(id);assert.ok(i>=0);
    const items=[{name:'minecraft:iron_ingot',count:1200}];
    if(i===0)items.push({name:'minecraft:coal',count:864});
    if(i===1)items[0]={name:'create:polished_rose_quartz',count:64};
    if(i===2)items[0]={name:'minecraft:iron_block',count:42};
    if(i===3)items[0]={name:'create:andesite_alloy',count:72};
    groups[id]={state:'ok',items,other:0};
    if(i===4)groups[id]={state:'manual',items:{},other:0};
    if(i===5)groups[id]={state:'missing',items:{},other:0};
    if(f.groups[id].fluid){const total=i===410?24000:i===411?6500:0;
      groups[id]={state:'ok',items:total?[{name:i===410?'minecraft:water':'minecraft:lava',count:total}]:{},fluid:true,total,capacity:32000,other:0};}
  }
  for(const [id,p] of Object.entries(f.pipes)){
    const fluid=f.groups[p.from].fluid;
    pipes[id]={state:p.enabled?'moving':'disabled',unit:fluid?'fluid':'item',ageMs:10,total:fluid?35250:5435904,last:5,recent5:256,recent60:fluid?3250:3600};
  }
  return {type:'MonitorSample',ok:true,pipes,groups,safety:{state:'running',count:0,inflight:0,devices:{}}};
}
export function controller(){
  const graph=factory(),code=testCode();
  const stats={snapshots:0,frames:0,bytes:0,samples:0,maxGroups:0,writes:0,joins:0,fluidSamples:0};
  let failure,peer;
  const fixture={code,graph,stats,pause:false,notify(){peer.send(JSON.stringify({...caps,type:'CcUpdatedFactory'}))},check(){if(failure)throw failure},
    listen(socket,local){
      peer=socket;let lastRead=-Infinity;
      const decoder=new Receiver(()=>socket.close());socket.once('close',()=>decoder.clear());
      socket.on('error',()=>{failure=Error('fixture socket error')});
      socket.on('message',(buf,binary)=>{
        try{
          assert.ok(!binary);
          const text=decoder.read(buf.toString());if(!text)return;
          const q=JSON.parse(text);assert.equal(q.v,2);
          const ok={...caps,type:'ConfirmationResponse',respondingTo:q.type,reqId:q.reqId,ok:true};
          if(local&&q.type==='SessionJoin'){
            stats.joins++;socket.send(JSON.stringify({...ok,ok:q.sessionId===code}));return;
          }
          if(q.type==='FactoryGet'){
            const data=JSON.stringify({...ok,factory:graph});stats.snapshots++;stats.bytes=Buffer.byteLength(data);
            for(const part of frames(data)){stats.frames++;socket.send(part)}return;
          }
          if(q.type==='MonitorGet'){
            const now=performance.now();
            assert.ok(now-lastRead>=500,'reads must respect the controller sampling interval');
            lastRead=now;
            const ids=q.groupIds;
            assert.ok(Array.isArray(ids)&&ids.length<=3&&ids.length===new Set(ids).size&&q.manual===false);
            stats.maxGroups=Math.max(stats.maxGroups,ids.length);stats.samples++;
            if(ids.some(id=>graph.groups[id]?.fluid))stats.fluidSamples++;
            const response={...caps,reqId:q.reqId,...monitor(graph,ids)};
            if(fixture.safety)response.safety=fixture.safety;
            const send=()=>{if(socket.readyState===1)socket.send(JSON.stringify(response))};
            if(fixture.pause)fixture.resume=send;else send();return;
          }
          stats.writes++;throw Error('unexpected upstream operation');
        }catch(e){failure=e;socket.close()}
      });
    }
  };
  return fixture;
}
export async function localFixture(){
  const f=controller();const server=new WebSocketServer({host:'127.0.0.1',port:0});
  await once(server,'listening');server.on('connection',ws=>f.listen(ws,true));
  f.open=()=>new WebSocket('ws://127.0.0.1:'+server.address().port);
  f.close=async()=>{for(const ws of server.clients)ws.terminate();await new Promise(resolve=>server.close(resolve));f.check()};
  return f;
}
export async function liveFixture(){
  const f=controller();const socket=new WebSocket('ws://127.0.0.1:3285/',{handshakeTimeout:8000});let created=false;
  try{
    const signal=AbortSignal.timeout(16000);
    await once(socket,'open',{signal});const reqId=randomUUID();const read=once(socket,'message',{signal});
    socket.send(JSON.stringify({...caps,type:'SessionCreate',reqId,sessionId:f.code}));
    const msg=JSON.parse((await read)[0]);
    assert.ok(msg.ok&&msg.respondingTo==='SessionCreate'&&msg.reqId===reqId,'an isolated test session was not created');
    created=true;f.listen(socket,false);
  }catch(e){socket.terminate();throw e}
  f.close=async()=>{
    if(created&&socket.readyState===1){const end=once(socket,'close',{signal:AbortSignal.timeout(9000)});
      socket.send(JSON.stringify({...caps,type:'SessionClose',reqId:randomUUID()}));
      // SessionClose removes the session and closes the editor. The controller closes its own transport.
      socket.close(1000);try{const [code]=await end;f.stats.controllerClosed=code}finally{socket.terminate()}}
    f.check();
  };
  return f;
}
