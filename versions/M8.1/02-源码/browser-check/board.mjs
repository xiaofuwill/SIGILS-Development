import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';

const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1440,height:900}});
page.setDefaultTimeout(4500);
const errors=[],writes=[];
page.on('pageerror',e=>errors.push(e.message));
page.on('console',m=>{if(m.type()==='warning'||m.type()==='error')console.log(m.text().slice(0,150))});
page.on('websocket',s=>{assert.equal(s.url(),'ws://127.0.0.1:3382/');s.on('framesent',({payload})=>{if(String(payload).startsWith('{')){const r=JSON.parse(payload);if(!['SessionJoin','FactoryGet','MonitorGet'].includes(r.type))writes.push(r)}})});
// Supply large inventories on the isolated browser's read-only snapshots only.
await page.addInitScript(()=>{
  window.snapshots=0;
  window.WebSocket=class extends WebSocket {
    constructor(){super('ws://127.0.0.1:3382')}
    addEventListener(type,cb,...args){if(type!=='message') return super.addEventListener(type,cb,...args);
      return super.addEventListener(type,event=>{
        let r;try{r=JSON.parse(event.data)}catch{return cb(event)}
        if(!r.factory)return cb(event);
        window.snapshots++;
        if (window.testFactory) {
          r.factory=window.testFactory;
          return cb(new MessageEvent('message',{data:JSON.stringify(r)}));
        }
        const f=r.factory;
        for(const [periphId,n] of [['minecraft:chest_0',1620],['minecraft:barrel_0',321],['minecraft:chest_1',320]]){
          f.groups[periphId+':g1'].ranges=[[periphId,1,n]];
        }
        Object.assign(f.machines['minecraft:chest_1'],{x:1460,y:-80});
        cb(new MessageEvent('message',{data:JSON.stringify(r)}));
      },...args)
    }
  };
});
const settle=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
const node=id=>page.locator('.react-flow__node[data-id="minecraft:'+id+'"]');
const nav=page.locator('.board-map svg');
const control=name=>page.getByRole('button',{name,exact:true});
const map=()=>page.locator('.map-window').evaluate(e=>{const {x,y,width,height}=e.getBBox();return {x:x+width/2,y:y+height/2,w:width,h:height}});
try{
 await page.goto(process.env.SIGILS_CHECK_URL ?? 'http://127.0.0.1:18280/');
 await page.getByText('在线 · 已连接',{exact:true}).waitFor();
 await node('chest_0:g1').locator('.slot-aggregate').waitFor();
 await page.waitForFunction(()=>document.querySelectorAll('.react-flow__edge-path').length===3);
 await page.waitForTimeout(200);
 for(const id of ['chest_0','barrel_0','chest_1']) {
   assert.equal(await node(id+':g1').locator('.group-slot').count(),64);
   assert.equal(await node(id+':g1').locator('.slot-aggregate').count(),1);
 }
 assert.match(await node('chest_0:g1').innerText(),/1620/);
 assert.match(await node('barrel_0:g1').innerText(),/321/);
 await page.screenshot({path:(process.env.SIGILS_OUTPUT??'..')+'/board-check.png'});
 const box=await nav.boundingBox();assert.ok(box.width>100&&Math.abs(box.width-box.height)<2);
 await nav.click({position:{x:box.width*.24,y:box.height*.25}});await settle();const first=await map();assert.ok(first.x < -1800 && first.y < -1800);
 await page.mouse.move(box.x+.24*box.width,box.y+.25*box.height);await page.mouse.down();await page.mouse.move(box.x+.36*box.width,box.y+.4*box.height,{steps:10});await page.mouse.up();await settle();assert.ok((await map()).x>first.x+700);
 await control('回到原点').click();await settle();assert.ok(Math.abs((await map()).x)<1);
 await control('查看完整画板').click();await settle();const full=await map();
 const area=await page.locator('.board-outline').boundingBox();
 assert.ok(area.x>=0 && area.y>=0 && area.x+area.width<=1440 && area.y+area.height<=900);
 assert.ok(full.w>8000 && full.h>8000); // Camera outline clipped to the mini-map's inner border.
 await control('适配全部机器').click();await settle();assert.ok((await map()).w<full.w);
 await node('chest_0').locator('.machine-fold').click();await settle();
 await node('chest_0:g1').locator('.group-meta').waitFor();
 assert.equal(await page.locator('.react-flow__edge-path').count(),3);
 const next=(await page.evaluate(()=>window.snapshots))+1;
 await control('重新同步工厂').click();await page.waitForFunction(n=>window.snapshots>=n,next);await settle();
 assert.equal(await node('chest_0:g1').locator('.group-meta').count(),1);
 assert.match(await page.locator('.board-map').innerText(),/8192/);
 await control('展开机器').click();await settle();
 assert.equal(await node('chest_0:g1').locator('.group-slot').count(),64);
 await control('收起机器').click();await settle();
 assert.equal(await node('chest_0:g1').locator('.group-meta').count(),1);assert.equal(await page.locator('.react-flow__edge-path').count(),3);
 await control('查看完整画板').click();await settle();await page.screenshot({path:(process.env.SIGILS_OUTPUT??'..')+'/board-overview.png'});
 const useSnapshot=async factory=>{
   const count=await page.evaluate(f=>{window.testFactory=f;return window.snapshots},factory);
   await control('重新同步工厂').click();
   await page.waitForFunction(n=>window.snapshots>n,count);await settle();
 };
 const id='minecraft:chest_0',gid=id+':g1';
 const factory={machines:{[id]:{id,x:7510,y:7670,groups:[gid]}},groups:{[gid]:{id:gid,ranges:[[id,1,1620]]}},pipes:{},missing:{},available:{}};
 await useSnapshot(factory);
 await control('断开连接').click();
 await page.waitForFunction(()=>document.querySelectorAll('.react-flow__node-machine').length===1);
 await control('隐藏面板').click();await page.waitForTimeout(230);
 const machine=node('chest_0');
 await control('查看完整画板').click();await settle();
 const near=await machine.boundingBox();
 assert.ok(near.x>0 && near.y>0 && near.x<1440 && near.y<900,JSON.stringify(near));
 await page.mouse.move(near.x+near.width*.3,near.y+near.height*.1);await page.mouse.down();await page.mouse.move(1420,895,{steps:18});await page.mouse.up();await settle();
 const measure=async()=>page.evaluate(()=>{
   const rect=document.querySelector('.react-flow__node-machine').getBoundingClientRect();
   const board=document.querySelector('.board-outline').getBoundingClientRect();
   return {dx:board.right-rect.right,dy:board.bottom-rect.bottom,warning:document.querySelector('.board-outline').classList.contains('near-limit')};
 });
 const capped=await measure();assert.ok(Math.abs(capped.dx)<1 && Math.abs(capped.dy)<1 && capped.warning,JSON.stringify(capped));
 await control('显示面板').click();await settle();
 await machine.locator('.machine-fold').click();await settle();const open=await measure();
 assert.ok(open.dx>=-1 && open.dy>=-1 && open.warning,JSON.stringify(open));
 assert.equal(await node('chest_0:g1').locator('.group-slot').count(),64);
 console.log('Edge clamp and inward expand:',capped,open);
 const sample={machines:{},groups:{},pipes:{},missing:{},available:{}};
 for (const [i,n] of [320,321,1620].entries()) {
   const id='minecraft:chest_'+n, gid=id+':g1';
   sample.machines[id]={id,x:i*450,y:0,groups:[gid]};
   sample.groups[gid]={id:gid,ranges:[[id,1,n]]};
 }
 sample.pipes.demo={id:'demo',from:'minecraft:chest_320:g1',to:'minecraft:chest_321:g1',filter:''};
 await page.evaluate(f=>{window.testFactory=f},sample);
 await control('连接').click();
 await page.getByText('在线 · 已连接',{exact:true}).waitFor();
 await page.waitForFunction(()=>document.querySelectorAll('.react-flow__node-machine').length===3);
 await page.waitForTimeout(220);
 assert.equal(await node('chest_320:g1').locator('.group-slot').count(),64);
 assert.equal(await page.locator('.slot-aggregate').count(),3);
 assert.equal(await page.locator('.group-meta').count(),0);
 assert.equal(await page.locator('.react-flow__edge-path').count(),1);
 await page.screenshot({path:(process.env.SIGILS_OUTPUT??'..')+'/大仓库试用.png'});
 assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);console.log('PASS: 320/321/1620, three pipes, overview, origin, map jump/drag, expand, resync, fold, zero writes');
}catch(e){console.log(errors,writes,await page.locator('.board-map').innerText().catch(()=>''));await page.screenshot({path:(process.env.SIGILS_OUTPUT??'..')+'/board-error.png'});throw e}finally{await browser.close()}
