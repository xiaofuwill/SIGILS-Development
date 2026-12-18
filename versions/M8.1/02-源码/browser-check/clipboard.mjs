import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1620,height:1000}});page.setDefaultTimeout(6000);
const errors=[],writes=[],acks=[];
page.on('pageerror',e=>errors.push(e.message));page.on('websocket',s=>{
 s.on('framesent',({payload})=>{if(String(payload).startsWith('{')){const m=JSON.parse(payload);if(!['SessionJoin','FactoryGet','MonitorGet'].includes(m.type))writes.push(m)}});
 s.on('framereceived',({payload})=>{if(String(payload).startsWith('{')){const m=JSON.parse(payload);if(m.respondingTo==='BatchRequest')acks.push(m);if(m.ok===false)errors.push(m.message)}});
});
const ready=async()=>{await page.getByText('在线 · 已连接',{exact:true}).waitFor();await page.waitForTimeout(400)};
const pipe=async(id,ctrl=false)=>{await page.locator('.react-flow__edge:has(path[id="lab:'+id+'"]) .react-flow__edge-text').first().click({modifiers:ctrl?['Control']:[],force:true})};
const priority=page.locator('.transport-controls input[type=number]').first();
const save=async()=>{await page.locator('#pipe-save').click();await page.waitForTimeout(350)};
try{
 await page.addInitScript(()=>{window.WebSocket=class extends WebSocket{constructor(){super('ws://127.0.0.1:3382/')}}});
 await page.goto('http://127.0.0.1:18280/');await ready();await pipe('input');
 await priority.fill('37');await save();await page.keyboard.press('Control+c');await page.locator('.clip-summary').waitFor();
 await priority.fill('24');await save();await pipe('output');await page.keyboard.press('Control+v');
 assert.equal(await priority.inputValue(),'37');assert.equal(writes.length,2);await page.locator('#pipe-filter').focus();await page.keyboard.press('Control+a');assert.equal(await page.locator('.multi-toolbar').count(),0);
 await pipe('fluid',true);await page.locator('#pipe-paste').click();assert.equal(await page.locator('#pipe-batch-save').count(),0);assert.equal(writes.length,2);
 await pipe('output');await pipe('input',true);await page.keyboard.press('Control+v');await page.locator('#pipe-batch-save').waitFor();assert.equal(writes.length,2);
 await page.screenshot({path:'../../_work/clipboard.png'});await page.locator('#pipe-batch-save').click();await page.waitForTimeout(540);
 assert.equal(writes.length,3);assert.equal(writes[2].type,'BatchRequest');assert.equal(writes[2].requests.length,2);
 for(const r of writes[2].requests){assert.equal(r.type,'PipeEdit');assert.equal(r.edits.priority,37);for(const k of ['id','nickname','enabled','from','to'])assert(!(k in r.edits));}
 assert.equal(acks[0]?.ok,true);await page.reload();await ready();for(const id of ['input','output']){await pipe(id);assert.equal(await priority.inputValue(),'37')}
 await priority.fill('19');await save();await page.locator('#pipe-copy').click();await pipe('input');await page.locator('#pipe-paste').click();assert.equal(writes.length,4);await save();assert.equal(writes.length,5);assert.equal(writes[4].type,'PipeEdit');assert.deepEqual(writes[4].edits,{priority:19});
 assert.deepEqual(errors,[]);console.log('PASS Ctrl+C/V, single draft, input shortcut isolation, mixed rejection, batch 2 edits, reload');
}catch(e){console.log(errors,writes,acks.map(m=>m.ok));await page.screenshot({path:'../../_work/clip-error.png'});throw e}finally{await browser.close()}
