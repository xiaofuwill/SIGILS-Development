import WebSocket from 'ws';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {Receiver} from '../apps/server/src/frames.ts';
for(const port of [3382,3383]){
 const socket=new WebSocket('ws://127.0.0.1:'+port+'/');await once(socket,'open');
 const rx=new Receiver(()=>socket.close());
 async function ask(type,body={}){
  const reqId=crypto.randomUUID();socket.send(JSON.stringify({v:2,stockPolicy:1,distributionPolicy:1,itemRules:1,itemDistribution:1,reqId,type,...body}));
  for(;;){const [raw]=await once(socket,'message');const text=rx.read(raw.toString());if(text!==undefined){const m=JSON.parse(text);assert.equal(m.reqId,reqId);return m}}
 }
 try{
  assert((await ask('SessionJoin',{sessionId:'LABX'})).ok);
  const before=(await ask('FactoryGet')).factory;
  assert.equal(Object.keys(before.machines).length,port===3383?50:7);
  for(const [type,key,id,edits] of [['MachineEdit','machineId','minecraft:chest_0',{x:2049,y:155}],['PipeEdit','pipeId','lab:input',{priority:673}]]){
   const requests=[id,'does-not-exist'].map(v=>({type,reqId:crypto.randomUUID(),[key]:v,edits}));
   const result=await ask('BatchRequest',{requests});assert.equal(result.ok,false);
   assert.deepEqual((await ask('FactoryGet')).factory,before);console.log('PASS',port,type,'rejected second child, full factory unchanged');
  }
 }finally{rx.clear();socket.close()}
}
