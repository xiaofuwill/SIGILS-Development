import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { isSigilsSessionCode, sendJson, SessionManager } from '../apps/server/src/session-manager.ts';
import { hasRequestId, isFactoryUpdateRequestType, isSingleOnlyRequestType } from '../packages/protocol/src/index.ts';

const host = '127.0.0.1';
const port = process.env.SIGILS_E2E === '1' ? 3198 : 3197;
const code = 'LABX'; // Relay and browser both require four uppercase ASCII letters.
if (!isSigilsSessionCode(code)) throw new Error('Invalid lab session code');

const server = createServer((req, res) => {
  res.writeHead(req.url === '/healthz' || req.url === '/' ? 200 : 404,
    { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify({ ok: res.statusCode === 200, service: 'sigils-local-lab', sessionId: code }));
});
const relay = new WebSocketServer({
  server, path: '/', maxPayload: 1024 * 1024, perMessageDeflate: false,
  verifyClient: ({ origin }: { origin: string }) => !origin || /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin),
});
const manager = new SessionManager({ idleTimeoutMs: 600_000, outboxTimeoutMs: 10_000 });
const controller = spawn('python', ['-B', '-X', 'utf8', fileURLToPath(new URL('./controller.py', import.meta.url))],
  { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });

// Only the private child may take the CC role. Responses stay tied to their
// original editor even if the browser reconnects before a request completes.
const pending: WebSocket[] = [];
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
output.on('line', line => {
  if (!started && line === 'ready') {
    started = true;
    server.listen(port, host, () => console.log('[lab] ws://' + host + ':' + port + '  ' + code + '  (Ctrl+C to stop)'));
    return;
  }
  const editor = pending.shift();
  if (editor?.readyState === WebSocket.OPEN) editor.send(line);
});

relay.on('connection', socket => {
  socket.on('error', error => console.error('[lab] editor:', error.message));
  socket.on('close', () => {
    if (session.editor === socket) delete session.editor;
  });
  socket.on('message', raw => {
    const text = raw.toString();
    if (text === 'ping') return socket.send('pong');
    let request: unknown;
    try { request = JSON.parse(text); } catch { request = null; }
    if (!hasRequestId(request) || !request.reqId) {
      return sendJson(socket, { type: 'ConfirmationResponse', respondingTo: 'Unknown', ok: false,
        error: 'UnknownError', message: 'Expected a request with type and reqId.' });
    }
    const reply = { type: 'ConfirmationResponse', respondingTo: request.type, reqId: request.reqId };
    const fail = (error: string, message: string) => sendJson(socket, { ...reply, ok: false, error, message });
    if (request.type === 'SessionJoin') {
      if (!('sessionId' in request) || request.sessionId !== code) return fail('SessionIdNotExist', 'Unknown lab session');
      if (!manager.join(code, socket)) return fail('SessionHasEditor', 'Someone is already editing the factory');
      return sendJson(socket, { ...reply, ok: true });
    }
    if (session.editor !== socket) return fail('SessionIdNotExist', 'Join the lab session first');
    if (request.type !== 'FactoryGet' && request.type !== 'BatchRequest'
        && !isFactoryUpdateRequestType(request.type) && !isSingleOnlyRequestType(request.type)) {
      return fail('UnknownError', 'Only editor operations are supported');
    }
    if (pending.length >= 32) return fail('UnknownError', 'Too many pending requests');
    manager.touch(session);
    sendJson(session.computerCraft, request);
  });
});

let stopping = false;
function stop(error?: Error) {
  if (stopping) return;
  stopping = true;
  if (error) {
    console.error('[lab]', error.message);
    process.exitCode = 1;
  }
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
