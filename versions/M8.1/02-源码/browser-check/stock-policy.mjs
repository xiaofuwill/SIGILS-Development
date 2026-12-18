// Run only against a fresh disposable SIGILS_E2E=1 Lab on loopback.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1620,height:1000}});
page.setDefaultTimeout(12500);
const errors=[],edits=[],samples=[],replies=[];
page.on('pageerror',e=>errors.push(e.message));
page.on('websocket',s=>{
 assert.equal(s.url(),'ws://127.0.0.1:3382/');
 s.on('framesent',({payload})=>{if(String(payload).startsWith('{')){const x=JSON.parse(payload);if(x.type==='PipeEdit')edits.push(x)}});
 s.on('framereceived',({payload})=>{if(String(payload).startsWith('{')){const x=JSON.parse(payload);if(x.ok===false)errors.push(x.message);if(x.type==='MonitorSample')samples.push(x);if(x.respondingTo==='PipeEdit')replies.push(x)}});
});
const by=id=>page.locator('#pipe-'+id);
const open=async()=>{
 await page.getByText('在线 · 已连接',{exact:true}).waitFor();
 await page.locator('.react-flow__edge:has(path[id="lab:input"]) .react-flow__edge-text').first().click({force:true});
 if(!await by('policy').evaluate(el=>el.open))await by('policy').locator('summary').click();
};
try {
 await page.addInitScript(()=>{window.WebSocket=class extends WebSocket{constructor(){super('ws://127.0.0.1:3382/')}}});
 await page.goto('http://127.0.0.1:18280/');await open();
 await by('refill-enabled').check();await by('refill-below').fill('16');await by('refill-to').fill('16');
 await by('stock-item').fill('minecraft:iron_ingot');await by('save').click();await page.locator('p.error').first().waitFor();assert.equal(edits.length,0);
 await by('refill-to').fill('64');await by('reserve-enabled').check();await by('reserve').fill('32');
 await by('interval-enabled').check();await by('interval-ticks').fill('20');
 await page.locator('.transport-controls input[type=number]').last().fill('32');await by('filter').fill('');await by('save').click();
 await page.waitForFunction(()=>!document.querySelector('#pipe-save')?.disabled);
 assert.equal(edits.length,1);assert.equal(replies.length,1);assert.ok(replies[0].ok);
 await page.reload();await open();
 for(const [id,val] of Object.entries({'stock-item':'minecraft:iron_ingot','reserve':'32','interval-ticks':'20','refill-to':'64','refill-below':'16'}))assert.equal(await by(id).inputValue(),val);
 await page.locator('.stock-toggle').click();
 await page.waitForFunction(()=>document.querySelector('[data-id="minecraft:furnace_0:g1"] .stock-count')?.innerText.includes('64'));
 const row=samples.at(-1).pipes['lab:input'];assert.equal(row.total,64);assert.equal(row.last,32);
 assert.ok(samples.some(s=>s.groups['minecraft:chest_0:g1']?.items.some(i=>i.name==='minecraft:iron_ingot'&&i.count===32)));
 await by('policy').evaluate(el=>el.scrollIntoView({block:'center'}));
 await page.screenshot({path:'../../_work/stock-demo.png'});
 await by('policy').screenshot({path:'../../M8.0-智能物流.png'});
 for(const id of ['reserve-enabled','refill-enabled','interval-enabled'])await by(id).uncheck();
 await by('save').click();await page.waitForFunction(()=>!document.querySelector('#pipe-save')?.disabled);
 assert.deepEqual(edits[1].edits,{stockItem:'',refillBelow:0,refillTo:0,reserve:0,intervalTicks:0});assert.equal(replies.length,2);
 assert.deepEqual(errors,[]);console.log('PASS validation, edit, reconnect, 96 -> 32 + 64, clear',row);
} catch(e){console.log(errors,edits,replies,samples.at(-1)?.pipes);await page.screenshot({path:'../../_work/stock-error.png'});throw e} finally {await browser.close()}
