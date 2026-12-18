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
 await choose('chest_0',false);await choose('furnace_0');assert.equal(await count(),2);
 await choose('furnace_0');assert.equal(await count(),1);await choose('furnace_0');
 const before=await coords();await button('创建区域').click();
 const name=page.getByLabel('区域名称');await name.fill('冶炼区');await name.press('Enter');await page.waitForTimeout(180);
 await page.screenshot({path:'../../_work/area-open.png'});await fold();
 assert.equal(await page.locator('.react-flow__node-machine').count(),5);assert.equal(await page.locator('.react-flow__edge').count(),2);
 assert.equal(await page.locator('path[id="lab:input"]').count(),0);assert.equal(await page.locator('path[id="lab:output"]').count(),1);
 assert.equal(writes.length,0);await page.reload();await ready();assert.equal(await page.locator('.react-flow__node-machine').count(),5);
 await page.locator('.region-titlebar').getByText('冶炼区',{exact:true}).first().waitFor();
 await drag(page.locator('.region-titlebar'),-40,55);
 assert.equal(writes.length,1);assert.equal(writes[0].requests.length,2);assert(acks[0]?.ok);
 await page.screenshot({path:'../../_work/area-fold.png'});await fold();
 const after=await coords();assert.equal(Object.keys(after).length,7);assert.deepEqual(Object.keys(after).filter(id=>after[id]!==before[id]).sort(),['minecraft:chest_0','minecraft:furnace_0']);
 const search=page.getByLabel('搜索工厂对象');await search.fill('冶炼区');await search.press('Enter');await page.waitForTimeout(320);
 await button('解散区域').click();assert.equal(await page.locator('.react-flow__node-region').count(),0);assert.equal(writes.length,1);assert.deepEqual(await coords(),after);
 await page.keyboard.press('Control+a');assert.equal(await count(),7);await button('网格排列').click();await page.waitForTimeout(380);assert.equal(writes.length,2);assert(acks[1]?.ok);
 assert.deepEqual(errors,[]);console.log('PASS Ctrl toggles, region creation, folded internal/external edges, reload, header drag, search, disband, grid',writes.map(w=>w.requests.length));
}catch(e){console.log(errors,writes.map(w=>[w.type,w.requests?.length]),acks.map(m=>m.ok));await page.screenshot({path:'../../_work/area-error.png'});throw e}finally{await browser.close()}
