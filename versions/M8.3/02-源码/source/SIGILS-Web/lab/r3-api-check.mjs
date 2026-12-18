// Pure in-memory HTTP streams. No socket, child process, browser, or timer.
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { labApi } from './labApi.ts';

const origin='http://127.0.0.1:8284', host='127.0.0.1:3284';
function fixture() {
  const commands=[];
  const api=labApi(3284,(command,done)=>{
    commands.push(command);
    done({ok:true});
    return true;
  });
  async function send(body,token='',expected=200) {
    const text=body ? JSON.stringify(body) : '';
    const req=Readable.from([text]);
    req.method=body ? 'POST':'GET';
    req.headers={origin,host,'x-sigils-lab':token,'content-type':'application/json',
      'content-length':String(Buffer.byteLength(text))};
    req.setTimeout=()=>{};
    const {code,result}=await new Promise((resolve,reject)=>api(req,{
      setHeader(){},writeHead(n){this.code=n},end(s){resolve({code:this.code,result:s})},destroy:reject,
    }));
    assert.equal(code,expected,text);
    return JSON.parse(result);
  }
  return {commands,send};
}
for (const preset of ['r3line','r3equal','r3weighted','r3roundRobin','r3balance','r3overflow','r3limit','r3fault']) {
  const {commands,send}=fixture();
  const {token}=await send();
  await send({action:'reset',preset},token,400);
  const fresh=await send({action:'reset',preset,confirm:true},token);
  assert.notEqual(fresh.token,token);
  await send({action:'step'},token,403);
  assert.deepEqual(commands,[{action:'status'},{action:'reset',preset,confirm:true}]);
}
const {send,commands}=fixture();
const {token}=await send();
const add={action:'add',target:'source',itemId:'minecraft:iron_ingot',amount:16};
for (const body of [
  {action:'step',amount:1},{action:'run',enabled:true},{action:'pause',target:'B'},
  {action:'fault'},{action:'failSave'},{action:'inspect'},{action:'reset',preset:'r3private',confirm:true},
  {...add,target:'minecraft:barrel_1'},{...add,itemId:'foo:bar',extra:0},
  ...['',null,12,'a:','stone','x:a:b','foo:BAD','mod:bad id','mod:中文','x:'+'z'.repeat(255)].map(itemId=>({...add,itemId})),
  ...[0,-1,1.25,'2',100001,null].map(amount=>({...add,amount})),
  {...add,action:'clear'},{...add,action:'consume',enabled:true},
]) await send(body,token,400);
assert.deepEqual(commands,[{action:'status'}]);
const accepted=[{action:'step'},{action:'run'},{action:'pause'},add,
  {...add,target:'H',itemId:'test:a.b-c/d_0',amount:100000},
  {...add,action:'consume',target:'B',amount:1},
  {action:'clear',target:'source',itemId:'x:'+'z'.repeat(254)},
  {action:'online',target:'A',enabled:false}];
for(const body of accepted) await send(body,token);
assert.deepEqual(commands.slice(1),accepted);
console.log('PASS R3 HTTP exact schemas, 8 presets, confirmation, rotated tokens, ID bounds, no fault API');
