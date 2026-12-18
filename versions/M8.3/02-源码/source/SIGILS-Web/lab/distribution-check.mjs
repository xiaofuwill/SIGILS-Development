// Own the entire test lifecycle. Never connect unless our child bound the smoke port.
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import {WebSocket} from 'ws';
import {setTimeout as delay} from 'node:timers/promises';
import {frames,Receiver} from '../apps/server/src/frames.ts';
import {compactRequest} from '../packages/protocol/src/compact.ts';
import {decodeFactory} from '../packages/factory-model/src/slotCodec.ts';
import {applyDiffs} from '../apps/web/src/websocket/useSigilsConnection.ts';
import {parseMonitor} from '../apps/web/src/monitor.ts';

const server=spawn(process.execPath,['--import','tsx','lab/server.ts'],{
  env:{...process.env,SIGILS_LARGE_TEST:'0',SIGILS_SMOKE:'1'},stdio:['ignore','pipe','inherit']});
const timeout=setTimeout(()=>{server.kill();throw Error('distribution test timeout')},25000);
let socket,seq=0;
const join={type:'SessionJoin',stockPolicy:1,sessionId:'LABX'};
async function connect(){
  socket=new WebSocket('ws://127.0.0.1:3380');
  await once(socket,'open');
}
async function ask(payload,expected=true){
  const request=compactRequest({...payload,reqId:'d'+(++seq)});
  const rx=new Receiver(()=>socket.terminate());
  const response=new Promise((resolve,reject)=>{
    const read=raw=>{
      try {
        const text=rx.read(raw.toString());
        if(text){socket.off('message',read);resolve(JSON.parse(text))}
      }catch(e){reject(e)}
    };
    socket.on('message',read);
  });
  for(const frame of frames(JSON.stringify(request)))socket.send(frame);
  const reply=await response;
  assert.equal(reply.reqId,request.reqId);
  assert.equal(reply.ok,expected,JSON.stringify({request,reply}));
  if(payload.type==='SessionJoin'||payload.type==='FactoryGet'){assert.equal(reply.distributionPolicy,1);assert.equal(reply.itemDistribution,1);}
  console.log(JSON.stringify({request,reply}));
  return reply;
}
const snapshot=async()=>decodeFactory({formatVersion:2,factory:(await ask({type:'FactoryGet',stockPolicy:1,distributionPolicy:1,itemRules:1,itemDistribution:1})).factory});
let factory;
async function change(request){
  const reply=await ask(request);
  factory=applyDiffs(factory,reply.diff);
  assert.deepEqual(factory,await snapshot());
  return reply;
}
const distributionId='dist:iron';
const distribution={mode:'equal',name:'铁锭',limit:10,intervalTicks:0,enabled:false,
  members:['a','b','c'].map(pipeId=>({pipeId,weight:1}))};
const edit=(fields)=>({type:'DistributionEdit',distributionId,distribution:{...distribution,...fields}});
const batch=requests=>({type:'BatchRequest',requests:requests.map((q,i)=>({...q,reqId:'child'+i}))});
try {
  const [ready]=await Promise.race([once(server.stdout,'data'),once(server,'exit')]);
  assert.match(String(ready),/127\.0\.0\.1:3380/);
  await connect();const close=once(socket,'close');
  socket.send(JSON.stringify({...join,v:2,reqId:'old'}));assert.equal((await close)[0],4009);
  await connect();await ask({...join,distributionPolicy:1,itemRules:1,itemDistribution:1});
  await ask({type:'DistributionAdd',distributionId,distribution},false);
  factory=await snapshot();
  const from='minecraft:chest_0:g1';
  const targets=['minecraft:chest_1:g1','minecraft:barrel_0:g1','minecraft:furnace_0:g1'];
  const pipes=targets.map((to,i)=>({type:'PipeAdd',pipe:{id:distribution.members[i].pipeId,from,to,
    mode:'natural',stockItem:'minecraft:iron_ingot',reserve:2}}));
  await change(batch([...pipes,{type:'DistributionAdd',distributionId,distribution}]));
  await ask(batch([edit({limit:200}),{type:'PipeEdit',pipeId:'b',edits:{priority:100}}]),false);
  assert.deepEqual(factory,await snapshot());
  await change(edit({mode:'weighted',members:distribution.members.map((m,i)=>({...m,weight:i+1}))}));
  await change(edit({enabled:true}));
  const atClose=(await ask({type:'MonitorGet',groupIds:[]})).distributions[distributionId].total;
  const closed=once(socket,'close');socket.close();await closed;
  // The Lua controller must keep ticking with zero editors.
  await delay(1800);await connect();await ask({...join,distributionPolicy:1,itemRules:1,itemDistribution:1});
  assert.deepEqual(factory,await snapshot());
  const report=await ask({type:'MonitorGet',groupIds:[from,...targets]});
  const view=parseMonitor(report,[from,...targets],factory);
  const group=view.distributions[distributionId];
  console.log(JSON.stringify({snapshot:factory.distributions,sample:group}));
  assert.ok(group.total>atClose);assert.equal(group.total,93);assert.equal(group.recent60,93);
  assert.deepEqual(group.members.map(m=>m.total),[31,31,31]);
  for(const id of targets) assert.equal(view.groups[id].items.find(x=>x.name==='minecraft:iron_ingot').count,31);
  // Source iron no longer in the top three: verify conservation from receipts and destination stock.
  await change(edit({enabled:false}));
  await change({type:'DistributionDel',distributionId});
  assert.ok(factory.pipes.a && factory.pipes.b && factory.pipes.c);
  await change({type:'DistributionAdd',distributionId,distribution});
  const recreated=await ask({type:'MonitorGet',groupIds:[]});
  assert.equal(recreated.distributions[distributionId].total,0);
  await change({type:'PipeDel',pipeId:'a'});
  assert.equal(factory.distributions[distributionId].members.length,2);
  const del=await change({type:'PipeDel',pipeId:'b'});
  assert.deepEqual(del.dissolvedDistributionIds,[distributionId]);
  assert.ok(factory.pipes.c);assert.deepEqual(factory.distributions,{});
  console.log('PASS M8.3 handshake, atomic rollback, full/delta, unattended equal 31/31/31, reconnect, monitor, prune and dissolution');
}finally{clearTimeout(timeout);socket?.terminate();server.kill()}
