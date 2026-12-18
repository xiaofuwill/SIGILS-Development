import { LOGISTICS_CAPABILITIES, supportsLogistics, writesPolicy } from '../apps/server/src/capabilities.ts';
import { frames, Receiver, FRAME } from '../apps/server/src/frames.ts';
import { labApi, localHost, localOrigin } from './labApi.ts';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { isSigilsSessionCode, sendJson, SessionManager } from '../apps/server/src/session-manager.ts';
import { distributionRequestError, monitorSelectorError, hasRequestId, isFactoryUpdateRequestType, isSingleOnlyRequestType } from '../packages/protocol/src/index.ts';

const host = '127.0.0.1';
const port = process.env.SIGILS_LARGE_TEST === '1' ? 3383 : process.env.SIGILS_SMOKE === '1' ? 3380 : process.env.SIGILS_E2E === '1' ? 3382 : 3284;
const demo = (port === 3284 && process.env.SIGILS_DISTRIBUTION_DEMO !== '0') ||
  (port === 3382 && process.env.SIGILS_DISTRIBUTION_DEMO === '1');
const code = 'LABX'; // Relay and browser both require four uppercase ASCII letters.
if (!isSigilsSessionCode(code)) throw new Error('Invalid lab session code');

const server = createServer((req, res) => {
  if (demo && req.url === '/lab') return api(req,res);
  // A legacy browser fixture may probe for the button. Advertise no feature,
  // not a cross-origin network error; never start a controller command here.
  if (!demo && req.url==='/lab' && req.method==='GET' && req.headers.origin &&
      localHost(req.headers.host,port) && localOrigin(req.headers.origin,port)) {
    res.writeHead(200,{'content-type':'application/json','cache-control':'no-store',
      'access-control-allow-origin':req.headers.origin});
    return res.end('{"ok":false}');
  }
  res.writeHead(req.url === '/healthz' || req.url === '/' ? 200 : 404,
    { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify({ ok: res.statusCode === 200, service: 'sigils-local-lab', sessionId: code }));
});
const relay = new WebSocketServer({
  server, path: '/', maxPayload: FRAME, perMessageDeflate: false,
  verifyClient: ({ origin,req }: { origin?:string; req:import('node:http').IncomingMessage }) => demo
    ? localHost(req.headers.host,port) && (origin === undefined || localOrigin(origin,port))
    : !origin || /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin),
});
const manager = new SessionManager({ idleTimeoutMs: 600_000, outboxTimeoutMs: 10_000 });
const controller = spawn('python', ['-B', '-X', 'utf8', fileURLToPath(new URL('./controller.py', import.meta.url)), ...(demo ? [port === 3284 ? '--trial' : '--distribution'] : [])],
  { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });

// Only the private child may take the CC role. Responses stay tied to their
// original editor even if the browser reconnects before a request completes.
// Unlike the public relay, the private CC never sends SessionCreate: require
// its own capability-bearing FactoryGet before forwarding distribution writes.
const snapshots = new WeakMap<WebSocket, { reqId: string; verified: boolean }>();
type Control = (result:Record<string,unknown>)=>void;
const pending: (WebSocket|Control)[] = [];
let resetting = false;
const api = labApi(port,(request,done)=>{
  if (resetting || pending.length>=32 || !controller.stdin.writable || controller.stdin.writableNeedDrain) return false;
  resetting=request.action==='reset';
  pending.push(result=>{
    if (request.action==='reset') {
      resetting=false;
      if (result.ok===true) {
        // A fresh VM has a new graph. Never let an old editor write into it.
        for (const client of relay.clients) client.close(4001,'Lab reset: resync');
      }
    }
    if (result.update && session.editor?.readyState===WebSocket.OPEN)
      sendJson(session.editor,result.update);
    delete result.update;
    done(result);
  });
  controller.stdin.write('!'+JSON.stringify(request)+'\n');
  return true;
});
const computer = {
  readyState: WebSocket.OPEN,
  send(text: string) {
    pending.push(session.editor!);
    controller.stdin.write(text + '\n');
  },
} as WebSocket;
const session = manager.create(code, computer)!;
const output = createInterface({ input: controller.stdout });
let started = false;
let ticking = false;
output.on('line', line => {
  // Internal acknowledgements do not belong to the editor response FIFO.
  if (line === 'tock') { ticking=false; return; }
  if (!started && line === 'ready') {
    started = true;
    server.listen(port, host, () => console.log('[lab] ws://' + host + ':' + port + '  ' + code + '  (Ctrl+C to stop)'));
    return;
  }
  const editor = pending.shift();
  if (typeof editor==='function') {
    editor(JSON.parse(line));
    return;
  }
  if (editor?.readyState === WebSocket.OPEN) {
    try {
      const response = JSON.parse(line);
      if (response.type === 'ConfirmationResponse' && response.respondingTo === 'FactoryGet' && response.ok === true) {
        if (response.v !== 2 || !supportsLogistics(response)) return editor.close(4009, 'M8.3 controller required');
        const proof = snapshots.get(editor);
        if (proof && proof.reqId === response.reqId && response.factory && typeof response.factory === 'object' && !Array.isArray(response.factory))
          proof.verified = true;
      }
      for (const frame of frames(line)) editor.send(frame);
    }
    catch {editor.close(4008,'Oversize');}
  }
});

relay.on('connection', socket => {
  socket.on('error', error => console.error('[lab] editor:', error.message));
  const receiver=new Receiver(()=>socket.close(4008,'Frame timeout'));
  socket.on('close', () => {
    receiver.clear();
    if (session.editor === socket) delete session.editor;
  });
  socket.on('message', raw => {
    if (socket.readyState!==WebSocket.OPEN || resetting) return socket.close(4001,'Lab resetting');
    const text = raw.toString();
    if (text === 'ping') return socket.send('pong');
    let request: unknown;
    try {
      const full=receiver.read(text);
      if(full===undefined) return;
      request=JSON.parse(full);
    } catch { return socket.close(4008,'Invalid V2 stream'); }
    if (!hasRequestId(request) || !request.reqId) {
      return sendJson(socket, { type: 'ConfirmationResponse', respondingTo: 'Unknown', ok: false,
        error: 'UnknownError', message: 'Expected a request with type and reqId.' });
    }
    if (!('v' in request) || request.v !== 2) return socket.close(4009,'M8.3 V2 required');
    const reply = { v: 2, type: 'ConfirmationResponse', respondingTo: request.type, reqId: request.reqId };
    const fail = (error: string, message: string) => sendJson(socket, { ...reply, ok: false, error, message });
    if (request.type === 'SessionJoin') {
      if (!supportsLogistics(request)) return socket.close(4009,'M8.3 itemRules:1 itemDistribution:1 required');
      if (!('sessionId' in request) || request.sessionId !== code) return fail('SessionIdNotExist', 'Unknown lab session');
      if (!manager.join(code, socket)) return fail('SessionHasEditor', 'Someone is already editing the factory');
      return sendJson(socket, { ...reply, ...LOGISTICS_CAPABILITIES, ok: true });
    }
    if (session.editor !== socket) return fail('SessionIdNotExist', 'Join the lab session first');
    if (request.type === 'FactoryGet') snapshots.set(socket, {reqId: request.reqId, verified: false});
    if (request.type === 'FactoryGet' && !supportsLogistics(request)) return socket.close(4009,'M8.3 snapshot capabilities required');
    if (request.type !== 'MonitorGet' && request.type !== 'FactoryGet' && request.type !== 'BatchRequest'
        && !isFactoryUpdateRequestType(request.type) && !isSingleOnlyRequestType(request.type)) {
      return fail('UnknownError', 'Only editor operations are supported');
    }
    const batch = request.type === 'BatchRequest';
    const children = batch && 'requests' in request ? request.requests : batch ? undefined : [request];
    if (!Array.isArray(children) || !children.length) return fail('UnknownError', 'Invalid batch');
    for (const child of children) {
      if (!child || (batch && !isFactoryUpdateRequestType(child.type))) return fail('UnknownError', 'Invalid batch child');
      if (writesPolicy(child) && !snapshots.get(socket)?.verified)
        return fail('UnknownError', 'M8.3 controller snapshot required before policy edits');
      // Lupa maps [] and {} to the same table and drops JSON nulls. Reject
      // ambiguous shapes here before the private JSON-lines conversion.
      const fields = child.type==='PipeEdit' ? child.edits : child.type==='PipeAdd' ? child.pipe : undefined;
      if (fields && fields.itemRules !== undefined && !(child.type==='PipeEdit' && fields.itemRules===false)) {
        const rows: unknown = fields.itemRules;
        if (!Array.isArray(rows) || rows.length<1 || rows.length>16 || rows.some(row =>
          !row || !Array.isArray(row.conditions) || row.conditions.length>4 ||
          Object.values(row).includes(null) || row.conditions.some((c: unknown) =>
            !c || typeof c!=='object' || Array.isArray(c) || Object.values(c).includes(null))))
          return fail('UnknownError', 'Invalid itemRules or conditions array');
      }
      const problem = distributionRequestError(child, batch) ?? monitorSelectorError(child);
      if (problem) return fail('UnknownError', problem);
    }
    if (pending.length >= 32) return fail('UnknownError', 'Too many pending requests');
    if (request.type !== 'MonitorGet') manager.touch(session);
    // The private Python channel is JSON-lines, not a WebSocket.
    computer.send(JSON.stringify(request));
  });
});

// At most one in-flight tick. Slow cycles or laptop suspension must not
// queue hours of catch-up work in front of the next editor command.
const timer = setInterval(() => {
  if (!started || ticking || pending.length || !controller.stdin.writable || controller.stdin.writableNeedDrain) return;
  ticking = true;
  controller.stdin.write('\n');
}, 100);
let stopping = false;
function stop(error?: Error) {
  if (stopping) return;
  stopping = true;
  clearInterval(timer);
  if (error) {
    console.error('[lab]', error.message);
    process.exitCode = 1;
  }
  for (const queued of pending.splice(0)) if (typeof queued==='function') queued({ok:false});
  manager.remove(session);
  for (const client of relay.clients) client.terminate();
  relay.close();
  server.close();
  controller.stdin.end();
}
process.once('SIGINT', () => stop());
process.once('SIGTERM', () => stop());
server.on('error', stop);
relay.on('error', stop);
controller.on('error', stop);
controller.stdin.on('error', stop);
controller.on('exit', () => stop(new Error('Controller stopped; check Python and lupa.lua54.')));
