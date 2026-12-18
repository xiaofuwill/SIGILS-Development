import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1620,height:1000}});page.setDefaultTimeout(5200);
const errors=[],writes=[],acks=[];
page.on('pageerror',e=>errors.push(e.message));page.on('websocket',s=>{
 s.on('framesent',({payload})=>{if(String(payload).startsWith('{')){const m=JSON.parse(payload);if(!['SessionJoin','FactoryGet','MonitorGet'].includes(m.type))writes.push(m)}});
 s.on('framereceived',({payload})=>{if(String(payload).startsWith('{')){const m=JSON.parse(payload);if(m.respondingTo==='BatchRequest')acks.push(m);if(m.ok===false)errors.push(m.message)}});
});
const ready=async()=>{await page.getByText('在线 · 已连接',{exact:true}).waitFor();await page.waitForTimeout(400)};
const label=id=>page.locator('[data-id="minecraft:'+id+'"] .machine-title');
const button=name=>page.getByRole('button',{name,exact:true});
const count=()=>page.locator('.react-flow__node-machine.selected').count();
const choose=async(id,ctrl=true)=>{await label(id).click({modifiers:ctrl?['Control']:[]})};
const fold=async()=>{await page.locator('.region-fold').click();await page.waitForTimeout(250)};
const drag=async(el,dx,dy)=>{const b=await el.boundingBox(),x=b.x+12,y=b.y+b.height/2;await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+dx,y+dy,{steps:10});await page.mouse.up();await page.waitForTimeout(450)};
const coords=()=>page.evaluate(()=>Object.fromEntries([...document.querySelectorAll('.react-flow__node-machine')].map(n=>[n.dataset.id,n.style.transform])));
try{
 await page.addInitScript(()=>{window.WebSocket=class extends WebSocket{constructor(){super('ws://127.0.0.1:3382/')}}});
 await page.goto('http://127.0.0.1:18280/');await ready();
 const machines=page.locator('.react-flow__node-machine');
 const checkClear=async()=>{
   await page.waitForTimeout(320);
   const collisions=await machines.evaluateAll(ns=>ns.flatMap((a,i)=>ns.slice(i+1).filter(b=>{
     const x=a.getBoundingClientRect(),y=b.getBoundingClientRect();
     return x.left<y.right-.1 && x.right>y.left+.1 && x.top<y.bottom-.1 && x.bottom>y.top+.1;
   }).map(b=>[a.dataset.id,b.dataset.id])));
   assert.deepEqual(collisions,[]);
 };
 const replay=async(join)=>{
   const from=await label('chest_1').boundingBox(),to=await label('barrel_0').boundingBox();
   await page.mouse.move(from.x+8,from.y+from.height/2);await page.mouse.down();
   await page.mouse.move(to.x+18,to.y+to.height/2,{steps:16});
   await page.waitForTimeout(240);
   if(join){
     await page.locator('.region-join-target').waitFor();
     assert.equal(await page.locator('.machine-node.is-drop-target').count(),0);
     await page.screenshot({path:'../../_work/join-preview.png'});
   }else await page.locator('.machine-node.is-drop-target').waitFor();
   await page.mouse.up();await page.waitForTimeout(600);
 };
 await choose('barrel_0',false);await choose('chest_1');await button('创建区域').click();
 await page.locator('.region-members button').filter({hasText:'备用箱'}).click();
 assert.equal(await page.locator('.region-members button').count(),1);
 await replay(true);
 assert.deepEqual(writes.map(w=>w.type),['MachineEdit']);assert.equal(await machines.count(),7);
 assert.equal(await page.locator('.region-members button').count(),2);await checkClear();
 await page.screenshot({path:'../../_work/join-saved.png'});
 await page.reload();await ready();assert.match(await page.locator('.region-size').innerText(),/2 台/);
 await replay(false);assert.deepEqual(writes.map(w=>w.type),['MachineEdit','MachineMerge']);
 assert.equal(await machines.count(),6);console.log('PASS removed -> join only -> persist -> same-region merge');
 await page.keyboard.press('Escape');await page.keyboard.press('Control+a');assert.equal(await count(),6);
 for(const action of ['grid','left','centerX','right','top','centerY','bottom','distributeX','distributeY','grid']){
   await page.locator('[data-action="'+action+'"]').click();await checkClear();
   const visible=await machines.evaluateAll(ns=>ns.every(n=>{const b=n.getBoundingClientRect();return b.y>=120 && b.bottom<innerHeight-36 && b.x>=302 && b.right<innerWidth-302}));
   assert(visible,'selection clipped: '+action);
   if(action==='left')await page.screenshot({path:'../../_work/aligned-column.png'});
 }
 assert.deepEqual(errors,[]);console.log('PASS all nine toolbar actions; no overlaps',writes.map(w=>w.type));
}catch(e){console.log(errors,writes.map(w=>w.type));await page.screenshot({path:'../../_work/replay-failure.png'});throw e}finally{await browser.close()}
