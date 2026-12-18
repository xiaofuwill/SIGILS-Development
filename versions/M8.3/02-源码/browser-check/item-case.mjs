import assert from 'node:assert/strict';
import {openCase,url} from './isolated.mjs';
export const iron='minecraft:iron_ingot', coal='minecraft:coal';
export async function itemCase(moduleURL,test){
  const {page,output}=await openCase(moduleURL,{width:1680,height:1050});
  page.setDefaultTimeout(8000);
  const errors=[],writes=[],acks=[],queries=[],samples=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('websocket',ws=>{
    ws.on('framesent',({payload})=>{if(String(payload).startsWith('{')){const m=JSON.parse(payload);
      if(m.type==='MonitorGet')queries.push(m);else if(!['SessionJoin','FactoryGet'].includes(m.type))writes.push(m)}});
    ws.on('framereceived',({payload})=>{if(String(payload).startsWith('{')){const m=JSON.parse(payload);
      if(m.type==='ConfirmationResponse')acks.push(m);if(m.type==='MonitorSample')samples.push(m)}});
  });
  const el=s=>page.locator(s),button=name=>page.getByRole('button',{name,exact:true}),label=name=>page.getByLabel(name,{exact:true});
  const shot=name=>page.screenshot({path:output+'r3-'+name+'.png'});
  const edge=k=>el('.react-flow__edge:has(path[id="lab:'+k+'"])');
  const pipe=(k,ctrl=false)=>edge(k).locator('.react-flow__edge-textbg').click({modifiers:ctrl?['Control']:[]});
  const toggle=()=>button('多物品实验台').click();
  const ready=async()=>{await button('多物品实验台').waitFor();await page.waitForFunction(()=>document.querySelectorAll('.pipe-tag').length===8);await page.waitForTimeout(380)};
  async function preset(id){
    if(!await el('#lab-r3-body').count())await toggle();
    await label('选择多物品预设').selectOption(id);
    page.once('dialog',dialog=>dialog.accept());
    await Promise.all([page.waitForEvent('load'),el('.lab-r3 .lab-reset').click()]);await ready();
    assert(acks.filter(a=>a.factory).at(-1).factory.pipes['lab:A'].itemRules);
  }
  async function step(n){
    if(!await el('#lab-r3-body').count())await toggle();
    await button('单步').click();await page.getByText('第 '+n+' 轮 · 已暂停',{exact:true}).waitFor();
  }
  async function write(control,type){
    const count=writes.length;await control.click();
    for(let i=0;i<100&&!acks.some(a=>a.reqId===writes[count]?.reqId);i++)await page.waitForTimeout(50);
    const req=writes[count], ack=acks.find(a=>a.reqId===req?.reqId);
    assert.equal(req?.type,type);assert(ack?.ok,JSON.stringify(ack));assert.equal(writes.length,count+1);
    await page.waitForTimeout(120);return req;
  }
  try{
    await page.goto(url);await ready();
    await test({page,el,button,label,edge,pipe,shot,ready,preset,toggle,step,write,writes,acks,queries,samples});
    assert.deepEqual(errors,[]);assert.deepEqual(acks.filter(a=>a.ok===false),[]);
    assert(queries.every(q=>!(q.itemPipeId&&q.itemDistributionId)&&(!q.distributionItemId||q.itemDistributionId)));
    console.log('Confirmed',writes.map(w=>w.type),'monitor',queries.length,'replies',samples.length);
  }catch(e){console.log('Errors',errors,'writes',writes.map(m=>m.type),'rejected',acks.filter(a=>!a.ok).map(a=>a.message));
    await shot(moduleURL.split('/').pop()+'-failure');throw e;
  }finally{await page.close()}
}
