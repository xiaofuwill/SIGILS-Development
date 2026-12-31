import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assets, convert } from '../web-delta.mjs';
import server from '../Web/SIGILS-Local-Server.cjs';

test('The ten embedded assets match Local R1 and the non-preview M8.6 build', () => {
  assert.equal(Object.keys(assets).length, 10);
  let changed = 0;
  for (const path of Object.keys(assets)) {
    let body;
    server.webPage({method: 'GET', url: path, headers: {host: new URL(server.WEB).host}}, {
      writeHead(status) { assert.equal(status, 200); },
      end(data) { body = data; },
    });
    const original = convert(path, body, true);
    if (!original.equals(body)) ++changed;
    assert.deepEqual(convert(path, original), body);
    assert.throws(() => convert(path, original.subarray(1)), /Unexpected input/);
  }
  assert.equal(changed, 3);
});
