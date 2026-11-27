import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function exists(relativePath) {
  try {
    return (await stat(path.resolve(root, relativePath))).isFile();
  } catch {
    return false;
  }
}

test('service-worker shell lists every local module and asset', async () => {
  const sw = await readFile(path.join(root, 'sw.js'), 'utf8');
  const match = sw.match(/const APP_SHELL = \[([\s\S]*?)\];/);
  assert.ok(match, 'APP_SHELL must be a static, inspectable list');
  const assets = [...match[1].matchAll(/'([^']+)'/g)].map((item) => item[1]);
  assert.ok(assets.length >= 14);
  for (const asset of assets) {
    assert.match(asset, /^\.\//, `${asset} must be relative for nested hosting`);
    assert.equal(await exists(asset === './' ? './index.html' : asset.slice(2)), true, `Missing shell asset: ${asset}`);
  }
  assert.ok(assets.includes('./src/app.js'));
  assert.ok(assets.includes('./src/cloud-adapter.js'));
  assert.ok(assets.includes('./vendor/firebase-ai-logic.js'));
});

test('HTML references only local scripts, styles, icons, and manifest assets', async () => {
  const html = await readFile(path.join(root, 'index.html'), 'utf8');
  const references = [...html.matchAll(/(?:src|href)="(\.\/[^"]+)"/g)].map((item) => item[1]);
  assert.ok(references.includes('./src/app.js'));
  for (const reference of references) assert.equal(await exists(reference.slice(2)), true, `Missing HTML asset: ${reference}`);
  assert.equal(/<(?:script|link)[^>]+(?:src|href)="https?:\/\//i.test(html), false);
});

test('manifest start URL and icons resolve locally', async () => {
  const manifest = JSON.parse(await readFile(path.join(root, 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.display, 'standalone');
  for (const icon of manifest.icons) {
    assert.match(icon.src, /^\.\//);
    assert.equal(await exists(icon.src.slice(2)), true);
  }
});

test('service worker ignores cross-origin traffic and has navigation fallback', async () => {
  const sw = await readFile(path.join(root, 'sw.js'), 'utf8');
  assert.match(sw, /url\.origin !== self\.location\.origin/);
  assert.match(sw, /request\.mode === 'navigate'/);
  assert.match(sw, /cache\.match\('\.\/index\.html'\)/);
  assert.match(sw, /cache\.match\('\.\/'\)/);
});

test('app module imports all exist and use relative paths', async () => {
  const app = await readFile(path.join(root, 'src/app.js'), 'utf8');
  const imports = [...app.matchAll(/from '(\.[^']+)'/g)].map((item) => item[1]);
  assert.ok(imports.length >= 7);
  for (const modulePath of imports) {
    assert.equal(await exists(path.posix.join('src', modulePath)), true, `Missing import: ${modulePath}`);
  }
});
