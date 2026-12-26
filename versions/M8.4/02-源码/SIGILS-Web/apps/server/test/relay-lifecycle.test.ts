// Run the actual relay callbacks against two in-memory transports, never listen.
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LOGISTICS_CAPABILITIES as caps } from '../src/capabilities.js';

const host = vi.hoisted(() => ({ accept: undefined as ((peer: Peer) => void) | undefined }));
vi.mock('node:http', () => ({ createServer: () => ({ listen: vi.fn() }) }));
vi.mock('ws', () => ({ WebSocket: class {}, WebSocketServer: class {
  on(name: string, callback: (peer: Peer) => void) {
    if (name === 'connection') host.accept = callback;
  }
} }));
class Peer extends EventEmitter {
  readyState = 1;
  readonly messages: Record<string, unknown>[] = [];
  constructor() { super(); if (!host.accept) throw Error('relay not initialized'); host.accept(this); }
  send(raw: string) { this.messages.push(JSON.parse(raw)); }
  close() { this.readyState = 3; this.emit('close'); }
  receive(type: string, reqId: string, fields: Record<string, unknown> = {}) {
    this.emit('message', JSON.stringify({ v: 2, type, reqId, ...caps, ...fields }));
  }
  last() { return this.messages.at(-1); }
}
beforeEach(async () => { vi.useFakeTimers(); vi.resetModules(); await import('../src/index.js'); });
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); host.accept = undefined; });

it.each([false, true])('requires a fresh snapshot on controller change (disconnect=%s)', disconnect => {
  const cc = new Peer(), web = new Peer();
  const scope = { sessionId: 'MOCK' };
  cc.receive('SessionCreate', 'create', scope);
  web.receive('SessionJoin', 'join', scope);
  function snapshot(target: Peer, id: string) {
    web.receive('FactoryGet', id);
    expect(target.last()?.reqId).toBe(id);
    target.receive('ConfirmationResponse', id, { respondingTo: 'FactoryGet', ok: true, factory: {} });
  }
  const reply = cc.last();
  snapshot(cc, 'read1');
  web.receive('BatchRequest', 'edit1');
  expect(cc.last()?.reqId).toBe('edit1');
  if (disconnect) {
    cc.close();
    expect(web.last()).toMatchObject({ type: 'CcConnectionChanged', online: false });
    web.receive('BatchRequest', 'offline');
    expect(web.last()).toMatchObject({ ok: false, error: 'PeerNotConnected' });
  }
  const next = new Peer();
  next.receive('SessionRejoin', 'rejoin', { ...scope, ccReconnectToken: reply?.ccReconnectToken });
  expect(web.last()).toMatchObject({ type: 'CcConnectionChanged', online: true });
  const seen = web.messages.length;
  cc.receive('CcUpdatedFactory', 'late', { diff: [] });
  cc.close();
  expect(web.messages).toHaveLength(seen);
  web.receive('BatchRequest', 'before-read');
  expect(web.last()).toMatchObject({ ok: false, reqId: 'before-read' });
  expect(next.messages.map(m => m.reqId)).toEqual(['rejoin']);
  snapshot(next, 'read2');
  web.receive('BatchRequest', 'edit2');
  expect(next.messages.map(m => m.reqId)).toEqual(['rejoin', 'read2', 'edit2']);
});
