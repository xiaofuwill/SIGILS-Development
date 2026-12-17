import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1600,height:1000}});
page.setDefaultTimeout(5000);
const calls=[], errors=[];
page.on('pageerror',e=>errors.push(e.message));
page.on('websocket',s=>{assert.equal(s.url(),'ws://127.0.0.1:3198/');s.on('framesent',({payload})=>{
 if(String(payload).startsWith('{')) calls.push(JSON.parse(payload));
})});
await page.addInitScript(()=>{window.WebSocket=class extends WebSocket {constructor(){super('ws://127.0.0.1:3198')}}});
const btn=name=>page.getByRole('button',{name,exact:true});
const machine=id=>page.locator('.react-flow__node-machine[data-id="'+id+'"]');
const idle=async()=>{await btn('重新同步工厂').waitFor();await page.locator('.operation-note').waitFor({state:'hidden'});};
const snapshot=async()=>{await idle();const d=page.waitForEvent('download');await btn('导出').click();return JSON.parse(await readFile(await (await d).path(),'utf8'))};
const drag=async (from,x,y)=>{const b=await from.boundingBox();assert.ok(b);await page.mouse.move(b.x+b.width/2,b.y+b.height/2);await page.mouse.down();await page.mouse.move(x,y,{steps:22});await page.mouse.move(x+1,y);await page.mouse.up()};
const wire='lab:output',a='minecraft:chest_1',b='minecraft:barrel_0';
const edge=page.locator('[data-testid="rf__edge-lab:output"] .react-flow__edge-textbg');
try{
 await page.goto(process.env.SIGILS_CHECK_URL??'http://127.0.0.1:18216/');
 await machine(a).waitFor(); await idle();await page.waitForTimeout(300);
 assert.equal(await page.getByText('拆分分组').count(),0);
 await edge.click();const toggle=page.getByLabel('启用管道');await toggle.uncheck();
 await page.getByLabel('运输优先级').fill('37');await page.getByLabel('单次数量上限').fill('8');
 await btn('保存管道设置').click();await page.locator('.pipe-disabled').waitFor();
 const edits=calls.filter(x=>x.type==='PipeEdit');assert.equal(edits.length,1);assert.deepEqual(edits[0].edits,{enabled:false,priority:37,limit:8});
 await page.screenshot({path:'../pipe-settings.png'});
 await page.reload();await machine(a).waitFor();await page.waitForTimeout(270);await edge.click();
 assert.equal(await toggle.isChecked(),false);assert.equal(await page.getByLabel('运输优先级').inputValue(),'37');assert.equal(await page.getByLabel('单次数量上限').inputValue(),'8');
 const before=await snapshot();assert.equal(before.pipes[wire].enabled,false);
 // Drag unconnected chest onto barrel: matching inventory folds into a mixed group.
 async function merge(source,target){const t=await machine(target).boundingBox();await drag(machine(source).locator('.machine-title'),t.x+50,t.y+12);await machine(source).waitFor({state:'detached'});await idle()}
 await merge(a,b);assert.equal(await machine(b).locator('.machine-part').count(),2);assert.equal(await machine(b).locator('.machine-title').count(),1);
 await page.screenshot({path:'../merged.png'});
 const part=id=>page.locator('.machine-part[data-peripheral="'+id+'"]');
 const hostBox=await machine(b).boundingBox();
 await drag(part(a),hostBox.x+30,hostBox.y+40);await page.locator('.operation-note').filter({hasText:'空白画布'}).waitFor();
 assert.equal(calls.filter(x=>x.type==='BatchRequest').length,0);
 const detach=async id=>{await drag(part(id),id===a?460:1130,id===a?128:680);await part(id).waitFor({state:'detached'});await idle()};
 await detach(a);await machine(a).waitFor();let f=await snapshot();
 for(const id of [a,b]){const slots=f.machines[id].groups.flatMap(g=>f.groups[g].slots);assert.equal(slots.length,27);assert.ok(slots.every(s=>s.periphId===id))}
 assert.deepEqual(f.pipes,before.pipes);await page.screenshot({path:'../detached.png'});
 // Reverse merge: barrel owns a connected group; CC must re-create the pipe intact.
 await merge(b,a);await detach(b);await machine(b).waitFor();f=await snapshot();assert.deepEqual(f.pipes,before.pipes);
 assert.equal(calls.filter(x=>x.type==='MachineMerge').length,2);assert.equal(calls.filter(x=>x.type==='BatchRequest').length,2);
 assert.equal(calls.filter(x=>x.type==='MachineDel').length,0);
 const id='create:packager_0';await page.locator('.peripheral-row').filter({hasText:id}).getByRole('button',{name:'添加'}).click();
 await machine(id).waitFor();f=await snapshot();const pack=f.groups[f.machines[id].groups[0]];
 assert.deepEqual(pack.slots,[{periphId:id,slot:1}]);assert.equal(pack.nickname,'Package');
 assert.deepEqual(errors,[]);await page.screenshot({path:'../packager.png'});
 console.log('PASS: PipeEdit x1 reload; real drag mixed and wired whole group, 2 merges + 2 atomic detaches, exact pipe roundtrip; packager virtual slot');
}catch(e){console.log(calls.map(x=>x.type),errors,await page.locator('.operation-note,.error').allTextContents());await page.screenshot({path:'../m74-error.png'});throw e}finally{await browser.close()}
