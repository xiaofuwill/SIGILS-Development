// Ephemeral Chrome profile and virtual WebAuthn devices for automated tests only.
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash,X509Certificate} from 'node:crypto';
import {chromium} from 'playwright-core';
import selfsigned from 'selfsigned';
import assert from 'node:assert/strict';
import {launch} from '../src/server.mjs';
import {localEditor} from '../src/local.mjs';

export async function lab({open,interval=180,tls=true}={}){
  const dir=mkdtempSync(join(tmpdir(),'sigils-m10-test-'));
  const args=[];let pair,service,browser;
  const close=async()=>{try{await browser?.close()}finally{try{await service?.close()}finally{rmSync(dir,{recursive:true,force:true,maxRetries:3})}}};
  try{
    if(tls){
      const cert=await selfsigned.generate([{name:'commonName',value:'localhost'}],{keySize:2048,algorithm:'sha256',extensions:[{name:'subjectAltName',altNames:[{type:2,value:'localhost'}]}]});
      pair={key:cert.private,cert:cert.cert};
      const spki=new X509Certificate(pair.cert).publicKey.export({type:'spki',format:'der'});
      args.push('--ignore-certificate-errors-spki-list='+createHash('sha256').update(spki).digest('base64'));
    }
    service=await launch({dir,open:open??localEditor,port:0,tls:pair,interval});
    browser=await chromium.launch({channel:'chrome',headless:true,args});
    const errors=[];
    async function device(width=390,height=844){
      const context=await browser.newContext({isMobile:width<800,hasTouch:width<800,viewport:{width,height},locale:'zh-CN',timezoneId:'Asia/Shanghai'});
      const page=await context.newPage();page.setDefaultTimeout(10000);
      page.on('pageerror',e=>errors.push(e.name));
      const client=await context.newCDPSession(page);await client.send('WebAuthn.enable');
      await client.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}});
      const res=await page.goto(service.origin);assert.equal(res.status(),200);
      assert.equal(res.headers()['cache-control'],'no-store');
      assert.ok(await page.evaluate(()=>isSecureContext&&!!window.PublicKeyCredential?.parseCreationOptionsFromJSON));
      await page.waitForSelector('#sign:visible');return page;
    }
    return {service,version:browser.version(),device,errors,close};
  }catch(e){await close();throw e}
}
export async function enroll(page,invite,label){
  await page.click('#bind');await page.fill('#label',label);await page.fill('#invite',invite);
  const post=page.waitForResponse(res=>res.url().endsWith('/enroll/verify'));
  await page.click('#enroll .primary');assert.equal((await post).status(),200,'registration');await page.waitForSelector('#pair:visible');
}
export async function connect(page,code){
  await page.fill('#code',code);await page.click('#pair .primary');await page.waitForSelector('#monitor:visible',{timeout:20000});
  await page.waitForFunction(()=>document.getElementById('health').textContent.includes('运行正常'),null,{timeout:18000});
}
export async function fit(page,width,height){
  await page.setViewportSize({width,height});await page.waitForTimeout(60);
  const summary=await page.evaluate(()=>({width:document.documentElement.scrollWidth,inner:innerWidth,small:[...document.querySelectorAll('button')].filter(n=>n.offsetWidth&&n.offsetHeight<44).length}));
  assert.ok(summary.width<=summary.inner&&summary.inner===width,'layout width '+width);assert.equal(summary.small,0);
}
export async function tab(page,name){await page.click('[data-tab="'+name+'"]')}
export async function text(page,s){await page.locator('#list').getByText(s,{exact:false}).first().waitFor({state:'visible',timeout:12000})}
