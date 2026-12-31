import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chromium} from 'playwright-core';
import {demo,build} from '../demo.mjs';
import {text,tab,fit} from './lab.mjs';

test('offline HTML reproduces the shared view, without opening a network connection',{timeout:30000},async()=>{
  assert.equal(readFileSync(demo,'utf8').replace(/\r\n/g,'\n'),build());
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    const context=await browser.newContext({offline:true,locale:'zh-CN'});
    const page=await context.newPage(),external=[],errors=[];
    page.setDefaultTimeout(4800);
    page.on('request',r=>{if(!/^(file|data):/.test(r.url()))external.push(r.resourceType())});
    page.on('websocket',()=>external.push('socket'));page.on('pageerror',e=>errors.push(e.name));
    await page.goto(demo.href);
    await page.getByText('离线体验').waitFor();await text(page,'minecraft:coal');
    assert.equal(await page.locator('input[type=password],#account,#pair').count(),0);
    assert.deepEqual(await page.locator('.metric strong').allTextContents(),['338','418','6','8']);
    for(const [w,h] of [[320,568],[390,844],[1280,800]]){
      await fit(page,w,h);await page.fill('#search','合金暂存');await text(page,'create:andesite_alloy');
      await tab(page,'fluids');await text(page,'24,000 / 32,000 mB');await text(page,'当前为空');
      await tab(page,'pipes');await text(page,'3,250 mB');await page.click('#next');await text(page,'运输线 9');
      await tab(page,'machines');await page.fill('#search','石英');await text(page,'石英供料器');
      await page.click('#leave');await text(page,'minecraft:coal');assert.equal(await page.inputValue('#search'),'');
    }
    assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  }finally{await browser.close()}
});
