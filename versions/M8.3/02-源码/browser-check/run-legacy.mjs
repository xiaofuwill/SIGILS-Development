// Node 24, local Edge. No build, no trial server, no port reuse or PID lookup.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createServer as probe } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { format } from 'node:util';
import { runCase, url } from './isolated.mjs';

const web = fileURLToPath(new URL('../source/SIGILS-Web/', import.meta.url));
const dist = join(web,process.env.SIGILS_PATCH_TEST==='1'?'apps/web/dist-patch':'apps/web/dist');
const root = fileURLToPath(new URL('../../03-测试与验收/r3-browser/', import.meta.url));
const names = ['distribution','region-replay','workshops','clipboard','multi50','stock-policy','monitor','aggregate','board','fold-pulse','stable-layout','rules','item-groups','item-drag'];
const host = '127.0.0.1';
const ports = [3382,3383,18280];
const mime = {html:'text/html', js:'text/javascript', css:'text/css', svg:'image/svg+xml', png:'image/png', woff2:'font/woff2'};
const abort = new AbortController();

async function listen(server, port) {
  server.listen({host, port, exclusive:true});
  await once(server, 'listening');
}
async function checkPorts() {
  for (const port of ports) {
    const test = probe(socket => socket.destroy());
    await listen(test, port);
    await new Promise(resolve => test.close(resolve));
  }
}

// Freeze the actual input once, including its hashes, even if a subsequent
// integration build replaces dist during a batch. Serve no paths outside it.
async function snapshot() {
  const files = new Map();
  async function load(dir, prefix) {
    for (const entry of await readdir(dir,{withFileTypes:true})) {
      const path = join(dir,entry.name), key = prefix + entry.name;
      if (entry.isDirectory()) await load(path,key + '/');
      if (entry.isFile()) files.set(key, await readFile(path));
    }
  }
  await load(dist, '/');
  const index = files.get('/index.html');
  if (!index) throw new Error('Missing apps/web/dist/index.html; no build attempted');
  for (const [,src] of index.toString().matchAll(/(?:src|href)="(\/assets\/[^"?]+)"/g)) {
    if (!files.has(src)) throw new Error('Missing dist asset: ' + src);
  }
  return files;
}
function staticServer(files, ws, demo) {
  return createServer((req,res) => {
    const path = req.url === '/' ? '/index.html' : req.url.split('?')[0];
    const data = files.get(path);
    if (req.headers.host !== new URL(url).host || req.method !== 'GET' || !data) return res.writeHead(404).end();
    res.writeHead(200, {
      'Content-Type': mime[path.split('.').pop()] || 'application/octet-stream',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; worker-src 'none'; connect-src " + (ws || "'none'") + (demo ? ' http://127.0.0.1:3382' : ''),
    });
    // Keep the built trial bundle untouched. Map both socket and Lab HTTP origin inside this test response only.
    res.end(path.endsWith('.js') ? data.toString().replaceAll('ws://127.0.0.1:3284',demo ? 'ws://127.0.0.1:3382' : 'ws://127.0.0.1:3383') : data);
  });
}

async function run(row, files, output) {
  await checkPorts();
  abort.signal.throwIfAborted();
  const server = staticServer(files, row.ws, ['distribution','rules','item-groups','item-drag'].includes(row.name));
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^SIGILS_/i.test(k)));
  env.SIGILS_E2E='1';
  if(['distribution','rules','item-groups','item-drag'].includes(row.name))env.SIGILS_DISTRIBUTION_DEMO='1';
  if (row.port === 3383) env.SIGILS_LARGE_TEST='1';
  const caseAbort = new AbortController();
  const signal = AbortSignal.any([abort.signal,caseAbort.signal,AbortSignal.timeout(90000)]);
  const log = console.log;
  let child, exited, failure;
  try {
    await listen(server,18280);
    // Even the two mock cases get a fresh Lab; policy forbids their using it.
    child = spawn(process.execPath,['--import','tsx',fileURLToPath(import.meta.url),'--lab'], {
      cwd:web, env, windowsHide:true, stdio:['ignore','pipe','pipe','ipc'],
    });
    row.labPid = child.pid;
    // Windows IPC disconnect can lose the ChildProcess close event; exit plus exclusive rebind proves cleanup.
    exited = once(child,'exit');
    child.stderr.setEncoding('utf8').on('data', s => row.labLog += s);
    const ready = new Promise((resolve,reject) => {
      child.stdout.setEncoding('utf8').on('data', s => {
        row.labLog += s;
        if (row.labLog.includes('[lab] ws://' + host + ':' + row.port + '  LABX  ')) resolve();
      });
      exited.then(([code]) => caseAbort.abort(new Error('Lab exited: ' + code)),reject);
      signal.addEventListener('abort', () => reject(signal.reason), {once:true});
    });
    await ready;
    signal.throwIfAborted();
    console.log = (...args) => {row.log.push(format(...args)); log(...args)};
    try {
      await runCase(row,output,signal);
    } catch (error) {
      failure = error;
    }
    signal.throwIfAborted();
  } finally {
    console.log = log;
    if (child?.connected) child.disconnect(); // our own IPC child, not an arbitrary listener
    server.closeAllConnections();
    if (server.listening) await new Promise(resolve => server.close(resolve));
    if (exited) {
      const force = setTimeout(() => child.kill(),5000);
      try { row.labExit = await exited; } finally { clearTimeout(force); }
      if (row.labExit[0] !== 0) throw new Error('Lab shutdown failed: ' + row.labExit + ' ' + row.labLog);
    }
    await checkPorts();
    row.released = true;
  }
  if (failure) { row.error = failure.stack || String(failure); console.error(row.error); }
  row.pass = !failure;
}

async function main() {
  const args = process.argv.slice(2);
  const cases = args.length ? [...new Set(args)] : names;
  if (cases.some(name => !names.includes(name))) throw new Error('Expected case names: ' + names.join(' '));
  await checkPorts();
  const files = await snapshot();
  const started = new Date().toISOString();
  const dir = join(root, started.replaceAll(':','-'));
  await mkdir(dir,{recursive:true});
  console.log('Evidence:', dir);
  const report = {started, url, ports, cases, dist:Object.fromEntries([...files].map(([key,data]) => [key,createHash('sha256').update(data).digest('hex')])), results:[]};
  for (const name of cases) {
    const port = name === 'multi50' ? 3383 : 3382;
    const ws = ['fold-pulse','stable-layout'].includes(name) ? null : 'ws://' + host + ':' + port + '/';
    const row = {name, port, ws, sockets:[], blocked:[], labLog:'', log:[], pass:false};
    report.results.push(row);
    console.log('\n---', name, '---');
    const start = Date.now();
    try { await run(row,files,dir+'/'); }
    catch(error) { row.error = error.stack || String(error); throw error; }
    finally {
      row.ms = Date.now()-start;
      await writeFile(join(dir,'results.json'), JSON.stringify(report,null,2)+'\n');
      console.log(name, row.pass ? 'PASS' : 'FAIL', row.ms, 'ms',row.sockets);
    }
  }
  const passed = report.results.filter(row => row.pass).length;
  console.log(passed+'/'+cases.length, 'passed; all ports released');
  if (passed !== cases.length) process.exitCode = 1;
}

if (process.argv[2] === '--lab' && process.connected && process.env.SIGILS_E2E === '1') {
  // Give the Lab's stop handler a chance to close its own Python stdin on
  // Windows as well as Unix. Parent closure (including unexpected exit) stops us.
  process.on('disconnect', () => process.emit('SIGTERM'));
  await import('../source/SIGILS-Web/lab/server.ts');
} else {
  for (const event of ['SIGINT','SIGTERM']) process.once(event, () => abort.abort(new Error(event)));
  await main();
}
