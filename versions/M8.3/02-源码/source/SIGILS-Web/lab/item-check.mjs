// Run from SIGILS-Web with node --import tsx lab/item-check.mjs (SIGILS_NATIVE=0 or 1).
// Only connect after our private relay and Lua controller have bound the smoke port.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {setTimeout as delay} from 'node:timers/promises';
import {WebSocket} from 'ws';
import {LOGISTICS_CAPABILITIES, supportsLogistics} from '../apps/server/src/capabilities.ts';
import {frames, Receiver} from '../apps/server/src/frames.ts';
import {applyDiffs} from '../apps/web/src/websocket/useSigilsConnection.ts';
import {parseMonitor} from '../apps/web/src/monitor.ts';
import {decodeFactory} from '../packages/factory-model/src/slotCodec.ts';
import {compactRequest} from '../packages/protocol/src/compact.ts';

const native = process.env.SIGILS_NATIVE === '1';
const log = data => console.log(JSON.stringify({native, ...data}));
const server = spawn(process.execPath, ['--import', 'tsx', 'lab/server.ts'], {
  env: {...process.env, SIGILS_LARGE_TEST:'0', SIGILS_SMOKE:'1', SIGILS_WORKSHOP_DEMO:'0'},
  stdio: ['ignore', 'pipe', 'pipe'], windowsHide:true,
});
createInterface({input:server.stderr}).on('line', stderr => log({stderr}));
const output = createInterface({input:server.stdout});
let socket, factory, seq = 0;
const join = {type:'SessionJoin', sessionId:'LABX', ...LOGISTICS_CAPABILITIES};
const from = 'minecraft:chest_0:g1', to = 'minecraft:chest_1:g1';
const iron = 'minecraft:iron_ingot', coal = 'minecraft:coal';
const rules = minimum => [
  {itemId:iron, enabled:true, refillBelow:4, refillTo:9, reserve:80, limit:3, match:'all',
    conditions:[{side:'target', itemId:coal, op:'ge', value:minimum}]},
  {itemId:coal, enabled:true, refillBelow:1, refillTo:4, reserve:2, limit:2, match:'any', conditions:[]},
];
const edit = edits => ({type:'PipeEdit', pipeId:'a', edits});
const batch = (...requests) => ({type:'BatchRequest', requests:requests.map((q,i) => ({...q, reqId:'child'+i}))});
async function connect() {
  socket = new WebSocket('ws://127.0.0.1:3380');
  await once(socket, 'open');
}
async function ask(payload, expected = true) {
  // Malformed edits must reach the wire even when the editor already rejects them locally.
  const input = {...payload, reqId:'i'+(++seq)};
  const request = expected ? compactRequest(input) : {...input, v:2};
  const ws = socket, rx = new Receiver(() => ws.terminate());
  let cleanup;
  const reply = await new Promise((resolve, reject) => {
    const close = code => reject(Error('Closed before '+request.reqId+': '+code));
    const read = raw => {
      try {
        const text = rx.read(raw.toString());
        if (text !== undefined) resolve(JSON.parse(text));
      } catch (e) { reject(e); }
    };
    ws.once('error', reject).once('close', close).on('message', read);
    cleanup = () => { rx.clear(); ws.off('error', reject).off('close', close).off('message', read); };
    for (const frame of frames(JSON.stringify(request))) ws.send(frame);
  }).finally(() => cleanup());
  log({request, reply});
  assert.equal(reply.v, 2);
  assert.equal(reply.reqId, request.reqId);
  assert.equal(reply.ok, expected);
  if (payload.type === 'MonitorGet') assert.equal(reply.type, 'MonitorSample');
  else {
    assert.equal(reply.type, 'ConfirmationResponse');
    assert.equal(reply.respondingTo, request.type);
  }
  if (payload.type === 'SessionJoin' || payload.type === 'FactoryGet') {
    assert.equal(reply.itemRules, 1);
    assert.equal(reply.itemDistribution, 1);
    assert.ok(supportsLogistics(reply));
  }
  return reply;
}
async function snapshot() {
  const {factory:raw} = await ask({type:'FactoryGet', ...LOGISTICS_CAPABILITIES});
  return decodeFactory({formatVersion:2, factory:raw});
}
async function change(request) {
  const {diff} = await ask(request);
  factory = applyDiffs(factory, diff);
  assert.deepEqual(factory, await snapshot());
}
async function rollback(request) {
  const reply = await ask(request, false);
  assert.deepEqual(reply.diff ?? [], []);
  assert.deepEqual(await snapshot(), factory);
}
async function sample(itemPipeId) {
  const groupIds = [from, to];
  const raw = await ask({type:'MonitorGet', groupIds, ...(itemPipeId ? {itemPipeId} : {})});
  if (!itemPipeId) assert.ok(!Object.hasOwn(raw, 'itemDetails'));
  const {groups, pipes} = parseMonitor(raw, groupIds, factory);
  assert.equal(groups[from].state, 'ok');
  assert.equal(groups[to].state, 'ok');
  return {details:raw.itemDetails, pipe:pipes.a, source:groups[from], target:groups[to]};
}
async function settle(total, ready) {
  // Independent 100 ms controller ticks; the last condition read may predate the last receipt.
  for (let i=0; i<8; i++) {
    await delay(550);
    const result = await sample('a');
    const {details, pipe} = result;
    assert.equal(details.pipeId, 'a');
    assert.ok(Number.isSafeInteger(details.sampledAtMs) && details.sampledAtMs >= 0);
    assert.deepEqual(details.rows.map(row => row.itemId), [iron, coal]);
    assert.ok(pipe.total <= total);
    if (pipe.total === total && ready(details.rows[0])) return result;
  }
  assert.fail('Did not settle at '+total+' receipts');
}
function receipts(row, total) {
  assert.deepEqual([row.total, row.recent5, row.recent60], [total, total, total]);
}
function inventory({source, target}, n) {
  assert.equal(source.items.find(item => item.name === iron).count, 96-n);
  assert.deepEqual(Object.fromEntries(target.items.map(item => [item.name, item.count])),
    n ? {[iron]:n, [coal]:4} : {[coal]:4});
  assert.equal(target.other, 0);
}

async function run() {
  const [line] = await Promise.race([once(output,'line'), once(server,'exit')]);
  assert.match(String(line), /^\[lab\] ws:\/\/127\.0\.0\.1:3380\s+LABX\b/);
  await connect();
  const old = {type:'SessionJoin', sessionId:'LABX', stockPolicy:1, distributionPolicy:1, itemRules:1, v:2, reqId:'old'};
  const rejected = once(socket, 'close');
  socket.once('message', () => socket.close()); // A reply instead of a protocol rejection is a failure.
  socket.send(JSON.stringify(old));
  const [code] = await rejected;
  log({request:old, close:code});
  assert.equal(code, 4009);
  await connect();
  await ask(join);
  const base = {from, mode:'natural', enabled:false};
  const add = batch(
    {type:'PipeAdd', pipe:{...base, id:'a', to, limit:4, intervalTicks:1, itemRules:rules(5)}},
    {type:'PipeAdd', pipe:{...base, id:'b', to:'minecraft:barrel_0:g1'}},
  );
  await ask(add, false); // The relay has not verified this controller's snapshot yet.
  factory = await snapshot();
  assert.ok(!factory.pipes.a && !factory.pipes.b);
  await change(add);
  assert.deepEqual(factory.pipes.a.itemRules, rules(5));
  const [first] = rules(5);
  await rollback(batch({type:'PipeEdit', pipeId:'b', edits:{limit:2}}, edit({itemRules:[first, first]})));
  await rollback(edit({itemRules:[{...first, conditions:[{...first.conditions[0], extra:true}]}]}));
  await rollback(edit({stockItem:iron}));
  await rollback(edit({itemRules:[{...first, conditions:{}}]}));
  await rollback(edit({itemRules:[{...first, conditions:[null]}]}));
  await rollback(edit({itemRules:null}));
  // Same source, priority and legacy stock settings; the rules are the only incompatibility.
  await rollback({type:'DistributionAdd', distributionId:'dist:test', distribution:{name:'test',
    enabled:false, mode:'equal', limit:0, intervalTicks:0, members:['a','b'].map(pipeId => ({pipeId, weight:1}))}});

  await change(edit({enabled:true}));
  const waiting = await settle(4, row => row.checks?.[0]?.value === 4);
  const [blocked, fuel] = waiting.details.rows;
  assert.equal(blocked.reason, 'condition');
  assert.deepEqual(blocked.checks, [{index:1, value:4, result:'false'}]);
  receipts(blocked, 0); receipts(fuel, 4); receipts(waiting.pipe, 4);
  inventory(waiting, 0);
  assert.equal((await sample()).pipe.total, 4); // Details must not become a subscription.

  await change(edit({itemRules:rules(4)}));
  assert.deepEqual(factory.pipes.a.itemRules, rules(4));
  const closed = once(socket, 'close');
  socket.close(); await closed;
  await delay(600);
  await connect(); await ask(join);
  await ask(edit({itemRules:false}), false); // Verification must not leak across connections.
  assert.deepEqual(await snapshot(), factory);
  const moved = await settle(13, row => row.reason === 'satisfied');
  assert.deepEqual(moved.details.rows[0].checks, [{index:1, value:4, result:'true'}]);
  receipts(moved.details.rows[0], 9); receipts(moved.details.rows[1], 4); receipts(moved.pipe, 13);
  inventory(moved, 9);

  await change(edit({itemRules:false, stockItem:iron, refillBelow:10, refillTo:12, reserve:80}));
  assert.ok(!Object.hasOwn(factory.pipes.a, 'itemRules'));
  assert.equal(factory.pipes.a.stockItem, iron);
  let legacy;
  for (let i=0; i<8; i++) {
    await delay(550);
    legacy = await sample('a');
    assert.equal(legacy.details, undefined);
    if (legacy.target.items.find(item => item.name === iron)?.count >= 12) break;
  }
  inventory(legacy, 12);
  log({status:'PASS', test:'M8.3 itemRules', multi:{iron:9, coal:4}, legacyIron:12});
}
let timer;
try {
  await Promise.race([run(), new Promise((_,reject) => {
    timer = setTimeout(() => reject(Error('item-check timeout')), 25000);
  })]);
} catch (e) {
  log({status:'FAIL', error:e.stack ?? String(e)});
  process.exitCode = 1;
} finally {
  clearTimeout(timer);
  socket?.terminate();
  server.kill();
}
