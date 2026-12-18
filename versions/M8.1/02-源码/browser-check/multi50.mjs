import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1700,height:1050}});
const writes=[],replies=[],errors=[],snapshots=[];page.setDefaultTimeout(6500);
page.on('pageerror',e=>errors.push(e.message));page.on('websocket',s=>{
  s.on('framesent',({payload})=>{if(String(payload).startsWith('{')){const m=JSON.parse(payload);if(!['SessionJoin','FactoryGet','MonitorGet'].includes(m.type))writes.push(m)}});
  s.on('framereceived',({payload})=>{if(String(payload).startsWith('{')){const m=JSON.parse(payload);if(m.factory)snapshots.push(m.factory.machines);if(m.respondingTo==='BatchRequest')replies.push(m);if(!m.ok&&m.type==='ConfirmationResponse')errors.push(m.message)}});
});
const ready=async()=>{await page.getByText('在线 · 已连接',{exact:true}).waitFor();await page.waitForFunction(()=>document.querySelectorAll('.react-flow__node-machine').length===50);await page.waitForTimeout(390)};
const coords=()=>page.evaluate(()=>Object.fromEntries([...document.querySelectorAll('.react-flow__node-machine')].map(n=>{const m=new DOMMatrix(n.style.transform);return [n.dataset.id,[m.e,m.f]]})));
const drag=async(x,y,X,Y)=>{await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(X,Y,{steps:12});await page.mouse.up()};
const chosen=()=>page.locator('.react-flow__node-machine.selected').count();
try{
 await page.addInitScript(()=>{window.WebSocket=class extends WebSocket{constructor(){super('ws://127.0.0.1:3383/')}}});
 await page.goto('http://127.0.0.1:18280/');await ready();
 await page.getByRole('button',{name:'隐藏面板'}).click();const before=await coords();
 const frame=await page.evaluate(()=>{const boxes=[...document.querySelectorAll('.react-flow__node-machine')].map(e=>e.getBoundingClientRect());return [Math.min(...boxes.map(b=>b.x))-8,Math.min(...boxes.map(b=>b.y))-8,Math.max(...boxes.map(b=>b.right))+8,Math.max(...boxes.map(b=>b.bottom))+8]});
 assert.equal(await page.evaluate(([x,y])=>document.elementFromPoint(x,y)?.classList.contains('react-flow__pane'),frame),true);
 await page.keyboard.down('Control');await drag(...frame);await page.keyboard.up('Control');await page.waitForTimeout(130);
 assert.equal(await chosen(),50);assert.equal(await page.locator('.react-flow__node-group.selected').count(),0);
 const center=async()=>{const r=await page.locator('.multi-count').boundingBox();assert(Math.abs(r.x+r.width/2-page.viewportSize().width/2)<1.5,'count not centered')};await center();
 await page.screenshot({path:'../../_work/selected-50.png'});
 const title=page.locator('[data-id="minecraft:chest_121"] .machine-title');const b=await title.boundingBox();
 await drag(b.x+5,b.y+2,b.x+50,b.y+27);await page.waitForTimeout(750);
 assert.equal(writes.length,1);assert.equal(writes[0].type,'BatchRequest');assert.equal(writes[0].requests.length,50);assert(writes[0].requests.every(r=>r.type==='MachineEdit'));
 assert.equal(replies[0]?.ok,true,JSON.stringify(errors));const after=await coords();
 const offsets=writes[0].requests.map(({machineId:id,edits})=>[edits.x-snapshots[0][id].x,edits.y-snapshots[0][id].y]);
 assert(offsets[0].every(d=>Math.abs(d)>1));
 for(const d of offsets)for(const i of [0,1])assert(Math.abs(d[i]-offsets[0][i])<1e-8);
 for(const id of Object.keys(before))for(const i of [0,1])assert(Math.abs(after[id][i]-before[id][i]-offsets[0][i])<0.02);
 await page.keyboard.press('Delete');await page.keyboard.press('Escape');assert.equal(await chosen(),0);await page.keyboard.press('Control+a');assert.equal(await chosen(),50);
 await page.mouse.click(150,250);assert.equal(await chosen(),0);assert.equal(writes.length,1);
 await page.reload();await ready();assert.deepEqual(await coords(),after);for(const {machineId:id,edits} of writes[0].requests){assert.equal(snapshots[1][id].x,edits.x);assert.equal(snapshots[1][id].y,edits.y)}assert.equal(await page.locator('[data-id="minecraft:chest_143:g1"] .group-slot').count(),64);
 await page.keyboard.press('Control+a');for(const width of [1280,840,420]){await page.setViewportSize({width,height:840});await center();const r=await page.locator('.multi-toolbar').boundingBox();assert(r.x>=0&&r.x+r.width<=width+1)}
 assert.deepEqual(errors,[]);console.log('PASS 50 machines: Ctrl marquee, rigid translation, 1 batch/50 edits, Delete ignored, Esc, Ctrl+A, blank, reload, 63+1',offsets[0]);
}catch(e){console.log(errors,writes.map(w=>[w.type,w.requests?.length]),replies.map(m=>m.ok));await page.screenshot({path:'../../_work/multi50-error.png'});throw e}finally{await browser.close()}
