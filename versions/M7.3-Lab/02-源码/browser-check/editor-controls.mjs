import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const browser=await chromium.launch({channel:'msedge',headless:true});
try {
 for(const lab of [false,true]){
  const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true});
  page.setDefaultTimeout(5000);
  const errors=[],calls=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.on('websocket',s=>{assert.equal(s.url(),'ws://127.0.0.1:3198/');s.on('framesent',({payload})=>{if(String(payload).startsWith('{')) calls.push(JSON.parse(payload))})});
  await page.addInitScript(()=>{window.WebSocket=class extends WebSocket {constructor(){super('ws://127.0.0.1:3198')}}});
  await page.goto(lab ? (process.env.SIGILS_CHECK_URL??'http://127.0.0.1:18216/') : (process.env.SIGILS_EDITOR_URL??'http://127.0.0.1:18217/'));
  const btn=name=>page.getByRole('button',{name,exact:true});
  const session=page.locator('.session-input'),inspect=page.getByText('检视面板',{exact:true});
  const online=page.getByText('在线 · 已连接',{exact:true});
  const split=page.getByText('拆分分组',{exact:true}).first();
  const empty=async()=>{await inspect.waitFor({state:'detached'});assert.ok(await split.isVisible());};
  const noImport=async()=>{assert.equal(await page.locator('input[type=file],.file-button').count(),0);assert.equal(await page.getByText('导入',{exact:true}).count(),0);assert.equal(await page.locator('.top-actions button').count(),1);assert.ok(await btn('导出').isEnabled())};
  await session.waitFor();await empty();await noImport();
  if(!lab){
   await session.fill('lab');await session.press('Enter');assert.ok(await btn('连接').isDisabled());assert.equal(calls.length,0);
   await session.fill('labx');assert.equal(await session.inputValue(),'LABX');await session.press('Enter');
  }
  await online.waitFor();await page.waitForFunction(()=>document.querySelectorAll('.react-flow__node-group').length===9);
  await empty();await noImport();
  assert.equal(calls.filter(r=>r.type==='SessionJoin').length,1);
  const download=page.waitForEvent('download');await btn('导出').click();const file=await download;
  assert.equal(file.suggestedFilename(),'factory.json');const f=JSON.parse(await readFile(await file.path(),'utf8'));
  assert.deepEqual([Object.keys(f.machines).length,Object.keys(f.groups).length,Object.keys(f.pipes).length],[7,9,3]);
  await page.waitForTimeout(180);
  if(lab)await page.screenshot({path:'../editor-idle.png'});
  await split.click();const choice=page.locator('.float-panel.right select').first();await choice.selectOption('minecraft:chest_0');
  await page.locator('.react-flow__node[data-id="minecraft:chest_0:g1"] .group-title').click();
  await inspect.waitFor();assert.ok(await page.getByText('容器 · minecraft:chest_0:g1',{exact:true}).isVisible());
  await inspect.click();
  await page.locator('.react-flow__edge').filter({hasText:'minecraft:iron_ore'}).locator('.react-flow__edge-textbg').click();
  await page.getByText('管道名称',{exact:true}).waitFor();
  await page.mouse.click(380,120);await empty();assert.equal(await choice.inputValue(),'minecraft:chest_0');
  await page.locator('.react-flow__node[data-id="minecraft:chest_0"] .machine-title').click();await btn('删除机器').waitFor();
  await page.mouse.click(380,120);await empty();
  await btn('断开连接').click();await page.getByText('离线画布',{exact:true}).waitFor();await noImport();
  if(lab)await session.press('Enter');else await btn('连接').click();
  await online.waitFor();await empty();
  assert.deepEqual(calls.filter(r=>r.type==='SessionJoin').map(r=>r.sessionId),['LABX','LABX']);
  assert.deepEqual(calls.filter(r=>!['SessionJoin','FactoryGet'].includes(r.type)),[]);
  assert.deepEqual(errors,[]);await btn('断开连接').click();await page.close();
  console.log(lab?'LAB':'WEB','PASS: Enter, click, export-only, JSON, inspector selection/clear, independent split state, zero edits');
 }
}finally{await browser.close()}
