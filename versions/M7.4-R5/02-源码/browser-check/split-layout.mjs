import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1600,height:980}});
page.setDefaultTimeout(5000);
const writes=[],errors=[];
page.on('pageerror',e=>errors.push(e.message));
page.on('websocket',ws=>{assert.equal(ws.url(),'ws://127.0.0.1:3198/');ws.on('framesent',f=>{
 if(!String(f.payload).startsWith('{'))return;
 const req=JSON.parse(String(f.payload)); if(!['SessionJoin','FactoryGet'].includes(req.type))writes.push(req);
})});
await page.addInitScript(()=>{window.WebSocket=class extends WebSocket{constructor(){super('ws://127.0.0.1:3198')}}});
const id='minecraft:barrel_0';
const machine=page.locator('.react-flow__node-machine[data-id="'+id+'"]');
const group=n=>page.locator('.react-flow__node-group[data-id="'+id+':g'+n+'"]');
const slot=n=>group(1).locator('[aria-label="'+id+' · '+n+'"]');
const settle=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
const check=async n=>{
 await group(n).waitFor();await settle();
 // Measure in one browser frame, including during initial fitView.
 const [parent,...all]=await page.evaluate(({id,n})=>Array.from({length:n+1},(_,i)=>{
   const key=i?id+':g'+i:id;
   return document.querySelector('.react-flow__node[data-id="'+key+'"]').getBoundingClientRect().toJSON();
 }),{id,n});
 const boxes=[];
 for(let i=1;i<=n;i++){
   const b=all[i-1];
   assert.ok(b.x>=parent.x && b.y>=parent.y && b.x+b.width<parent.x+parent.width && b.y+b.height<parent.y+parent.height,JSON.stringify({parent,b}));
   for(const a of boxes) assert.ok(b.x>=a.x+a.width+1||b.y>=a.y+a.height+1||a.x>=b.x+b.width+1||a.y>=b.y+b.height+1,JSON.stringify({a,b}));
   boxes.push(b);
 }
 console.log('contained, separate:',n,boxes.map(b=>[Math.round(b.x-parent.x),Math.round(b.y-parent.y)]));
 return boxes;
};
try {
 await page.goto('http://127.0.0.1:18216/');
 await page.getByText('在线 · 已连接',{exact:true}).waitFor();
 await page.getByRole('button',{name:'隐藏面板'}).click();
 const search=page.getByRole('textbox',{name:'搜索工厂对象'});
 await search.fill('成品桶');await page.getByRole('button',{name:/机器 成品桶/}).click();
 await page.waitForFunction(()=>document.querySelector('.react-flow__viewport').style.transform.includes('scale(1.15)'));
 await settle();
 for(const [index,n] of [8,9,10].entries()) {
   const a=await group(1).boundingBox(),b=await slot(n).boundingBox();
   const x=a.x+a.width+9, y=a.y+16;
   await page.mouse.move(b.x+b.width/2,b.y+b.height/2);await page.mouse.down();
   await page.mouse.move(x,y,{steps:16});await page.mouse.move(x+1,y);await page.mouse.up();
   const boxes=await check(index+2);const split=boxes.at(-1);
   assert.ok(Math.abs(split.x+split.width/2-800)<1&&Math.abs(split.y+split.height/2-490)<1,'should centre the new card');
   assert.equal(await slot(n).count(),0);assert.equal(await group(index+2).locator('.group-slot').innerText(),String(n));
   assert.equal(writes.length,index+1);assert.equal(writes[index].type,'BatchRequest');
   assert.deepEqual(writes[index].requests.map(r=>r.type),['GroupAdd','GroupEdit']);
   if(index===0) await machine.screenshot({path:'../split-eight.png'});
 }
 const small=await group(2).boundingBox(),p=await machine.boundingBox();
 const x=small.x+25,y=small.y+16,endX=Math.min(p.x+p.width+95,1490);
 await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(endX,y,{steps:22});await settle();
 const expanded=await machine.boundingBox();assert.ok(expanded.width>p.width+60,JSON.stringify({p,expanded}));
 await page.mouse.up();await settle();await check(4);
 assert.deepEqual(writes.map(w=>w.type),['BatchRequest','BatchRequest','BatchRequest','GroupEdit']);
 await page.reload();await page.getByText('在线 · 已连接',{exact:true}).waitFor();await check(4);
 assert.equal(writes.length,4);assert.deepEqual(errors,[]);
 console.log('PASS: 8, 9, 10 split; one drag expands the frame; reload has no writes');
} catch(e) {console.log(JSON.stringify({writes,errors}).slice(-1200));await page.screenshot({path:'../split-error.png'});throw e} finally {await browser.close()}
