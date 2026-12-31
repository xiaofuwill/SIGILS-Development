'use strict';
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {once}=require('node:events');
const {LOOP,WEB_PORT,CC_PORT,WEB,CC,bind,ccServer,webPage,verifyPage,verifyPair,WebSocket,LOGISTICS_CAPABILITIES,shutdown}=require('../Web/SIGILS-Local-Server.cjs');
const {chromium}=require('playwright-core');
const pause=ms=>new Promise(ok=>setTimeout(ok,ms));
async function testSafety(){
  assert.equal(WEB_PORT,8388);assert.equal(CC_PORT,3286);
  await bind(ccServer(LOOP,LOOP),LOOP,CC_PORT);await bind(createServer(webPage),LOOP,WEB_PORT);
  await verifyPage();await verifyPair();
  const cc=new WebSocket(CC+'/',{perMessageDeflate:false});await once(cc,'open');
  const respond=m=>cc.send(JSON.stringify({v:2,...LOGISTICS_CAPABILITIES,...m}));
  const ready=once(cc,'message');respond({type:'SessionCreate',reqId:'create',sessionId:'TEST'});assert.ok(JSON.parse(String((await ready)[0])).ok);
  let action='retry',seq=1,stop=false,detached=false,fail=false;const history=[],errors=[];
  const ticket=()=>'ABCDEFGHIJKLMNOP'+seq;
  const factory={machines:{},groups:{},pipes:{},missing:{},available:{'minecraft:barrel_78':true},distributions:{}};
  cc.on('message',data=>{
    const q=JSON.parse(String(data)),reqId=q.reqId;
    const ack=(extra={})=>respond({type:'ConfirmationResponse',respondingTo:q.type,reqId,ok:true,...extra});
    if(q.type==='FactoryGet')return ack({factory,safetyControl:1});
    if(q.type==='PeriphAdd'){assert.equal(q.periphId,'minecraft:barrel_78');return ack({ok:false,error:'SlotLimit',message:'Slot limit factory: used=69480 add=63000 free=61592 limit=131072 over=1408'})}
    if(q.type==='SafetyDetach'){detached=true;return}
    if(q.type==='MonitorGet'){
      if(stop)return;
      const safety=action?{state:action==='confirm'?'review':'running',count:2,inflight:0,reason:action==='retry'?'auto_read':'unknown',devices:['demo:box_1','demo:box_2'],control:action,ticket:ticket()}:{state:'running',count:0,inflight:0,devices:{}};
      return respond({type:'MonitorSample',reqId,ok:true,safety,groups:{},pipes:{}});
    }
    if(q.type!=='SafetyAction'){errors.push('unexpected request '+q.type);return}
    if(q.ticket!==ticket()||q.action!==action&&!(action==='confirm'&&q.action==='cancel')||q.reconciled!==(q.action==='confirm'?true:undefined))errors.push('unexpected operation '+q.action);
    history.push(q.action);seq++;action=q.action==='review'?'confirm':q.action==='confirm'&&!fail?'':'review';
    if(fail)return ack({ok:false,error:'SafetyRejected',message:'StockChanged'});
    ack({diff:[]});
  });
  const browser=await chromium.launch({channel:'chrome',headless:true});
  const page=await browser.newPage({viewport:{width:1280,height:810}});page.setDefaultTimeout(6600);
  page.on('pageerror',e=>errors.push(e.message));
  const button=name=>page.getByRole('button',{name,exact:true});
  const check=page.locator('.sigils-recovery input[type=checkbox]');
  const panel=page.locator('.safety-center');
  try{
    await page.goto(WEB+'/');
    await page.getByText('Windows / 本地版 1.2.1 R1',{exact:true}).waitFor();
    const target=page.waitForEvent('websocket');
    await page.getByPlaceholder('ABCD').fill('TEST');await button('连接').click();
    assert.equal((await target).url(),'ws://127.0.0.1:3286/');
    console.log('PASS fresh profile with default connection on 3286 and label 1.2.1 R1');
    const add=page.locator('.peripheral-row').filter({hasText:'minecraft:barrel_78'}).getByRole('button',{name:'添加'});
    await add.click();
    await page.getByText(/已用 69480 \/ 131072，剩余 61592。本次新增 63000，超出 1408。.*空槽也计入上限/).first().waitFor();
    assert.ok(await add.isEnabled());console.log('PASS Chrome capacity: add 63000, free 61592, over 1408, editing remains available');
    await panel.locator('summary').click();await button('立即复查').click();await button('开始复核').click();
    await check.waitFor();assert.ok(await button('确认恢复').isDisabled());await button('取消复核').click();
    await button('开始复核').click();await check.check();assert.ok(await button('确认恢复').isEnabled());
    fail=true;await button('确认恢复').click();await page.getByText(/两次读数不一致/).first().waitFor();fail=false;
    await button('开始复核').click();await check.waitFor();assert.equal(await check.isChecked(),false);
    await check.check();await button('确认恢复').click();await check.waitFor({state:'detached'});await pause(1400);
    assert.equal(await panel.locator('.sigils-recovery button').count(),0);
    action='review';seq++;await button('开始复核').waitFor();stop=true;await pause(5100);assert.equal(await panel.locator('.sigils-recovery button').count(),0);
    assert.deepEqual(history,['retry','review','cancel','review','confirm','review','confirm']);
    assert.deepEqual(errors,[]);await page.close();await pause(200);assert.ok(detached);
    console.log('PASS Chrome offline CC fixture: retry, review, cancel, explicit stock confirmation, changed stock, resume, stale data, editor detach');
  }catch(e){console.error({history,errors,panel:await panel.allInnerTexts().catch(()=>[]),view:(await page.locator('body').innerText().catch(()=>'' )).slice(0,550)});throw e}
  finally{await browser.close();cc.terminate()}
}
testSafety().catch(e=>{console.error(e);process.exitCode=1}).finally(shutdown);
