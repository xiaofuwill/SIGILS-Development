// Read-only check of this round's approved trial. Never used by the automated reset suite.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {WebSocket} from 'ws';
import {Receiver} from '../apps/server/src/frames.ts';
const extra=process.argv[2]==='--extra';
const origin=extra?'http://127.0.0.1:8283':'http://127.0.0.1:8282';
const relay=extra?'127.0.0.1:3283':'127.0.0.1:3282';
async function extraAssets(){
  const asset=path=>readFile(new URL('../apps/web/dist-extra'+path,import.meta.url));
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
const report=extra?await extraAssets():JSON.parse(await readFile(new URL('../../../../03-测试与验收/r2-legacy/2026-12-17T21-24-54.065Z/results.json',import.meta.url),'utf8'));
if(!extra){assert.equal(report.results.length,11);assert(report.results.every(r=>r.pass&&r.released));}
for(const [path,sha] of Object.entries(report.dist)){
  const response=await fetch(origin+path,{redirect:'error',signal:AbortSignal.timeout(4000)});assert(response.ok);
  assert.equal(createHash('sha256').update(new Uint8Array(await response.arrayBuffer())).digest('hex'),sha);
}
const status=await fetch('http://'+relay+'/lab',{headers:{Origin:origin},redirect:'error',signal:AbortSignal.timeout(4000)});
assert(status.ok);const data=await status.json();assert.equal(data.preset,'default');assert.equal(Object.keys(data.targets).length,8);
const ws=new WebSocket('ws://'+relay+'/',{origin});
const timer=setTimeout(()=>ws.terminate(),10000);
let seq=0;
async function read(type,fields={}){
  const reqId='r2-read-'+(++seq),rx=new Receiver(()=>ws.terminate());
  ws.send(JSON.stringify({type,v:2,reqId,...fields}));
  while(true){const [frame]=await once(ws,'message');const raw=rx.read(frame.toString());if(!raw)continue;
    const msg=JSON.parse(raw);assert.equal(msg.reqId,reqId);assert(msg.ok,msg.message);return msg;}
}
try{
  await once(ws,'open');
  const join=await read('SessionJoin',{sessionId:'LABX',distributionPolicy:1,stockPolicy:1});assert.equal(join.distributionPolicy,1);
  const snapshot=await read('FactoryGet');assert.equal(snapshot.stockPolicy,1);assert.equal(snapshot.distributionPolicy,1);
  const f=snapshot.factory;assert.equal(Object.keys(f.machines).length,9);assert.equal(Object.keys(f.pipes).length,8);
  const sample=async()=> (await read('MonitorGet',{groupIds:[]})).distributions['dist:demo'];
  const a=await sample();await delay(1250);const b=await sample();assert(b.total>a.total);assert.equal(b.members.reduce((s,m)=>s+m.total,0),b.total);
  console.log(JSON.stringify({assetsVerified:Object.keys(report.dist).length,session:'LABX',machines:9,pipes:8,preset:data.preset,mode:f.distributions['dist:demo'].mode,available:b.available,before:a.total,after:b.total,members:b.members.map(m=>m.total),mutations:0}));
}finally{clearTimeout(timer);const closed=once(ws,'close');ws.close();await closed;}
