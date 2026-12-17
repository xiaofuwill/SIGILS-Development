import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
const edge=await chromium.launch({channel:'msedge',headless:true});
const page=await edge.newPage({viewport:{width:1680,height:1020}});
page.setDefaultTimeout(4800);
const writes=[],errors=[];
page.on('pageerror',e=>errors.push(e.message));
page.on('websocket',s=>{assert.equal(s.url(),'ws://127.0.0.1:3198/');s.on('framesent',({payload})=>{if(String(payload).startsWith('{')){const r=JSON.parse(payload);if(!['FactoryGet','SessionJoin'].includes(r.type))writes.push(r)}})});
const a='minecraft:barrel_0',b='minecraft:chest_1',id='107cdf26-701c-4d82-b82a-b7a67de3e59e';
const machines={},groups={};
for(const [key,x,y] of [[a,512,0],[b,0,289]]){
 const group=key+':g1';machines[key]={id:key,x,y,groups:[group]};
 groups[group]={id:group,nickname:'Inventory',slots:Array.from({length:27},(_,i)=>({slot:i+1,periphId:key}))};
}
const pipes={[id]:{id,from:a+':g1',to:b+':g1',filter:''},returning:{id:'returning',from:b+':g1',to:a+':g1',nickname:'原料回流',filter:''}};
const fixture={machines,groups,pipes,missing:{},available:{}};
await page.addInitScript(factory=>{
 window.WebSocket=class extends WebSocket {
  constructor(){super('ws://127.0.0.1:3198')}
  addEventListener(type,cb,...args){if(type!=='message')return super.addEventListener(type,cb,...args);
   return super.addEventListener(type,e=>{let r;try{r=JSON.parse(e.data)}catch{return cb(e)}
    if(!r.factory)return cb(e);r.factory=factory;cb(new MessageEvent('message',{data:JSON.stringify(r)}));},...args)}
 };
},fixture);
const settle=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
const paths=()=>page.locator('.react-flow__edge-path').evaluateAll(ns=>ns.map(n=>n.getAttribute('d')));
const labels=()=>page.locator('.react-flow__edge-textbg').evaluateAll(ns=>ns.map(n=>n.getBoundingClientRect().toJSON()));
try{
 await page.goto('http://127.0.0.1:18216/');
 await page.getByText('在线 · 已连接',{exact:true}).waitFor();
 await page.waitForFunction(()=>document.querySelectorAll('.react-flow__edge-path').length===2);
 await page.waitForTimeout(250);
 const before=await paths();console.log(before);
 await page.locator('.react-flow__node[data-id="'+a+'"] .machine-title').click();await settle();
 const panel=page.locator('.float-panel.right details').first();
 const text=await panel.innerText();assert.ok(!text.includes(id)&&!text.includes('安全改写能力')&&!text.includes('默认'),text);
 assert.deepEqual(await panel.locator('.link-row').evaluateAll(rows=>rows.map(row=>row.innerText.split('\n')[0]).sort()),['管道','原料回流'].sort());
 assert.equal(await panel.locator('.periph-id-list').innerText(),a);
 assert.deepEqual(await paths(),before);
 await panel.screenshot({path:'../pipe-inspector.png'});
 await page.mouse.click(490,180);await settle();
 await page.screenshot({path:'../pipe-clearance.png',clip:{x:335,y:150,width:1010,height:720}});
 const [one,two]=await labels();assert.ok(one.right<=two.left||two.right<=one.left||one.bottom<=two.top||two.bottom<=one.top,'labels overlap');
 const runs=d=>d.split(' ').map(p=>p.slice(1).split(',').map(Number)).flatMap(([x,y],i,pts)=>i===0?[]:[{x,y,a:pts[i-1][0],b:pts[i-1][1]}]);
 const over=(a,b,c,d)=>Math.min(Math.max(a,b),Math.max(c,d))-Math.max(Math.min(a,b),Math.min(c,d));
 for(const u of runs(before[0])) for(const v of runs(before[1])){
  if(u.x===u.a && v.y===v.b)assert.ok((u.x-v.x)*(u.x-v.a)>=0 || (v.y-u.y)*(v.y-u.b)>=0,'junction');
  if(v.x===v.a && u.y===u.b)assert.ok((v.x-u.x)*(v.x-u.a)>=0 || (u.y-v.y)*(u.y-v.b)>=0,'junction');
  if(u.x===u.a && v.x===v.a && Math.abs(u.x-v.x)<12)assert.ok(over(u.y,u.b,v.y,v.b)<=0);
  if(u.y===u.b && v.y===v.b && Math.abs(u.y-v.y)<12)assert.ok(over(u.x,u.a,v.x,v.a)<=0);
 }
 const input=page.getByLabel('搜索工厂对象');await input.fill(id);const hits=page.locator('.find-hits button');assert.equal(await hits.count(),1);assert.ok(!(await hits.innerText()).includes(id));await input.press('Escape');
 for(const name of ['管道','原料回流']){
  await page.locator('.react-flow__edge').filter({hasText:name}).locator('.react-flow__edge-textbg').click();await settle();
  assert.equal(await panel.locator('input').first().inputValue(),name==='管道'?'':name);
 }
 assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);console.log('PASS: lanes, labels, selection, inspector, ID lookup and zero writes');
}finally{await edge.close()}
