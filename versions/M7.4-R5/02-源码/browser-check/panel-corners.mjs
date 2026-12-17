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
 const settle=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
 const missing=page.locator('summary').filter({hasText:'缺失外设'}), available=page.locator('summary').filter({hasText:'可用外设'});
 const left=page.locator('.float-panel.left .float-col');
 const add=page.getByRole('button',{name:'添加',exact:true});
 const state=async (a,b)=>{
   await settle();const actual=[await missing.count(),await available.count()];console.log('missing / available:',actual,await left.locator('.peripheral-row code').allTextContents());
   assert.deepEqual(actual,[a,b]);assert.equal(await page.getByText(/删除容器后，不再被|没有缺失外设|没有可添加的外设/).count(),0);
 };
 const geometry=async(w,h)=>{
   await page.setViewportSize({width:w,height:h});await settle();
   const info=await page.evaluate(()=>{
     const rect=s=>document.querySelector(s)?.getBoundingClientRect();const l=rect('.react-flow__controls'),r=rect('.react-flow__minimap'),f=rect('.float-footer');
     return {left:l.x,right:r.width?innerWidth-r.right:null,padLeft:f.top-l.bottom,padRight:r.width?f.top-r.bottom:null,clearLeft:l.top-(rect('.float-panel.left .float-col')?.bottom||0),clearRight:r.width?r.top-(rect('.float-panel.right .float-col')?.bottom||0):null};
   });
   console.log(w,h,info);const inset=w>=930?12:8;
   assert.equal(info.left,inset);assert.equal(info.padLeft,inset);assert.ok(info.clearLeft>=0);
   if(w>=930||info.right!==null){assert.equal(info.right,inset);assert.equal(info.padRight,inset);assert.ok(info.clearRight>=0);}
 };
 await state(1,1);
 await geometry(2434,1100);await geometry(1440,900);await page.screenshot({path:'../panel-corners.png'});
 await geometry(1280,720);await geometry(840,670);await geometry(420,790);
 await page.getByRole('button',{name:'隐藏面板'}).click();await geometry(420,790);await geometry(1440,900);
 await page.getByRole('button',{name:'显示面板'}).click();
 await add.first().click();await page.waitForFunction(()=>document.querySelectorAll('.float-panel.left .peripheral-row:not(:has(.danger-button))').length===1);
 await add.first().click();await available.waitFor({state:'detached'});await state(1,0);
 await page.getByRole('button',{name:'移除',exact:true}).click();await missing.waitFor({state:'detached'});await state(0,0);
 await page.getByRole('textbox',{name:'搜索工厂对象'}).fill('备用箱');await page.getByRole('button',{name:/机器 备用箱/}).click();
 await page.getByRole('button',{name:'删除机器',exact:true}).click();await available.waitFor();await state(0,1);
 assert.deepEqual(errors,[]);console.log('PASS: toggles, four list states and corner offsets');
}finally{await edge.close()}
