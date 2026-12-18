import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1600,height:960}});
const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(5000);
try {
 await page.addInitScript(()=>{
  const factory=JSON.parse(sessionStorage.getItem('fixture')||'null')??{machines:{},groups:{},pipes:{},missing:{},available:{}};
  if(!Object.keys(factory.machines).length)for(let i=0;i<25;i++){
   const id='chest_'+String(i).padStart(2,'0'), g=id+':g1';factory.machines[id]={id,groups:[g]};
   factory.groups[g]={id:g,ranges:[[id,1,i===24?1620:i%2?27:54]]};
  }
  window.writes=[];window.snapshots=0;
  window.WebSocket=class extends EventTarget{
   static OPEN=1;readyState=1;
   constructor(){super();setTimeout(()=>this.dispatchEvent(new Event('open')),5)}
   close(){this.readyState=3}
   send(raw){
    if(raw==='ping')return;
    const m=JSON.parse(raw),a={v:2,stockPolicy:1,type:'ConfirmationResponse',ok:true,reqId:m.reqId,respondingTo:m.type};
    if(m.type==='MonitorGet')return;
    if(m.type==='FactoryGet'){a.factory=factory;window.snapshots++}
    else if(m.type!=='SessionJoin'){
     window.writes.push(m);if(m.type!=='MachineEdit')throw Error(m.type);
     const obj=factory.machines[m.machineId],edits={};for(const [k,v] of Object.entries(m.edits)){edits[k]=obj[k]==null?[v]:[obj[k],v];obj[k]=v}
     a.diff=[{machines:{[m.machineId]:edits}}];sessionStorage.setItem('fixture',JSON.stringify(factory));
    }
    setTimeout(()=>this.dispatchEvent(new MessageEvent('message',{data:JSON.stringify(a)})),35);
   }
  };
 });
 const ready=async()=>{
  if(await page.locator('#session-code').count() && (await page.title()).includes('独立')){await page.locator('#session-code').fill('TEST');await page.locator('#session-code').press('Enter')}
  await page.getByText('在线 · 已连接',{exact:true}).waitFor();await page.waitForFunction(()=>document.querySelectorAll('.react-flow__node-machine').length===25);await page.waitForTimeout(380);await page.getByRole('button',{name:'适配全部机器'}).click();await page.waitForTimeout(320);
 };
 await page.goto(process.env.SIGILS_CHECK_URL??'http://127.0.0.1:18280/');await ready();
 const coords=()=>page.evaluate(()=>Object.fromEntries([...document.querySelectorAll('.react-flow__node-machine')].map(e=>[e.dataset.id,e.style.transform])));
 const sameOthers=(before,after,skip)=>Object.keys(before).filter(id=>id!==skip && before[id]!==after[id]);
 for(const [index,id] of ['chest_04','chest_09','chest_14'].entries()){
  const before=await coords();const title=page.locator('[data-id="'+id+'"] .machine-title');const r=await title.boundingBox();const x=r.x+r.width/2,y=r.y+r.height/2;

  await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+175,y+20,{steps:14});await page.mouse.up();
  await page.waitForFunction(n=>window.writes.length===n,index+1);await page.waitForTimeout(170);
  const after=await coords();const others=sameOthers(before,after,id);console.log(id,'untouched moved:',others.length,others.slice(0,3));assert.notEqual(before[id],after[id]);assert.deepEqual(others,[]);
  const writes=await page.evaluate(()=>window.writes);assert.equal(writes.at(-1).machineId,id);
 }
 const last=await coords();await page.getByRole('button',{name:'重新同步工厂'}).click();await page.waitForFunction(()=>window.snapshots===2);await page.waitForTimeout(130);assert.deepEqual(await coords(),last);
 assert.equal(await page.locator('[data-id="chest_24:g1"] .group-slot').count(),64);
 await page.locator('[data-id="chest_24"] .machine-fold').click();await page.waitForTimeout(160);assert.deepEqual(await coords(),last);
 assert.equal(await page.locator('[data-id="chest_24:g1"] .group-meta').count(),1);
 assert.equal(await page.evaluate(()=>window.writes.length),3);await page.reload();await ready();assert.deepEqual(await coords(),last);assert.deepEqual(errors,[]);assert.equal(await page.evaluate(()=>window.writes.length),0);console.log('PASS: 3 drags, resync, expand, reload, no extra writes');
}finally{await browser.close()}
