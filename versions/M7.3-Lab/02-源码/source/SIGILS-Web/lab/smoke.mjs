// Run with the normal lab port free. Never attach to an already running lab.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import { patch } from 'jsondiffpatch';
import { validateFactoryShape, validateFactoryReferences } from '../packages/factory-model/src/index.ts';
import { buildGroupSplit, buildGroupMerge, buildSlotTransfer } from '../apps/web/src/groupActions.ts';
import { buildPeripheralAdd, buildMachineDelete, buildPipeDeleteBatch } from '../apps/web/src/factoryActions.ts';
import { reconcileMachineMerge } from '../apps/web/src/mergeReconcile.ts';

const server = spawn(process.execPath, ['--import', 'tsx', 'lab/server.ts'], {
  cwd: fileURLToPath(new URL('../', import.meta.url)), stdio: ['ignore', 'pipe', 'inherit'],
});
const url = 'ws://127.0.0.1:3197';
const sockets = [];
async function connect() {
  const socket = new WebSocket(url, { origin: 'http://127.0.0.1:5173' });
  sockets.push(socket);
  await once(socket, 'open');
  return socket;
}
async function call(socket, request, ok = true) {
  const data = { reqId: crypto.randomUUID(), ...request };
  socket.send(JSON.stringify(data));
  const [raw] = await once(socket, 'message');
  const result = JSON.parse(raw.toString());
  assert.equal(result.type, 'ConfirmationResponse');
  assert.equal(result.reqId, data.reqId);
  assert.equal(result.respondingTo, data.type);
  assert.equal(result.ok, ok, JSON.stringify(result));
  return result;
}
const timeout = setTimeout(() => { server.kill(); throw new Error('Lab smoke test timeout'); }, 15000);
try {
  const [ready] = await Promise.race([once(server.stdout, 'data'), once(server, 'exit')]);
  assert.match(String(ready), /127\.0\.0\.1:3197/);
  const socket = await connect();
  const join = { type: 'SessionJoin', sessionId: 'LABX' };
  assert.equal((await call(socket, { ...join, sessionId: 'LAB7' }, false)).error, 'SessionIdNotExist');
  await call(socket, join);
  const other = await connect();
  assert.equal((await call(other, join, false)).error, 'SessionHasEditor');
  await call(other, { type: 'SessionCreate', sessionId: 'ABCD' }, false);
  socket.send('ping');
  assert.equal(String((await once(socket, 'message'))[0]), 'pong');
  const read = async () => (await call(socket, { type: 'FactoryGet' })).factory;
  const factory = await read();
  assert.deepEqual(validateFactoryShape(factory), []);
  assert.equal(Object.keys(factory.machines).length, 7);
  assert.equal(factory.groups['create:fluid_tank_0:fluids'].fluid, true);
  assert.equal(factory.missing['minecraft:barrel_9'], true);
  assert.equal(factory.groups[factory.pipes['lab:fluid'].to].fluid, true);
  const edit = async request => {
    const { diff } = await call(socket, request);
    assert.ok(Array.isArray(diff));
    for (const delta of diff) patch(factory, delta);
    assert.deepEqual(validateFactoryShape(factory), []);
    assert.deepEqual(validateFactoryReferences(factory), []);
    assert.deepEqual(factory, await read());
  };
  await edit({ type: 'PeriphDel', periphId: 'minecraft:barrel_9' });
  assert.equal(factory.missing['minecraft:barrel_9'], undefined);
  const machineId = 'minecraft:chest_0';
  const groupId = machineId + ':g1';
  await edit({ type: 'MachineEdit', machineId, edits: { nickname: '中文改名', x: 200, y: 300 } });
  await edit({ type: 'GroupEdit', groupId, edits: { x: 8, y: 48 } });
  const slots = factory.groups[groupId].slots;
  await edit(buildGroupSplit(factory, groupId, slots.slice(0, 2), '拆分'));
  const split = factory.machines[machineId].groups[1];
  await edit(buildSlotTransfer(factory, groupId, split, [slots[2]]));
  await edit(buildGroupMerge(factory, split, groupId));
  const merge = { type: 'MachineMerge', sourceMachineId: 'minecraft:chest_1', targetMachineId: machineId };
  const before = structuredClone(factory);
  await edit(merge);
  assert.equal(reconcileMachineMerge(before, merge, factory).outcome, 'success');
  const hopper = 'minecraft:hopper_0';
  await edit(buildPeripheralAdd(hopper, { x: 40, y: 80 }));
  assert.equal(factory.groups[hopper + ':g1'].slots.length, 5);
  const pipeId = 'test:pipe';
  await edit({ type: 'PipeAdd', pipe: { id: pipeId, from: groupId, to: hopper + ':g1' } });
  await edit({ type: 'PipeEdit', pipeId, edits: { mode: 'spread', filter: '#forge:ores', nickname: '矿石' } });
  await edit({ type: 'PipeEdit', pipeId, edits: { nickname: '' } });
  await edit(buildPipeDeleteBatch([pipeId, 'lab:output']));
  await call(socket, { type: 'BatchRequest', requests: [
    { type: 'MachineEdit', machineId, edits: { x: 999 } }, { type: 'GroupDel', groupId: 'absent' },
  ] }, false);
  assert.deepEqual(factory, await read());
  await edit(buildMachineDelete(factory, 'minecraft:furnace_0'));
  await edit(buildMachineDelete(factory, hopper));
  await edit(buildPeripheralAdd(hopper, { x: 40, y: 80 }));
  socket.close();
  await once(socket, 'close');
  await call(other, join);
  assert.deepEqual((await call(other, { type: 'FactoryGet' })).factory, factory);
  console.log('PASS: LABX, single editor, Lua edits, UI diff replay, merge verification, rollback and reconnect');
} finally {
  clearTimeout(timeout);
  for (const socket of sockets) socket.terminate();
  if (server.exitCode === null && server.signalCode === null) {
    server.kill();
    await once(server, 'exit');
  }
}
