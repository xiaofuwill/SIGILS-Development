import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1600,height:1000}});
const edits=[],errors=[];
page.setDefaultTimeout(5000);
page.on('pageerror',e=>errors.push(e.message));
page.on('websocket',ws=>{
  assert.equal(ws.url(),'ws://127.0.0.1:3198/');
  ws.on('framesent',({payload})=>{if(String(payload).startsWith('{')){
    const m=JSON.parse(payload); if(m.type==='PipeEdit') edits.push(m.edits);
  }});
});
await page.addInitScript(()=>{window.WebSocket=class extends WebSocket{constructor(){super('ws://127.0.0.1:3198')}}});
const tag=page.locator('[data-testid="rf__edge-lab:output"] .pipe-tag');
const priority=page.getByLabel('运输优先级'),limit=page.getByLabel('单次数量上限');
const save=page.getByRole('button',{name:'保存管道设置'});
const select=async()=>{await tag.waitFor();await page.waitForTimeout(320);await tag.locator('rect').click();await save.waitFor()};
try {
  await page.goto(process.env.SIGILS_CHECK_URL??'http://127.0.0.1:18216/');
  await select();
  console.log('layout:',await page.locator('.pipe-tag text').allTextContents());
  if(process.env.SIGILS_SCREEN)await page.screenshot({path:process.env.SIGILS_SCREEN});
  await priority.fill('-7');await limit.fill('16');await save.click();
  await tag.locator('text').filter({hasText:'16 件'}).waitFor();
  assert.deepEqual(edits,[{priority:-7,limit:16}]);
  await priority.fill('');await priority.press('Tab');assert.equal(await priority.inputValue(),'0');
  await limit.fill('');assert.equal(await limit.inputValue(),'');assert.equal(edits.length,1);
  await save.click();await tag.locator('text').filter({hasText:'16 件'}).waitFor({state:'detached'});
  assert.doesNotMatch(await tag.textContent(),/上限|不限/);
  assert.equal(await limit.inputValue(),'0');assert.deepEqual(edits[1],{priority:0,limit:0});
  await page.reload();await select();
  assert.equal(await priority.inputValue(),'0');assert.equal(await limit.inputValue(),'0');
  await limit.fill('-2');await save.click();await page.locator('.error').waitFor();
  await limit.fill('');await save.click();await page.locator('.error').waitFor({state:'hidden'});
  assert.equal(await limit.inputValue(),'0');assert.equal(edits.length,2);assert.deepEqual(errors,[]);
  console.log('PASS: cleared fields refill; only explicit saves write; confirmed labels, reload, bad limit and no-op');
} finally { await browser.close() }
