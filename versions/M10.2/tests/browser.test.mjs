import {test} from 'node:test';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {localFixture} from './fixture.mjs';
import {lab,enroll,connect,fit,tab,text} from './lab.mjs';

const record=process.env.SIGILS_RECORD==='1';
const destination=file=>new URL('../evidence/'+file,import.meta.url);
async function picture(page,name){if(record)await page.screenshot({path:(await import('node:url')).fileURLToPath(destination(name+'.png')),fullPage:true,animations:'disabled'})}
async function empty(page){assert.ok(await page.locator('#monitor').isHidden());for(const selector of ['#health','#totals','#list','#note','#page','#clock'])assert.equal(await page.textContent(selector),'')}
async function logout(page){await page.click('#account');await page.click('#logout');await page.waitForSelector('#sign:visible');await empty(page)}
async function login(page){const req=page.waitForResponse(res=>res.url().endsWith('/login/verify'));await page.click('#login');assert.equal((await req).status(),200);await page.waitForSelector('#pair:visible')}
async function eventually(fn){for(let i=0;i<100;i++){if(fn())return;await delay(50)}throw Error('state did not settle')}
const sizes=[[320,568],[360,740],[390,844],[430,932],[768,1024],[1280,800]];

test('HTTPS + WSS, two virtual passkeys, factory projection and revocation',{timeout:90000},async t=>{
  const fixture=await localFixture();let ctx;
  try{
    ctx=await lab({open:fixture.open});const {service}=ctx;
    const owner=await ctx.device(1280,800),mobile=await ctx.device();let secureSocket=false;
    mobile.on('websocket',ws=>{secureSocket=ws.url()===service.origin.replace('https:','wss:')+'/v2'});
    await t.test('signed out, handset and desktop sign-in layouts',async()=>{
      assert.deepEqual(await mobile.evaluate(async()=>await(await fetch('/api/me')).json()),{role:null});
      assert.equal(await mobile.evaluate(async()=>(await fetch('/api/devices')).status),403);
      await empty(mobile);await picture(owner,'desktop-login');
      for(const [w,h] of sizes)await fit(mobile,w,h);await fit(mobile,390,844);await picture(mobile,'mobile-login');
    });
    await t.test('owner registers, signs out and signs back in',async()=>{
      await enroll(owner,service.store.issue('owner'),'测试电脑');await logout(owner);await login(owner);
      assert.equal(service.store.list().length,1);assert.equal(service.store.list()[0].role,'owner');
    });
    await t.test('owner invites a read-only device, viewer enrolls and signs back in',async()=>{
      // The disposable test store supplies its invitation to the test user in memory.
      const issue=service.store.issue.bind(service.store);let invite;
      service.store.issue=role=>{assert.equal(role,'viewer');return invite=issue(role)};
      await owner.click('#account');await owner.click('#issue');await owner.waitForSelector('#gift:visible');
      service.store.issue=issue;await owner.click('#done');await enroll(mobile,invite,'测试手机');invite=undefined;
      assert.equal(service.store.list().length,2);assert.equal(service.store.list()[1].role,'viewer');
      await logout(mobile);await login(mobile);await mobile.click('#account');assert.ok(await mobile.isHidden('#owner'));await mobile.click('#done');
      assert.equal(await mobile.evaluate(async()=>(await fetch('/api/devices')).status),403);
      assert.equal(await mobile.evaluate(async()=>(await fetch('/api/invite',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).status),403);
      assert.ok(!service.store.db.prepare('SELECT COUNT(*) AS n FROM invites').get().n);
    });
    await t.test('read-only pairing, stock units and pagination',async()=>{
      await connect(mobile,fixture.code);assert.ok(secureSocket);await text(mobile,'minecraft:coal');
      assert.deepEqual(await mobile.locator('.metric strong').allTextContents(),['338','418','6','8']);
      await picture(mobile,'mobile-stock');for(const [w,h] of sizes)await fit(mobile,w,h);
      await fit(mobile,1280,800);await picture(mobile,'desktop-stock');await fit(mobile,390,844);
      await mobile.click('#next');await text(mobile,'create:andesite_alloy');await text(mobile,'需要手动采样');await text(mobile,'离线');
      assert.ok(!(await mobile.textContent('#list')).includes('minecraft:coal'));
      await mobile.click('#prev');await text(mobile,'minecraft:coal');
    });
    await t.test('fluid, route and machine views, search, empty state and layouts',async()=>{
      await tab(mobile,'fluids');await text(mobile,'24,000 / 32,000 mB');await text(mobile,'当前为空');
      assert.equal(await mobile.locator('progress').count(),3);await picture(mobile,'mobile-fluids');
      for(const [w,h] of sizes)await fit(mobile,w,h);await fit(mobile,390,844);
      await tab(mobile,'pipes');await text(mobile,'3,250 mB');await text(mobile,'3,600 件');
      await mobile.fill('#search','冷却水补给');assert.equal(await mobile.locator('.row').count(),1);
      await text(mobile,'35,250 mB');await mobile.fill('#search','不存在的管道');await text(mobile,'没有匹配');
      await tab(mobile,'machines');await text(mobile,'石英供料器');await mobile.click('#next');await text(mobile,'仓库 8');
      await mobile.fill('#search','minecraft:barrel_337');await text(mobile,'仓库 337');
      await tab(mobile,'stocks');await text(mobile,'minecraft:coal');
    });
    await t.test('runtime disconnect, legacy lock, missing receipt and recovery are distinct',async()=>{
      try{
        for(const [reason,count,label] of [['auto_read',2,'自动恢复中'],['read',2,'局部隔离'],['unknown',2,'回执待核实'],[undefined,0,'运行正常']]){
          fixture.safety={state:'running',reason,inflight:0,count,devices:['private-example']};
          const expected=label+' · 锁定 '+count;
          await mobile.getByText(expected,{exact:true}).waitFor({timeout:6500});
          assert.equal(await mobile.textContent('#health'),expected);
          assert.equal(await mobile.locator('#health').evaluate(n=>n.classList.contains('warn')),count!==0);
        }
      }finally{delete fixture.safety}
    });
    await t.test('drop late sample and reload on a factory update',async()=>{
      fixture.pause=true;await eventually(()=>!!fixture.resume);fixture.graph.groups['minecraft:barrel_0:g1'].nickname='更新后的原料仓';
      fixture.notify();await mobile.waitForSelector('#working:visible');await empty(mobile);
      fixture.pause=false;fixture.resume();delete fixture.resume;
      await text(mobile,'更新后的原料仓');await text(mobile,'minecraft:coal');assert.equal(fixture.stats.snapshots,2);
    });
    await t.test('expired values disappear and the next valid sample restores them',async()=>{
      fixture.pause=true;await eventually(()=>!!fixture.resume);
      await mobile.getByText('采样已过期',{exact:true}).waitFor({timeout:10500});
      assert.ok(!(await mobile.textContent('#list')).includes('minecraft:coal'));
      fixture.pause=false;fixture.resume();await text(mobile,'minecraft:coal');
    });
    await t.test('device revocation closes a live stream and clears all data',async()=>{
      await owner.click('#account');await owner.waitForSelector('#devices button:visible');
      owner.once('dialog',d=>d.accept());await owner.click('#devices button');await mobile.waitForSelector('#sign:visible');
      await empty(mobile);assert.equal(service.store.list().length,1);
      assert.deepEqual(await mobile.evaluate(async()=>await(await fetch('/api/me')).json()),{role:null});
      const n=fixture.stats.samples;await delay(520);assert.equal(fixture.stats.samples,n);
      await owner.click('#done');await connect(owner,fixture.code);await text(owner,'minecraft:coal');await owner.click('#leave');await empty(owner);await logout(owner);
    });
    fixture.check();assert.equal(fixture.stats.writes,0);assert.ok(fixture.stats.frames>fixture.stats.snapshots);assert.equal(fixture.stats.maxGroups,3);
    assert.deepEqual(ctx.errors,[]);
    const out={at:new Date().toISOString(),chrome:ctx.version,origin:'localhost',https:true,wss:secureSocket,testAuthenticator:'two virtual CTAP2 devices',layoutSizes:sizes,layoutViews:['login','stock','fluids'],upstream:'synthetic V2',...fixture.stats,clearedOnRevocation:true,refreshedAfterChange:true,expiryCleared:true};
    if(record)t.after(()=>{if(t.passed)writeFileSync(destination('browser.json'),JSON.stringify(out,null,2)+'\n')});
  }finally{await ctx?.close();await fixture.close()}
});
test('loopback HTTP preview is a secure context in Chrome',{timeout:45000},async()=>{
  const f=await localFixture();let ctx;
  try{ctx=await lab({open:f.open,tls:false});const p=await ctx.device();await enroll(p,ctx.service.store.issue('owner'),'预览');await connect(p,f.code);await text(p,'minecraft:coal');await logout(p);assert.deepEqual(ctx.errors,[])}
  finally{await ctx?.close();await f.close()}
});
