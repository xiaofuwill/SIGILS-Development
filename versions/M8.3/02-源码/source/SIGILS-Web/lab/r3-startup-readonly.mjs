// Read-only check of this round's approved trial. Never used by the automated reset suite.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {WebSocket} from 'ws';
import {Receiver} from '../apps/server/src/frames.ts';
const origin='http://127.0.0.1:8284';
const relay='127.0.0.1:3284';
async function extraAssets(){
  const asset=path=>readFile(new URL('../apps/web/dist'+path,import.meta.url));
  const html=(await asset('/index.html')).toString();
  const dist={};
  for(const path of ['/index.html',...Array.from(html.matchAll(/(?:src|href)="([/]assets[/][^"]+)"/g),m=>m[1])]){
    const data=await asset(path);
    if(path.endsWith('.js'))assert.deepEqual(data.toString().match(/ws:[/][/]127[.]0[.]0[.]1:[0-9]+/g),['ws://'+relay]);
    dist[path]=createHash('sha256').update(data).digest('hex');
  }
  assert.equal(Object.keys(dist).length,3);
  return {dist};
}
const report=await extraAssets();
for(const [path,sha] of Object.entries(report.dist)){
  const response=await fetch(origin+path,{redirect:'error',signal:AbortSignal.timeout(4000)});assert(response.ok);
  assert.equal(createHash('sha256').update(new Uint8Array(await response.arrayBuffer())).digest('hex'),sha);
}
const status=await fetch('http://'+relay+'/lab',{headers:{Origin:origin},redirect:'error',signal:AbortSignal.timeout(4000)});
assert(status.ok);const data=await status.json();assert.equal(data.preset,'r3line');assert.equal(data.round,0);assert.equal(data.running,false);assert.equal(Object.keys(data.targets).length,8);
const ws=new WebSocket('ws://'+relay+'/',{origin});
const timer=setTimeout(()=>ws.terminate(),10000);
let seq=0;
async function read(type,fields={}){
  const reqId='r3-read-'+(++seq),rx=new Receiver(()=>ws.terminate());
  ws.send(JSON.stringify({type,v:2,reqId,...fields}));
  while(true){const [frame]=await once(ws,'message');const raw=rx.read(frame.toString());if(!raw)continue;
    const msg=JSON.parse(raw);assert.equal(msg.reqId,reqId);assert(msg.ok,msg.message);return msg;}
}
try{
  await once(ws,'open');
  const join=await read('SessionJoin',{sessionId:'LABX',distributionPolicy:1,itemRules:1,itemDistribution:1,stockPolicy:1});assert.equal(join.distributionPolicy,1);assert.equal(join.itemDistribution,1);
  const snapshot=await read('FactoryGet',{stockPolicy:1,distributionPolicy:1,itemRules:1,itemDistribution:1});assert.equal(snapshot.stockPolicy,1);assert.equal(snapshot.distributionPolicy,1);assert.equal(snapshot.itemDistribution,1);
  const f=snapshot.factory;assert.equal(Object.keys(f.machines).length,9);assert.equal(Object.keys(f.pipes).length,8);
  const ids=['minecraft:iron_ingot','minecraft:coal'];
  const counts=inv=>ids.map(id=>inv.items[id]);
  assert.deepEqual(counts(data.source),[200,80]);assert.deepEqual(counts(data.targets.A),[12,4]);
  assert.equal(f.groups['create:item_vault_82:g1'].ranges[0][2],63000);
  assert.deepEqual(Object.keys(f.pipes).filter(id=>f.pipes[id].enabled!==false),['lab:A']);
  assert.deepEqual(f.pipes['lab:A'].itemRules.map(r=>r.itemId),ids);
  const sample=await read('MonitorGet',{groupIds:[],itemPipeId:'lab:A'});
  assert.deepEqual(sample.itemDetails.rows.map(r=>r.total),[0,0]);
  await delay(600);
  const last=await fetch('http://'+relay+'/lab',{headers:{Origin:origin},signal:AbortSignal.timeout(4000)});
  assert(last.ok);const after=await last.json();assert.equal(after.round,0);assert.equal(after.running,false);
  console.log(JSON.stringify({session:'LABX',assetsVerified:Object.keys(report.dist).length,machines:9,pipes:8,slots:63000,preset:after.preset,round:after.round,running:after.running,enabled:['lab:A'],source:counts(after.source),targetA:counts(after.targets.A),mutations:0}));
}finally{clearTimeout(timer);const closed=once(ws,'close');ws.close();await closed;}
