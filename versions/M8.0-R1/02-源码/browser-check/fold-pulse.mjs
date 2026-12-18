import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1460,height:940}});
const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(4500);
try {
 await page.addInitScript(()=>{
  const f={machines:{},groups:{},pipes:{},missing:{},available:{}};
  for(const [i,from,to,name] of [[0,'create:item_vault_54','minecraft:barrel_598','物品'],[1,'Create_Packager_83','Create_Packager_85','包裹'],[2,'basin_171','fluidTank_58','液体']]){
   for(const [y,id] of [[0,from],[510,to]]){
    const gid=id+':g1';f.machines[id]={id,x:i*355,y,groups:[gid]};
    f.groups[gid]={id:gid,nickname:['Inventory','Package','Fluid Tank'][i],ranges:i===2?[[id]]:[[id,1,i===0?(y?9:1620):1]],...(i===2?{fluid:true}:{})};
   }
   f.pipes['p'+i]={id:'p'+i,from:from+':g1',to:to+':g1',nickname:['原料','成品发运','冷却'][i],filter:['&iron_ingot','','¥water'][i],mode:'natural',priority:[0,12,-2][i],limit:[0,4,1000][i]};
  }
  window.writes=[];
  window.WebSocket=class extends EventTarget{
   static OPEN=1;readyState=1;
   constructor(){super();setTimeout(()=>this.dispatchEvent(new Event('open')),5)}
   close(){this.readyState=3}
   send(raw){if(raw==='ping')return;const m=JSON.parse(raw),r={v:2,stockPolicy:1,type:'ConfirmationResponse',ok:true,reqId:m.reqId,respondingTo:m.type};
    if(m.type==='MonitorGet')return;
    if(m.type==='FactoryGet')r.factory=f;else if(m.type!=='SessionJoin')window.writes.push(m);
    setTimeout(()=>this.dispatchEvent(new MessageEvent('message',{data:JSON.stringify(r)})),8);
   }
  };
 });
 await page.goto(process.env.SIGILS_CHECK_URL??'http://127.0.0.1:18280/');
 if((await page.title()).includes('独立')){await page.locator('#session-code').fill('TEST');await page.locator('#session-code').press('Enter')}
 const g=page.locator('[data-id="create:item_vault_54:g1"]'),machine=page.locator('[data-id="create:item_vault_54"]');
 await g.locator('.slot-aggregate').waitFor();await page.waitForTimeout(320);
 await page.getByRole('button',{name:'隐藏面板'}).click();
 await page.getByRole('button',{name:'适配全部机器'}).click();await page.waitForTimeout(360);
 const card=()=>g.evaluate(n=>[n.innerText,n.offsetWidth,n.offsetHeight,n.querySelectorAll('.react-flow__handle').length,n.querySelector('.group-fold').ariaExpanded]);
 const initial=await card();assert.match(initial[0],/1620/);assert.equal(initial[3],2);
 assert.equal(await g.locator('.group-slot').count(),64);
 await g.locator('.group-fold').click();await g.locator('.group-meta').waitFor();
 assert.equal(await machine.locator('.machine-fold').getAttribute('aria-expanded'),'false');
 assert.equal(await g.locator('.group-slot').count(),0);
 await g.locator('.group-fold').click();await g.locator('.slot-aggregate').waitFor();await page.waitForTimeout(180);
 assert.deepEqual(await card(),initial);assert.equal(await machine.locator('.machine-fold').getAttribute('aria-expanded'),'true');
 const colors=['rgb(80, 169, 197)','rgb(255, 207, 64)','rgb(101, 184, 73)'];
 for(let i=0;i<3;i++){
  const path=page.locator('#p'+i);const before=await path.evaluate(n=>getComputedStyle(n).stroke);assert.equal(before,colors[i]);
  const tag=page.locator('.react-flow__edge[data-testid="rf__edge-p'+i+'"] .pipe-tag');
  assert.equal(await tag.locator('.pipe-priority').textContent(),['0','12','-2'][i]);
  assert.equal(await tag.locator('rect').getAttribute('height'),i===0?'49':'66');
  if(i===0){assert.equal(await tag.locator('.pipe-limit').count(),0);assert.doesNotMatch(await tag.textContent(),/上限|不限/)}
  else assert.equal(await tag.locator('.pipe-limit').textContent(),i===1?'4 包':'1000 mB');
  assert.match(await tag.locator('.pipe-condition').textContent(),[/iron_ingot/,/无过滤/,/water/][i]);
  await tag.locator('.react-flow__edge-text').click();
  await page.waitForFunction(id=>getComputedStyle(document.getElementById(id)).animationName==='pipe-pulse','p'+i);
  const check=await path.evaluate(n=>{const a=n.getAnimations()[0],s=getComputedStyle(n);a.pause();a.currentTime=0;const peak=s.opacity;a.currentTime=1200;const trough=s.opacity;a.play();return [s.stroke,s.animationDuration,peak,trough]});
  console.log(i,check);assert.deepEqual(check,[before,'2.4s','1','0.3']);
  assert.equal(await page.locator('.react-flow__edge-path').evaluateAll(paths=>paths.filter(n=>getComputedStyle(n).animationName==='pipe-pulse').length),1);
 }
 await page.mouse.click(180,220);await page.mouse.move(5,5);await page.waitForTimeout(120);
 assert.equal(await page.locator('#p2').evaluate(e=>getComputedStyle(e).animationName),'none');
 if(process.env.SIGILS_SCREEN)await page.screenshot({path:process.env.SIGILS_SCREEN,clip:{x:138,y:114,width:1120,height:706}});
 assert.deepEqual(errors,[]);assert.deepEqual(await page.evaluate(()=>window.writes),[]);
 console.log('PASS: aggregate restored after manual fold, 3 routes, pulse and deselection, 0 writes');
}finally{await browser.close()}
