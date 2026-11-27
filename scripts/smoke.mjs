import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createServer, ROOT } from './serve.mjs';

const server = createServer();
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const address = server.address();
const base = `http://127.0.0.1:${address.port}`;
const sw = await readFile(path.join(ROOT, 'sw.js'), 'utf8');
const shellMatch = sw.match(/const APP_SHELL = \[([\s\S]*?)\];/);
assert.ok(shellMatch);
const assets = [...shellMatch[1].matchAll(/'([^']+)'/g)].map((item) => item[1]);

try {
  for (const asset of assets) {
    const response = await fetch(`${base}/${asset.replace(/^\.\//, '')}`);
    assert.equal(response.status, 200, `${asset} should return 200`);
    assert.match(response.headers.get('content-type') ?? '', /text\/html|text\/css|text\/javascript|image\/svg\+xml|manifest\+json/);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('content-security-policy') !== null, true);
  }
  const head = await fetch(`${base}/`, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  const traversal = await fetch(`${base}/%2e%2e%2fpackage.json`);
  assert.equal(traversal.status, 403);
  const missing = await fetch(`${base}/missing-file.js`);
  assert.equal(missing.status, 404);
  console.log(`HTTP smoke passed: ${assets.length} shell assets, HEAD, path traversal protection, 404 handling, and security headers.`);
} finally {
  await new Promise((resolve) => server.close(resolve));
}
