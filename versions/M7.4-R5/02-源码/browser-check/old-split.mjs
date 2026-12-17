import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import WebSocket from '../source/SIGILS-Web/node_modules/ws/wrapper.mjs';
// This dedicated controller is separate from the user's 3197 editor.
const host='ws://127.0.0.1:3198';
const cc=new WebSocket(host); await once(cc,'open');
async function call(type, fields={}) {
  cc.send(JSON.stringify({type,reqId:crypto.randomUUID(),...fields}));
  const [raw]=await once(cc,'message');const r=JSON.parse(raw.toString());assert.ok(r.ok,JSON.stringify(r));return r;
}
try {
 await call('SessionJoin',{sessionId:'LABX'});
 await call('GroupEdit',{groupId:'minecraft:barrel_0:g2',edits:{x:246,y:63}});
 const {factory}=await call('FactoryGet');
 assert.equal(factory.groups['minecraft:barrel_0:g2'].x,246);
} finally {cc.close();await once(cc,'close')}
const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1600,height:980}});
page.setDefaultTimeout(5000);
const writes=[],errors=[];
page.on('pageerror',e=>errors.push(e.message));
page.on('websocket',ws=>{assert.equal(ws.url(),'ws://127.0.0.1:3198/');ws.on('framesent',f=>{
 if(!String(f.payload).startsWith('{'))return;
 const req=JSON.parse(String(f.payload)); if(!['SessionJoin','FactoryGet'].includes(req.type))writes.push(req);
})});
await page.addInitScript(()=>{window.WebSocket=class extends WebSocket{constructor(){super('ws://127.0.0.1:3198')}}});
const id='minecraft:barrel_0';
const machine=page.locator('.react-flow__node-machine[data-id="'+id+'"]');
const group=n=>page.locator('.react-flow__node-group[data-id="'+id+':g'+n+'"]');
const slot=n=>group(1).locator('[aria-label="'+id+' · '+n+'"]');
const settle=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
const check=async n=>{
 await group(n).waitFor();await settle();
 // Measure in one browser frame, including during initial fitView.
 const [parent,...all]=await page.evaluate(({id,n})=>Array.from({length:n+1},(_,i)=>{
   const key=i?id+':g'+i:id;
   return document.querySelector('.react-flow__node[data-id="'+key+'"]').getBoundingClientRect().toJSON();
 }),{id,n});
 const boxes=[];
 for(let i=1;i<=n;i++){
   const b=all[i-1];
   assert.ok(b.x>=parent.x && b.y>=parent.y && b.x+b.width<parent.x+parent.width && b.y+b.height<parent.y+parent.height,JSON.stringify({parent,b}));
   for(const a of boxes) assert.ok(b.x>=a.x+a.width+1||b.y>=a.y+a.height+1||a.x>=b.x+b.width+1||a.y>=b.y+b.height+1,JSON.stringify({a,b}));
   boxes.push(b);
 }
 console.log('contained, separate:',n,boxes.map(b=>[Math.round(b.x-parent.x),Math.round(b.y-parent.y)]));
 return boxes;
};
try {
 await page.goto('http://127.0.0.1:18216/');
 await page.getByText('在线 · 已连接',{exact:true}).waitFor();
 await check(4);
 await page.reload();await page.getByText('在线 · 已连接',{exact:true}).waitFor();await check(4);
 assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);console.log('PASS existing overlap repaired on load and refresh with no writes');
} finally {await browser.close()}
