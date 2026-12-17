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
 const check=async()=>{
   const info=await cards.evaluateAll(ns=>ns.map(n=>{
     const b=n.getBoundingClientRect(); const t=n.querySelector('.target').getBoundingClientRect(),s=n.querySelector('.source').getBoundingClientRect();
     return [t.x+t.width/2-b.x-b.width/2,s.x+s.width/2-b.x-b.width/2,t.y+t.height/2-b.top,s.y+s.height/2-b.bottom];
   }));
   assert.ok(info.length>=9 && info.flat().every(n=>Math.abs(n)<1),JSON.stringify(info));
   const paths=await page.locator('.react-flow__edge-path').evaluateAll(ns=>ns.map(n=>n.getAttribute('d')));
   console.log('cards:',info.length,'paths:',paths);
   for (const path of paths){const pts=path.match(/-?[0-9]+(?:[.][0-9]+)?/g).map(Number);
     assert.ok(pts[0]===pts[2] && pts[3]>pts[1]);assert.ok(pts.at(-2)===pts.at(-4) && pts.at(-1)>pts.at(-3));
   }
 };
 await check();
 await page.screenshot({path:'../B3-ports.png'});
 const src='minecraft:barrel_0:g1',dest='minecraft:chest_1:g1';
 const pin=(id,type)=>page.locator('.react-flow__handle.'+type+'[data-nodeid="'+id+'"]');
 const move=async(a,b)=>{
   const coords=async l=>{const r=await l.boundingBox(); assert.ok(r);return [r.x+r.width/2,r.y+r.height/2]};
   const [x,y]=await coords(a),[xx,yy]=await coords(b);
   await page.mouse.move(x,y); await page.mouse.down(); await page.mouse.move(xx,yy,{steps:20}); await page.mouse.up();
   await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
 };
 const pipeWrites=()=>requests.filter(r=>r.type==='PipeAdd');
 await move(pin(dest,'target'),pin(src,'source'));
 await move(pin(src,'source'),pin(dest,'source'));
 await move(pin(src,'source'),pin('create:fluid_tank_1:fluids','target'));
 assert.equal(pipeWrites().length,0);
 await move(pin(src,'source'),pin(dest,'target'));
 console.log('writes:',requests.map(r=>r.type),pipeWrites().map(r=>r.pipe),errors);
 await page.locator('.react-flow__edge').nth(3).waitFor();
 assert.deepEqual(pipeWrites().map(r=>[r.pipe.from,r.pipe.to]),[[src,dest]]);
 assert.equal(requests.filter(r=>/Edit|Merge|Batch|Del/.test(r.type)).length,0);
 await check(); await page.screenshot({path:'../B3-return.png'});
 await page.getByRole('button',{name:'重新同步工厂'}).click();
 await page.waitForFunction(()=>document.querySelectorAll('.react-flow__edge').length===4);
 assert.equal(await page.locator('[role=dialog]').count(),0); assert.deepEqual(errors,[]);
 console.log('PASS: real bottom-to-top return pipe; invalid starts, source-source and mixed media refused.');
} finally {await edge.close();}
