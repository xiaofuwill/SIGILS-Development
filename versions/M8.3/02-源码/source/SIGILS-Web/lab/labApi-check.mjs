// No listener, workers or browser. Readable simulates a Node request stream.
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {labApi,localOrigin,localHost} from './labApi.ts';

const origin='http://127.0.0.1:18280', host='127.0.0.1:3382';
const commands=[];
let token='';
const api=labApi(3382,(command,done)=>{
  commands.push(command);
  done({ok:true,preset:command.preset ?? 'default'});
  return true;
});
function send(q,expected=200,headers={},method=q?'POST':'GET') {
  const text=q?JSON.stringify(q):'';
  const req=Readable.from([text]);
  req.method=method;
  req.headers={origin,host,'content-type':'application/json','content-length':String(Buffer.byteLength(text)),
    'x-sigils-lab':token,...headers};
  req.setTimeout=()=>{};
  const sent={};
  return new Promise((resolve,reject)=>api(req,{
    setHeader(k,v){sent[k]=v},writeHead(n){sent.status=n},end(body){
      if(expected!==sent.status) return reject(Error('expected '+expected+' got '+sent.status+': '+body));
      if(sent.status===200) assert.equal(sent['Access-Control-Allow-Origin'],origin);
      resolve(JSON.parse(body));
    },destroy:reject,
  }));
}
{
  assert.ok(localHost('localhost:3284',3284) && localOrigin('http://localhost:8284',3284));
  assert.ok(!localOrigin('http://127.0.0.1:8283',3283));
  assert.ok(!localOrigin('http://127.0.0.1:8284',3283) && !localOrigin('http://127.0.0.1:8283',3284));
  assert.ok(!localOrigin(origin,3284) && !localHost('attacker.test:3382',3382));
  await send(null,403,{origin:'https://attacker.test'});
  await send(null,403,{origin:undefined});
  await send(null,403,{host:'attacker.test:3382'});
  await send(null,204,{},'OPTIONS');
  await send(null,405,{},'PUT');
  const initial=await send();
  assert.equal(initial.preset,'default');
  await send({action:'add',amount:100},403);
  token=initial.token;
  assert.match(token,/^[0-9a-f]{48}$/);
  await send({action:'add',amount:100},415,{'content-type':'text/plain'});
  await send({action:'add',amount:100},413,{'content-length':'513'});
  await send({action:'add',amount:100},413,{'transfer-encoding':'chunked'});
  for(const q of [{action:'add',amount:0},{action:'add',amount:1.2},{action:'add',amount:100001},
    {action:'fill',target:'Z'},{action:'consume',enabled:1},{action:'rate',target:'A',rate:1025},
    {action:'online',target:'C',enabled:false,extra:1},{action:'supply',rate:-1},
    {action:'reset',preset:'equal'},{action:'reset',confirm:true,preset:'__proto__'},
    {action:'FactoryGet'}]) await send(q,400);
  assert.equal(commands.length,1);
  const change=await send({action:'reset',preset:'equal',confirm:true});
  assert.equal(change.preset,'equal');
  assert.notEqual(change.token,token);
  await send({action:'add',amount:2},403);
  token=change.token;
  await send({action:'reset',preset:'equal',confirm:true},429);
  for (const q of [{action:'add',amount:100000},{action:'consume',enabled:false},
    {action:'online',target:'H',enabled:true},{action:'fill',target:'C'},
    {action:'clear',target:'source'},{action:'supply',rate:0},{action:'rate',target:'B',rate:1024}]) await send(q);
  assert.equal(commands.length,9);
  for(let i=0;i<11;i++) await send();
  await send(null,429);
  console.log('PASS Lab HTTP origins, host, methods, bounds, confirmation, token rotation, throttling');
}
