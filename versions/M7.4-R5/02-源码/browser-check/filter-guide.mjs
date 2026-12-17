import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
const browser=await chromium.launch({channel:'msedge',headless:true});
try {
 for(const lab of [false,true]){
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  page.setDefaultTimeout(6000);
  const errors=[],calls=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.on('websocket',s=>{assert.equal(s.url(),'ws://127.0.0.1:3198/');s.on('framesent',({payload})=>{if(String(payload).startsWith('{')) calls.push(JSON.parse(payload))})});
  await page.addInitScript(()=>{window.WebSocket=class extends WebSocket {constructor(){super('ws://127.0.0.1:3198')}}});
  await page.goto(lab ? (process.env.SIGILS_CHECK_URL??'http://127.0.0.1:18216/') : (process.env.SIGILS_EDITOR_URL??'http://127.0.0.1:18217/'));
  const btn=name=>page.getByRole('button',{name,exact:true});
  if(!lab){await page.locator('.session-input').fill('labx');await page.locator('.session-input').press('Enter')}
  await page.getByText('在线 · 已连接',{exact:true}).waitFor();
  const add=page.locator('.peripheral-row').getByRole('button',{name:'添加',exact:true});
  assert.equal(await add.count(),4);assert.equal(await btn('添加为机器').count(),0);
  const edge=page.locator('.react-flow__edge[data-testid="rf__edge-lab:input"] .react-flow__edge-textbg');
  await edge.click();
  const summary=page.locator('.filter-guide summary'),input=page.locator('#pipe-filter'),example=page.locator('.example');
  await summary.waitFor();assert.equal(await example.first().isVisible(),false);
  const before=await input.inputValue();await summary.click();
  assert.equal(await btn('基础名单').getAttribute('aria-pressed'),'true');
  assert.deepEqual(await example.locator('code').allTextContents(),['&iron_ingot','!&iron_ingot','&iron_ingot|&gold_ingot','!&iron_ingot !&gold_ingot']);
  const initial=await page.locator('.filter-guide').evaluate(n=>n.scrollWidth<=n.clientWidth+1);assert.ok(initial);
  if(lab) await page.locator('.filter-guide').screenshot({path:'../guide.png'});
  let count=0;
  for(const name of ['组合过滤','特殊过滤','高级匹配','基础名单']){
    await btn(name).click();count+=await example.count();
    assert.ok(await example.evaluateAll(items=>items.every(el=>el.scrollWidth<=el.clientWidth+1)));
  }
  assert.equal(count,30);assert.equal(await input.inputValue(),before);
  const rule=lab?'并列白名单':'并列黑名单';
  const value=lab?'&iron_ingot|&gold_ingot':'!&iron_ingot !&gold_ingot';
  await example.filter({hasText:rule}).click();
  assert.equal(await input.inputValue(),value);assert.equal(await example.first().isVisible(),false);
  assert.equal(calls.filter(r=>r.type==='PipeEdit').length,0);
  await btn('保存管道设置').click();await page.locator('.relations').filter({hasText:value}).waitFor();
  const edits=calls.filter(r=>r.type==='PipeEdit');assert.equal(edits.length,1);assert.deepEqual(edits[0].edits,{filter:value});
  if(lab){await add.first().click();await page.waitForFunction(()=>document.querySelectorAll('.react-flow__node-machine').length===8);assert.equal(await add.count(),3);}
  assert.deepEqual(errors,[]);await btn('断开连接').click();await page.close();
  console.log(lab?'Lab':'Standalone',count,'examples, one confirmed edit:',value);
 }
} finally {await browser.close()}
