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
const chest='minecraft:chest_0';
try {
  await call('SessionJoin',{sessionId:'LABX'});
  await call('MachineEdit',{machineId:chest,edits:{x:40,y:340}});
  await call('MachineEdit',{machineId:'minecraft:furnace_0',edits:{x:93,y:850}});
} finally {cc.close();await once(cc,'close');}
const edge=await chromium.launch({channel:'msedge',headless:true});
try {
 const page=await edge.newPage({viewport:{width:1440,height:900}});
 page.setDefaultTimeout(4800);
 const writes=[],errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('websocket',ws=>{assert.equal(ws.url(),host+'/');ws.on('framesent',r=>{
   if(!String(r.payload).startsWith('{'))return;
   const req=JSON.parse(String(r.payload));if(!['SessionJoin','FactoryGet'].includes(req.type))writes.push(req);
 })});
 await page.addInitScript(test=>{window.WebSocket=class extends WebSocket{constructor(){super(test)}}},host);
 await page.goto('http://127.0.0.1:18216/');
 await page.getByText('在线 · 已连接',{exact:true}).waitFor();
 const pipe=page.locator('.react-flow__edge').filter({hasText:'minecraft:iron_ore'});
 await pipe.waitFor();
 const frame=page.locator('.react-flow__node-machine[data-id="'+chest+'"]');
 const group=page.locator('.react-flow__node-group[data-id="'+chest+':g1"]');
 const settle=async()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 await page.waitForFunction(()=>document.querySelector('.react-flow__viewport').style.transform.includes('scale(0.'));
 await settle();
 // Actual zoom and pan, for a close-up at normal editing scale.
 await page.getByRole('button',{name:'隐藏面板'}).click();
 const locate=page.getByRole('textbox',{name:'搜索工厂对象'});
 await locate.fill('lab:input');
 await page.getByRole('button',{name:/管道.*lab:input/}).click();
 await page.waitForFunction(()=>document.querySelector('.react-flow__viewport').style.transform.includes('scale(1.15)'));
 await settle();
 await page.getByRole('button',{name:'显示面板'}).click();
 const measure=()=>page.locator('.react-flow__edge').evaluateAll(edges=>edges.map(e=>{
   const p=e.querySelector('.react-flow__edge-path'),r=e.querySelector('.react-flow__edge-textbg').getBoundingClientRect();
   const pt=p.getPointAtLength(p.getTotalLength()/2).matrixTransform(p.getScreenCTM());
   return {label:e.textContent,d:p.getAttribute('d'),delta:Math.hypot(pt.x-r.x-r.width/2,pt.y-r.y-r.height/2)};
 }));
 const checks=await measure();console.log('offsets',checks.map(c=>[c.label,c.delta]));
 const direct=checks.find(c=>c.label.includes('iron_ore')); console.log('direct',direct);
 assert.equal(direct.d.split('L').length,2);assert.ok(checks.every(c=>c.delta<1));
 await page.mouse.click(380,120); await pipe.locator('.react-flow__edge-textbg').click();
 await page.getByRole('button',{name:'删除管道'}).waitFor();
 await frame.waitFor({state:'visible'});
 const box=await frame.boundingBox();const zoom=box.width/298;
 const clip={x:Math.floor(box.x-25),y:Math.floor(box.y+55),width:Math.ceil(box.width+55),height:Math.ceil(615*zoom)};
 await page.mouse.click(380,120);await frame.waitFor({state:'visible'});await settle();
 await page.screenshot({path:'../straight-check.png',clip});
 // Click the actual pipe in the top margin within the machine, not the node.
 const wire=await pipe.locator('.react-flow__edge-path').evaluate(p=>{const pt=p.getPointAtLength(p.getTotalLength()-11).matrixTransform(p.getScreenCTM());return {x:pt.x,y:pt.y}});
 await page.mouse.click(380,120);await page.mouse.click(wire.x,wire.y);await page.getByRole('button',{name:'删除管道'}).waitFor();
 await frame.waitFor({state:'visible'});await settle();
 await page.mouse.click(box.x+8*zoom,box.y+110*zoom);await settle();
 await page.mouse.click(box.x+40*zoom,box.y+80*zoom);await settle();
 assert.equal(writes.length,0,'clicking machine or group must not send edits');
 for(const [side,rx,ry,dx,dy] of [['left',8,115,19,0],['right',290,115,-19,0],['bottom',65,222,0,15],['top',75,45,0,-15]]){
   const b=await frame.boundingBox(),g=await group.boundingBox();const x=b.x+rx*zoom,y=b.y+ry*zoom;
   await frame.waitFor({state:"visible"});
   const hit=await page.evaluate(([x,y])=>document.elementFromPoint(x,y).closest('.react-flow__node')?.dataset.id,[x,y]);
   if (hit!==chest) console.log(side,b,zoom,await page.evaluate(([x,y])=>document.elementsFromPoint(x,y).map(n=>[n.tagName,n.getAttribute('class')]),[x,y]));
   assert.equal(hit,chest,side+' hit '+hit);
   const before=writes.length;
   await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+dx,y+dy,{steps:12});await page.mouse.up();await settle();
   const after=await frame.boundingBox(),child=await group.boundingBox();
   console.log(side,writes.at(-1)?.type,after.x-b.x,after.y-b.y);
   assert.equal(writes.length,before+1);assert.equal(writes.at(-1).type,'MachineEdit');assert.equal(writes.at(-1).machineId,chest);
   assert.ok(Math.abs(after.x-b.x-dx)<1 && Math.abs(after.y-b.y-dy)<1);
   assert.ok(Math.abs(child.x-g.x-dx)<1 && Math.abs(child.y-g.y-dy)<1);
 }
 await group.locator('.group-fold').click();await group.locator('.group-meta').waitFor();await settle();
 console.log('All writes',JSON.stringify(writes));assert.equal(writes.length,4);assert.deepEqual(errors,[]);
 console.log('PASS: 4 machine-only moves, child follows, fold works, pipe clickable inside frame.');
} finally {await edge.close()}
