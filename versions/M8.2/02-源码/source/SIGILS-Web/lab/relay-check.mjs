import assert from 'node:assert/strict';
import {once} from 'node:events';
import {spawn,spawnSync} from 'node:child_process';
import {WebSocket} from 'ws';
import {Receiver,frames,FRAME} from '../apps/server/src/frames.ts';
const child=spawn(process.execPath,[process.argv[2]??'apps/server/dist/index.js'],{env:{...process.env,PORT:'3381',HOST:'127.0.0.1'},stdio:['ignore','pipe','inherit']});
const clients=[];
const open=async()=>{const c=new WebSocket('ws://127.0.0.1:3381');clients.push(c);await once(c,'open');return c};
const send=(c,m)=>{for(const part of frames(JSON.stringify(m))) c.send(part)};
const read=c=>new Promise((res,rej)=>{
 const rx=new Receiver(()=>rej(Error('expired')));const parts=[];
 const handler=b=>{try{assert.ok(b.length<=FRAME); parts.push(String(b));const full=rx.read(String(b));if(full){c.off('message',handler);res({parts,msg:JSON.parse(full)})}}catch(e){rej(e)}};c.on('message',handler);
});
const timer=setTimeout(()=>{child.kill();throw Error('timeout')},18000);
try {
 const [ready]=await Promise.race([once(child.stdout,'data'),once(child,'exit')]);assert.match(String(ready),/127.0.0.1:3381/);
 const legacy=await open();send(legacy,{type:'SessionCreate',reqId:'old',sessionId:'ABCD'});assert.equal((await once(legacy,'close'))[0],4009);
 for(const type of ['SessionCreate','SessionRejoin','SessionJoin']){
   for(const extra of [{},{stockPolicy:1},{distributionPolicy:1}]) {
     const old=await open();send(old,{v:2,...extra,type,reqId:'old-v2',sessionId:'ABCD'});
     assert.equal((await once(old,'close'))[0],4009);
   }
 }
 const cc=await open(),editor=await open();
 for(const [peer,type] of [[cc,'SessionCreate'],[editor,'SessionJoin']]) {
  const p=read(peer);send(peer,{v:2,stockPolicy:1,distributionPolicy:1,type,reqId:'hi',sessionId:'ABCD'});const {msg}=await p;assert.ok(msg.ok&&msg.v===2&&msg.stockPolicy===1&&msg.distributionPolicy===1);
 }
 const msg={type:'BatchRequest',v:2,reqId:'mix',data:'矿石🔥'.repeat(28000)};
 const received=read(cc);send(editor,msg);const {parts,msg:atCC}=await received;assert.deepEqual(atCC,msg);
 const echo=spawnSync('python',['-X','utf8','lab/frame-loop.py'],{input:parts.join('\n')+'\n',encoding:'utf8',maxBuffer:3000000});assert.equal(echo.status,0,echo.stderr);
 const rx=read(editor);for(const p of echo.stdout.trim().split(/\r?\n/))cc.send(p);
 assert.deepEqual((await rx).msg,msg);
 const close=once(editor,'close');editor.send(parts[0]);editor.send(parts[0]);assert.equal((await close)[0],4008);
 console.log('PASS: standalone relay + TS/Lua UTF8 both ways, legacy rejected, repeated fragment closed, frames',parts.length);
}finally{clearTimeout(timer);for(const c of clients)c.terminate(); child.kill();}
