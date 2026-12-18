import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
const live=process.argv[2];
const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1620,height:960}});
const errors=[],samples=[],reads=[];
page.setDefaultTimeout(17000);
page.on('pageerror',e=>errors.push(e.message));
page.on('websocket',s=>{
  s.on('framesent',({payload})=>{if(String(payload).startsWith('{'))reads.push(JSON.parse(payload).type)});
  s.on('framereceived',({payload})=>{if(String(payload).startsWith('{')){const m=JSON.parse(payload);if(m.type==='MonitorSample')samples.push(m);if(m.ok===false)errors.push(m.message)}});
});
const id=live?'create:creative_crate_50:g1':'minecraft:chest_0:g1';
const group=page.locator('.react-flow__node[data-id="'+id+'"]');
const output=live?'../../04-真机214/':'../../_work/';
try {
 if(!live)await page.addInitScript(()=>{window.WebSocket=class extends WebSocket{constructor(){super('ws://127.0.0.1:3382/')}}});
 await page.goto('http://127.0.0.1:'+(live?18276:18280)+'/');
 if(live){await page.locator('input.filter-input').first().fill('ws://127.0.0.1:30276');await page.locator('#session-code').fill(live);await page.locator('#session-code').press('Enter')}
 await page.getByText('在线 · 已连接',{exact:true}).waitFor();
 await page.locator('.stock-toggle').click();
 await group.locator('.stock-count').first().waitFor();
 const summary=await group.innerText();console.log(summary);
 assert.ok(summary.includes(live?'64':'96'));
 if(!live)assert.ok(summary.includes('其他 2 种')&&summary.includes('铁锭'));
 else assert.ok(summary.includes('金锭'));
 await page.waitForFunction(id=>document.querySelector('.react-flow__node[data-id="'+id+'"]')?.getBoundingClientRect().width>125,id);
 await group.screenshot({path:output+'stock.png'});
 const route=live?'trial':'lab:input';
 const edge=page.locator('.react-flow__edge:has(path[id="'+route+'"])');
 await edge.locator('.react-flow__edge-text').first().click({force:true});
 await page.locator('details.pipe-stats dd').first().waitFor();
 if(live)await edge.locator('.pipe-flow').first().waitFor({state:'attached'});
 console.log(await page.locator('details.pipe-stats').innerText());
 await page.screenshot({path:output+'monitor.png'});
 if(live){await page.waitForFunction(()=>document.querySelector('details.pipe-stats')?.innerText.includes('禁用'),null,{timeout:42000});}
 await page.locator('details.pipe-stats summary').click();assert.equal(await page.locator('details.pipe-stats').getAttribute('open'),null);
 await page.locator('.stock-toggle').click();await group.locator('.group-slot').first().waitFor();
 assert.ok(reads.every(k=>['MonitorGet','FactoryGet','SessionJoin'].includes(k)),JSON.stringify(reads));assert.deepEqual(errors,[]);
 console.log('OK',samples.length,samples.at(-1)?.pipes?.[route]);
} catch(e){await page.screenshot({path:output+'monitor-error.png'});console.log(errors,samples.at(-1),reads.slice(-5));throw e}
finally{await writeFile(output+'monitor-samples.json',JSON.stringify(samples));await browser.close()}
