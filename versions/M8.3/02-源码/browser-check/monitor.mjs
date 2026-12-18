import {openCase, url} from './isolated.mjs';
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
const {page,output}=await openCase(import.meta.url,{width:1620,height:960});
const errors=[],samples=[],reads=[];
page.setDefaultTimeout(17000);
page.on('pageerror',e=>errors.push(e.message));
page.on('websocket',s=>{
  s.on('framesent',({payload})=>{if(String(payload).startsWith('{'))reads.push(JSON.parse(payload).type)});
  s.on('framereceived',({payload})=>{if(String(payload).startsWith('{')){const m=JSON.parse(payload);if(m.type==='MonitorSample')samples.push(m);if(m.ok===false)errors.push(m.message)}});
});
const id='minecraft:chest_0:g1';
const group=page.locator('.react-flow__node[data-id="'+id+'"]');
try {
 await page.goto(url);
 await page.getByText('在线 · 已连接',{exact:true}).waitFor();
 await page.locator('.stock-toggle').click();
 await group.locator('.stock-count').first().waitFor();
 const summary=await group.innerText();console.log(summary);
 assert.ok(summary.includes('96'));
 assert.ok(summary.includes('其他 2 种')&&summary.includes('minecraft:iron_ingot') && !summary.includes('铁锭'));
 await page.waitForFunction(id=>document.querySelector('.react-flow__node[data-id="'+id+'"]')?.getBoundingClientRect().width>125,id);
 await group.screenshot({path:output+'stock.png'});
 const route='lab:input';
 const edge=page.locator('.react-flow__edge:has(path[id="'+route+'"])');
 await edge.locator('.react-flow__edge-text').first().click({force:true});
 await page.locator('details.pipe-stats dd').first().waitFor();
 console.log(await page.locator('details.pipe-stats').innerText());
 await page.screenshot({path:output+'monitor.png'});
 await page.locator('details.pipe-stats summary').click();assert.equal(await page.locator('details.pipe-stats').getAttribute('open'),null);
 await page.locator('.stock-toggle').click();await group.locator('.group-slot').first().waitFor();
 assert.ok(reads.every(k=>['MonitorGet','FactoryGet','SessionJoin'].includes(k)),JSON.stringify(reads));assert.deepEqual(errors,[]);
 console.log('OK',samples.length,samples.at(-1)?.pipes?.[route]);
} catch(e){await page.screenshot({path:output+'monitor-error.png'});console.log(errors,samples.at(-1),reads.slice(-5));throw e}
finally{await writeFile(output+'monitor-samples.json',JSON.stringify(samples));await page.close()}
