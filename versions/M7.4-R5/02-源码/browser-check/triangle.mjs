import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
const edge = await chromium.launch({channel:'msedge',headless:true});
try {
 const page = await edge.newPage({viewport:{width:1440,height:900}});
 page.setDefaultTimeout(5000);
 const requests=[], errors=[];
 page.on('pageerror', e=>errors.push(e.message));
 page.on('websocket',ws=>{
   assert.equal(ws.url(),'ws://127.0.0.1:3198/');
   ws.on('framesent',f=>{ if (String(f.payload).startsWith('{')) requests.push(JSON.parse(String(f.payload))); });
 });
 // Never join the user's LABX. The independent controller has its own RAM state.
 await page.addInitScript(()=>{
   window.WebSocket=class extends WebSocket { constructor(url,...args){ if(new URL(url).origin!=='ws://127.0.0.1:3197') throw Error('Unexpected service'); super('ws://127.0.0.1:3198',...args); } };
 });
 await page.goto('http://127.0.0.1:18216/');
 await page.getByText('在线 · 已连接',{exact:true}).waitFor();
 const cards=page.locator('.react-flow__node-group');
 await page.locator('.react-flow__edge').nth(2).waitFor();
 await page.waitForFunction(()=>document.querySelector('.react-flow__viewport').style.transform.includes('scale(0.'));
 await page.evaluate(()=>document.fonts.ready);
 const arrows=await page.locator('.react-flow__handle.source').evaluateAll(els=>els.map(el=>{
   const s=getComputedStyle(el,'::before');return [s.clipPath,s.backgroundColor,getComputedStyle(el).backgroundColor];
 }));
 console.log('outputs',arrows.length,[...new Set(arrows.map(a=>a[1]))]);
 assert.equal(arrows.length,9);assert.ok(arrows.every(([shape,,bg])=>shape.includes('50% 100%')&&bg==='rgba(0, 0, 0, 0)'));
 const pipe=page.locator('.react-flow__edge').filter({hasText:'minecraft:iron_ore'});
 await pipe.locator('.react-flow__edge-textbg').click();
 const src=page.getByRole('button',{name:'定位来源 · 原料箱 / 物品槽'}),dst=page.getByRole('button',{name:'定位目标 · 熔炉 / Top'});
 await dst.waitFor();assert.equal(await src.getAttribute('title'),'容器 ID：minecraft:chest_0:g1');
 assert.equal(await dst.getAttribute('title'),'容器 ID：minecraft:furnace_0:g1');
 await src.click();await page.locator('.is-located[data-id="minecraft:chest_0:g1"]').waitFor();
 await dst.click();await page.locator('.is-located[data-id="minecraft:furnace_0:g1"]').waitFor();
 await page.locator('.relations').screenshot({path:'../pipe-ends.png'});
 const search=page.getByRole('textbox',{name:'搜索工厂对象'});await search.fill('离线缓存');await page.getByRole('button',{name:/机器 离线缓存/}).click();
 await page.waitForFunction(()=>{const r=document.querySelector('.react-flow__node-machine.is-located')?.getBoundingClientRect();return r&&Math.abs(r.x+r.width/2-innerWidth/2)<1&&Math.abs(r.y+r.height/2-innerHeight/2)<1});
 await page.mouse.move(400,130);
 await page.locator('.is-located[data-id="minecraft:barrel_9"]').screenshot({path:'../output-triangle.png'});
 assert.equal(requests.filter(r=>!['FactoryGet','SessionJoin'].includes(r.type)).length,0);assert.deepEqual(errors,[]);
 console.log('PASS: 9 down triangles, nicknames, raw IDs, both focus targets, no edits');
}finally{await edge.close()}
