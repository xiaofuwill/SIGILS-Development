import assert from 'node:assert/strict';
import {openCase,url} from './isolated.mjs';
const {page,output}=await openCase(import.meta.url,{width:1680,height:1050});
page.setDefaultTimeout(8500);
const errors=[],writes=[],acks=[];
page.on('pageerror',e=>errors.push(e.message));
page.on('websocket',ws=>{
  ws.on('framesent',({payload})=>{if(String(payload).startsWith('{')){const m=JSON.parse(payload);if(!['MonitorGet','SessionJoin','FactoryGet'].includes(m.type))writes.push(m)}});
  ws.on('framereceived',({payload})=>{if(String(payload).startsWith('{')){const m=JSON.parse(payload);if(m.type==='ConfirmationResponse')acks.push(m)}});
});
const el=s=>page.locator(s), text=s=>page.getByText(s,{exact:true}), button=name=>page.getByRole('button',{name,exact:true});
const shot=name=>page.screenshot({path:output+'r2-'+name+'.png'});
const edge=k=>el('.react-flow__edge:has(path[id="lab:'+k+'"])');
const clickPipe=(k,ctrl=false)=>edge(k).locator('.react-flow__edge-textbg').click({modifiers:ctrl?['Control']:[]});
const ready=async()=>{await text('在线 · 已连接').waitFor();await el('.lab-entry').waitFor();await page.waitForFunction(()=>document.querySelectorAll('.pipe-tag').length===8);await page.waitForTimeout(550)};
async function write(control,type){
  const count=writes.length;await control.click();
  for(let n=0;n<80 && !acks.some(a=>a.reqId===writes[count]?.reqId);n++)await page.waitForTimeout(60);
  const req=writes[count],ack=acks.find(a=>a.reqId===req?.reqId);
  assert.equal(req?.type,type);assert(ack?.ok,JSON.stringify(ack));
  await page.waitForTimeout(160);return req;
}
const lab=()=>el('.lab-entry').click();
const closeLab=()=>button('关闭实验台').click();
const inventory=async(k,n)=>el('meter[aria-label="'+k+' 库存"][value="'+n+'"]').waitFor({state:'attached'});
async function preset(id){
  await lab();await page.getByLabel('选择实验预设').selectOption(id);
  page.once('dialog',dialog=>dialog.accept());
  await Promise.all([page.waitForEvent('load'),el('.lab-reset').click()]);await ready();
}
try{
  await page.goto(url);await ready();await page.waitForFunction(()=>document.querySelector('.dist-badge[data-state]'));await shot('overview');
  for(const [i,n] of [1,3].entries())await el('[data-id="minecraft:barrel_'+n+'"] .machine-title').click({modifiers:i?['Control']:[]});
  await button('创建区域').click();await el('.region-fold').click();await page.waitForFunction(()=>document.querySelectorAll('.react-flow__node-machine').length===7);
  assert.equal(await el('.dist-badge').count(),4);assert.equal(writes.length,0);await shot('cross-region');
  await el('#dist-list').click();await el('.dm-result').waitFor();await shot('list');await el('.dm-result').click();
  await el('.dm-counts').first().waitFor();await page.waitForFunction(()=>document.querySelectorAll('.react-flow__node-machine').length===9);
  assert.equal(writes.length,0);console.log('PASS cross-region folding preserves four members; group locate expands without writes');
  await page.waitForTimeout(260);await shot('monitor');
  await button('暂停整组').waitFor();assert.equal((await write(button('暂停整组'),'DistributionEdit')).distribution.enabled,false);
  assert.equal((await write(button('恢复整组'),'DistributionEdit')).distribution.enabled,true);
  await button('关闭分配组').click();
  await edge('A').locator('.dist-badge').click();await el('.de-member').first().waitFor();
  await page.getByLabel('权重 lab:A').fill('4');await el('.dist-tabs button').last().click();await el('.dist-tabs button').first().click();
  assert.equal(await page.getByLabel('权重 lab:A').inputValue(),'4');assert.equal(writes.length,2);
  await button('关闭分配组').click();await button('取消').click();
  await shot('config');const changed=await write(button('保存配置'),'DistributionEdit');assert.equal(changed.distribution.members[0].weight,4);
  await button('关闭分配组').click();await clickPipe('A');await page.getByLabel('启用管道').uncheck();
  assert.deepEqual((await write(el('#pipe-save'),'PipeEdit')).edits,{enabled:false});
  await clickPipe('E');await clickPipe('F',true);await clickPipe('G',true);
  await shot('multi');const batch=await write(button('批量启用'),'BatchRequest');assert.equal(batch.requests.length,3);
  await el('#dist-create').click();await el('input[placeholder="例如：铁锭供料"]').fill('缓存试验');
  await page.getByLabel(/组上限/).fill('2');await page.getByText(/将持续等待/).waitFor();
  await page.getByLabel(/组上限/).fill('12');await button('比例').click();await page.getByLabel('权重 lab:F').fill('2');
  await button('上移 lab:F').click();const add=await write(button('创建分配组'),'DistributionAdd');
  assert.deepEqual(add.distribution.members.map(m=>m.pipeId),['lab:F','lab:E','lab:G']);
  await button('移出 lab:G').click();assert.equal((await write(button('保存配置'),'DistributionEdit')).distribution.members.length,2);
  await button('关闭分配组').click();await page.getByLabel('搜索工厂对象').fill('缓存试验');await page.keyboard.press('Enter');
  await button('解散').click();await write(button('确认解散'),'DistributionDel');assert.equal(await el('.pipe-tag').count(),8);
  await preset('equal');await lab();for(const k of 'ABC')await inventory(k,33);await shot('lab');
  await button('+2').click();for(const k of 'ABC')await inventory(k,34);
  await button('C 离线').click();await button('C 恢复').waitFor();await shot('offline');await button('C 恢复').click();await button('C 离线').waitFor();await closeLab();
  await preset('weighted');await lab();await inventory('A',100);await inventory('B',200);await inventory('C',300);
  for(const k of 'AB')await button(k+' 清空').click();await button('C 填满').click();await inventory('C',512);
  await button('+600').click();await inventory('A',200);await inventory('B',400);await inventory('C',512);
  await button('C 清空').click();await page.getByLabel('自定义补料件数',{exact:true}).fill('60');await button('应用自定义补料件数').click();
  await inventory('A',210);await inventory('B',420);await inventory('C',30);await closeLab();
  console.log('PASS blocked C: 200/400/0, restored delta 10/20/30');
  await preset('balance');await lab();await inventory('B',144);await closeLab();await el('#dist-list').click();await el('.dm-result').click();
  await page.waitForFunction(()=>document.querySelector('.dm-stock')?.innerText.includes('50%'));await shot('balance');
  await preset('roundRobin');await lab();for(const k of 'ABCD')await inventory(k,64);await closeLab();
  await preset('overflow');await lab();await inventory('G',4096);await inventory('H',51);await closeLab();
  await clickPipe('G');page.once('dialog',dialog=>dialog.accept());await write(button('删除管道'),'PipeDel');
  await page.getByText(/已自动解散分配组/).waitFor();assert.equal(await el('.pipe-tag').count(),7);
  assert.equal(await edge('H').count(),1);assert.equal(await el('.dist-badge').count(),0);
  await preset('default');
  assert.equal(await page.getByRole('button',{name:/吸附/}).count(),0);
  const timings=[];
  for(const [id,type] of [['minecraft:barrel_1','MachineEdit'],['minecraft:barrel_1:g1','GroupEdit'],['create:item_vault_82:g1','GroupEdit']]){
    const title=el('[data-id="'+id+'"] '+(type==='MachineEdit'?'.machine-title':'.group-title'));
    const b=await title.boundingBox(), x=b.x+b.width/2, y=b.y+b.height/2;
    const start=writes.length;
    await page.mouse.move(x,y);
    await page.evaluate(()=>{
      window.moveTimes=[];
      const frame=t=>{window.moveTimes.push(t);if(!window.doneMove)requestAnimationFrame(frame)};
      window.doneMove=false;requestAnimationFrame(frame);
      window.addEventListener('pointerup',()=>window.upTime=performance.now(),{once:true,capture:true});
    });
    await page.mouse.down();await page.mouse.move(x+35,y+25,{steps:18});await page.mouse.up();
    await page.waitForFunction(()=>!document.querySelector('.operation-note')?.textContent?.includes('正在写入') && !document.querySelector('.operation-note')?.textContent?.includes('松开'));
    assert(acks.some(a=>a.reqId===writes[start]?.reqId),'waiting ended without a controller response');
    const result=await page.evaluate(async()=>{
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      window.doneMove=true;
      const frames=window.moveTimes;
      const deltas=frames.slice(1).map((t,i)=>t-frames[i]);
      return {releaseMs:Math.round(performance.now()-window.upTime),maxGapMs:Math.round(Math.max(...deltas)),dragGapMs:Math.round(Math.max(0,...deltas.filter((d,i)=>frames[i+1]<window.upTime)))};
    });
    assert.equal(writes.length,start+1);const req=writes[start];assert.equal(req.type,type);
    assert.equal(acks.find(a=>a.reqId===req.reqId)?.ok,true);
    assert(Number.isFinite(result.releaseMs));
    assert.equal(req.edits.x%20===0 && req.edits.y%20===0,true,'20-unit snap on release');
    timings.push({id,...result,edits:req.edits});
    console.log('MOVE',timings.at(-1));
  }
  await page.reload();await ready();
  const saved=acks.filter(a=>a.respondingTo==='FactoryGet').at(-1).factory;
  for(const {id,edits} of timings){
    const record=saved.machines[id]??saved.groups[id];
    assert.deepEqual({x:record.x,y:record.y},edits);
  }
  assert.equal(saved.groups['create:item_vault_82:g1'].ranges[0][2],63000);
  assert.deepEqual(errors,[]);assert.deepEqual(acks.filter(a=>a.ok===false),[]);
  console.log('PASS group editor, drafts, selection, batch enable, single disable, search, dissolve, lab reset, equal 33+1, offline/recovery, weighted 100/200/300, balance B=144, roundRobin 4x64, overflow 13/51',writes.map(m=>m.type));
}catch(e){console.error('UI errors',errors,'writes',writes.map(m=>m.type),'rejected',acks.filter(a=>!a.ok).map(a=>a.message));await shot('failure');throw e}finally{await page.close()}
