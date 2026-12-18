import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { basename } from 'node:path';

export const url = 'http://127.0.0.1:18280/';
let active;

// No direct invocation: only the runner can arm a case after both listeners start.
export async function openCase(moduleURL, viewport) {
  if (!active || basename(moduleURL) !== active.name + '.mjs') {
    throw new Error('Use node run-legacy.mjs ' + basename(moduleURL, '.mjs'));
  }
  const { row, browser, output } = active;
  const page = await browser.newPage({ viewport, serviceWorkers: 'block' });
  await page.context().route('**/*', route => {
    const request = route.request();
    if (request.url().startsWith(url) && request.method() === 'GET') return route.continue();
    if(['distribution','rules','item-groups','item-drag'].includes(row.name) && request.url()==='http://127.0.0.1:3382/lab' && ['GET','POST','OPTIONS'].includes(request.method()))return route.continue();
    row.blocked.push(request.url());
    return route.abort();
  });
  page.on('console', message => {
    if (/Content Security Policy/i.test(message.text())) row.blocked.push(message.text());
  });
  page.on('websocket', socket => row.sockets.push(socket.url()));
  // The static server independently enforces connect-src. Keep this override
  // across reloads. board wraps the native socket itself to transform snapshots;
  // the two synthetic fixtures install EventTarget instead, with networking off.
  if (row.ws && row.name !== 'board') {
    await page.addInitScript(endpoint => {
      window.WebSocket = class extends WebSocket { constructor() { super(endpoint); } };
    }, row.ws);
  }
  return { page, output, wsUrl: row.ws };
}

export async function runCase(row, output, signal) {
  const browser = await chromium.launch({channel: 'msedge', headless: true, args: ['--no-proxy-server']});
  const close = () => browser.close();
  active = { name: row.name, browser, row, output };
  signal.addEventListener('abort', close, {once: true});
  try {
    signal.throwIfAborted();
    await import('./' + row.name + '.mjs');
    assert.deepEqual(row.blocked, [], 'unexpected request or CSP violation');
    assert.deepEqual([...new Set(row.sockets)], row.ws ? [row.ws] : [], 'unexpected WebSocket endpoints');
  } finally {
    active = undefined;
    signal.removeEventListener('abort', close);
    await close();
  }
}
