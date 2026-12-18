import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';

// Start a fresh isolated LABX first. No fixtures or synthetic positive drags:
// the app talks to the real in-memory Lua controller via the E2E relay.
const url = 'http://127.0.0.1:18280/';
const wsUrl = 'ws://127.0.0.1:3382/';
const id = 'create:item_vault_54';
const browser = await chromium.launch({channel:'msedge',headless:true});
const page = await browser.newPage({viewport:{width:1800,height:1160}});
page.setDefaultTimeout(9000);
const errors = [], writes = [], reads = [], endpoints = [];
page.on('pageerror', e => errors.push(e.message));
page.on('websocket', socket => {
  endpoints.push(socket.url());
  socket.on('framesent', ({payload}) => {
    if (!String(payload).startsWith('{')) return;
    const m = JSON.parse(String(payload));
    if (!['SessionJoin','FactoryGet','MonitorGet','SessionClose'].includes(m.type)) writes.push(m);
  });
  socket.on('framereceived', ({payload}) => {
    if (!String(payload).startsWith('{')) return;
    const m = JSON.parse(String(payload));
    if (m.ok === false) errors.push(m.message || m.error);
    if (m.factory) reads.push(m);
  });
});
// Force only the endpoint, even when the Lab build defaults to its regular port.
await page.addInitScript(endpoint => {
  window.WebSocket = class extends WebSocket { constructor() { super(endpoint); } };
}, wsUrl);
const node = key => page.locator('.react-flow__node[data-id="' + key + '"]');
const machine = node(id), group = n => node(id + ':g' + n);
const chips = n => group(n).locator('.group-slot');
const tail = n => group(n).locator('.slot-aggregate');
const button = name => page.getByRole('button',{name,exact:true});
const online = () => page.getByText('在线 · 已连接',{exact:true}).waitFor();
const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
async function focus() {
  const search = page.getByRole('textbox',{name:'搜索工厂对象'});
  await search.fill(id);
  await search.press('Enter');
  await page.waitForFunction(() => document.querySelector('.react-flow__viewport').style.transform.includes('scale(1.15)'));
  await settle();
}
async function drag(chip, target, blank = false) {
  await chip.waitFor();
  assert.equal(await chip.getAttribute('draggable'),'true');
  const a = await chip.boundingBox(), b = await target.boundingBox();
  const x = blank ? b.x + b.width - 9 : b.x + b.width / 2;
  const y = blank ? b.y + 50 : b.y + b.height / 2;
  const under = await page.evaluate(([x,y]) => document.elementFromPoint(x,y)?.closest('.react-flow__node')?.dataset.id,[x,y]);
  assert.equal(under,await target.evaluate(e=>e.closest('.react-flow__node').dataset.id));
  await page.mouse.move(a.x+a.width/2,a.y+a.height/2);await page.mouse.down();
  await page.mouse.move(x,y,{steps:18});await page.mouse.move(x+1,y);await page.mouse.up();
  await settle();
}
function batch(expected, types) {
  assert.equal(writes.length,expected);
  const m = writes.at(-1);
  assert.equal(m.v,2);assert.equal(m.type,'BatchRequest');
  assert.deepEqual(m.requests.map(r=>r.type),types);
  return m.requests;
}
try {
  await page.goto(url);await online();
  await page.waitForFunction(()=>document.querySelectorAll('.react-flow__edge-path').length===3);
  await page.waitForTimeout(220); // initial fitView is deferred until nodes are measured
  assert.deepEqual(endpoints,[wsUrl]);assert.equal(reads.at(-1).v,2);
  assert.equal(await machine.count(),0,'restart the isolated Lab with a fresh LABX');
  assert.equal(await page.locator('.group-node.is-fluid .slot-draggable').count(),0);
  // Move the camera to clear space so neighbouring Lab machines cannot obscure a drop.
  const map = page.locator('.board-map svg');await map.waitFor();const box = await map.boundingBox();
  await map.click({position:{x:box.width*.76,y:box.height*.24}});await settle();
  await page.locator('.peripheral-row').filter({hasText:id}).getByRole('button',{name:'添加'}).click();
  await tail(1).waitFor();await button('隐藏面板').click();await focus();
  assert.equal(writes.length,1);assert.equal(writes[0].type,'PeriphAdd');
  assert.equal(await chips(1).count(),64);
  assert.equal(await chips(1).nth(62).textContent(),'63');
  assert.equal(await tail(1).textContent(),'#64–1620 · 1557 槽');
  const grid = await group(1).locator('.group-slots').boundingBox(), row = await tail(1).boundingBox();
  assert.ok(Math.abs(row.width-grid.width)<1 && Math.abs(row.y+row.height-grid.y-grid.height)<1);
  if (process.env.SIGILS_EVIDENCE) await machine.screenshot({path:process.env.SIGILS_EVIDENCE});
  await machine.locator('.machine-fold').click();await group(1).locator('.group-meta').waitFor();
  assert.equal(await chips(1).count(),0);
  await group(1).locator('.group-fold').click();await tail(1).waitFor();await settle();
  // The old serialized payload cannot be replayed as an editor drag.
  await machine.evaluate((el,id)=>{
    const dataTransfer=new DataTransfer();
    dataTransfer.setData('application/sigils-slot',JSON.stringify({machineId:id,groupId:id+':g1',slot:{periphId:id,slot:100}}));
    el.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer}));
  },id);
  await drag(tail(1),chips(1).first());assert.equal(writes.length,1);
  await drag(tail(1), machine, true);await tail(2).waitFor();await settle();
  const [add,edit]=batch(2,['GroupAdd','GroupEdit']);
  assert.deepEqual(add.group.ranges,[[id,64,1620]]);assert.deepEqual(edit.edits.ranges,[[id,1,63]]);
  assert.equal(await chips(1).count(),63);assert.equal(await chips(2).count(),64);
  assert.equal(await tail(2).textContent(),'#127–1620 · 1494 槽');
  const [frame,a,b]=await Promise.all([machine.boundingBox(),group(1).boundingBox(),group(2).boundingBox()]);
  for (const c of [a,b]) assert.ok(c.x>frame.x && c.y>frame.y && c.x+c.width<frame.x+frame.width && c.y+c.height<frame.y+frame.height);
  assert.ok(a.x+a.width<b.x || b.x+b.width<a.x || a.y+a.height<b.y || b.y+b.height<a.y);
  await drag(tail(2),chips(1).first());await tail(1).waitFor();await settle();
  const moves=['GroupEdit','GroupEdit'];
  const [source,dest]=batch(3,moves);
  assert.deepEqual(source.edits.ranges,[[id,64,126]]);assert.deepEqual(dest.edits.ranges,[[id,1,63],[id,127,1620]]);
  assert.equal(await chips(2).count(),63);
  await drag(chips(2).first(),tail(1));await chips(2).nth(62).waitFor({state:'detached'});await settle();
  assert.deepEqual(batch(4,moves)[1].edits.ranges,[[id,1,63],[id,127,1620],[id,64,64]]);
  assert.equal(await tail(1).textContent(),'聚合 · 1495 槽 · 2 段');
  await drag(tail(1),chips(2).first());await tail(2).waitFor();await settle();
  assert.deepEqual(batch(5,moves)[1].edits.ranges,[[id,65,1620],[id,64,64]]);
  await button('显示面板').click();const before=reads.length;
  await button('重新同步工厂').click();
  await button('重新同步工厂').waitFor();
  await group(2).locator('.slot-aggregate[draggable=true]').waitFor();
  await settle();assert.equal(reads.length,before+1);
  const {groups}=reads.at(-1).factory;
  assert.deepEqual(groups[id+':g1'].ranges,[[id,1,63]]);
  assert.deepEqual(groups[id+':g2'].ranges,[[id,65,1620],[id,64,64]]);
  assert.equal(writes.length,5);assert.deepEqual(errors,[]);
  console.log('PASS: real V2 Lab, 1620 → 63+1, manual fold, forged/self drop rejected, split, ordinary and non-contiguous aggregate transfers, resync');
} catch (error) {
  console.error({errors,endpoints,writes:writes.map(m=>m.type),reads:reads.length,note:await page.locator('.operation-note').allTextContents()});throw error;
} finally { await browser.close(); }
