import { spawn } from 'node:child_process';
import { access, mkdtemp, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const candidates = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);
let chrome;
for (const candidate of candidates) {
  try {
    await access(candidate);
    chrome = candidate;
    break;
  } catch {
    // Try the next standard browser location.
  }
}
if (!chrome) throw new Error('Chrome or Edge was not found. Set CHROME_PATH to a local browser executable.');

const profile = await mkdtemp(path.join(os.tmpdir(), 'fieldnotes-chrome-'));
const port = Number(process.env.CHROME_DEBUG_PORT || 9337);
const baseUrl = process.env.FIELDNOTES_URL || 'http://127.0.0.1:4173/';
const child = spawn(chrome, [
  '--headless=new',
  `--remote-debugging-port=${port}`,
  '--remote-allow-origins=*',
  `--user-data-dir=${profile}`,
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-gpu',
  '--disable-dev-shm-usage',
  'about:blank',
], { stdio: 'ignore' });

async function waitForJson(url, timeout = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try {
      const response = await fetch(url);
      if (response.ok) return await response.json();
    } catch {
      // Chrome is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

let ws;
try {
  const version = await waitForJson(`http://127.0.0.1:${port}/json/version`);
  const targets = await waitForJson(`http://127.0.0.1:${port}/json/list`);
  const page = targets.find((target) => target.type === 'page');
  if (!page) throw new Error('No browser page target found.');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });

  let sequence = 0;
  const pending = new Map();
  const exceptions = [];
  const requests = [];
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
    } else if (message.method === 'Runtime.exceptionThrown') {
      exceptions.push(message.params.exceptionDetails.text || message.params.exceptionDetails.exception?.description || 'Runtime exception');
    } else if (message.method === 'Network.requestWillBeSent') {
      requests.push(message.params.request.url);
    }
  });

  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  };
  const waitFor = async (expression, label, timeout = 15000) => {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      if (await evaluate(`Boolean(${expression})`)) return;
      await new Promise((resolve) => setTimeout(resolve, 80));
    }
    throw new Error(`Timed out waiting for ${label}`);
  };
  const screenshot = async (name) => {
    const result = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    const file = path.join(os.tmpdir(), name);
    await writeFile(file, Buffer.from(result.data, 'base64'));
    return file;
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: baseUrl });
  await waitFor(`document.readyState === 'complete' && document.querySelectorAll('.note-card').length === 3`, 'initial app');
  try {
    await waitFor(`navigator.serviceWorker?.controller`, 'service worker control');
  } catch (error) {
    const diagnostics = await evaluate(`(async () => ({
      controller: Boolean(navigator.serviceWorker?.controller),
      registrations: await navigator.serviceWorker?.getRegistrations().then(items => items.map(item => ({scope: item.scope, active: item.active?.state, installing: item.installing?.state, waiting: item.waiting?.state}))) ?? [],
      caches: await caches.keys(),
      connection: document.querySelector('#connection-label')?.textContent,
      capabilities: document.querySelector('#capability-list')?.textContent
    }))()`);
    throw new Error(`${error.message}: ${JSON.stringify(diagnostics)}`);
  }
  const initial = await evaluate(`({ title: document.title, notes: document.querySelectorAll('.note-card').length, nano: document.querySelector('#nano-chip-label').textContent, connection: document.querySelector('#connection-label').textContent, overflow: document.documentElement.scrollWidth > innerWidth })`);
  const desktopShot = await screenshot('fieldnotes-desktop.png');

  await evaluate(`document.querySelector('#generate-button').click()`);
  await waitFor(`!document.querySelector('#result-content').hidden`, 'local briefing');
  const local = await evaluate(`({ summary: document.querySelector('#result-summary').textContent, actions: document.querySelectorAll('.action-item').length, engine: document.querySelector('#result-engine').textContent, route: document.querySelector('#result-route').textContent, saved: JSON.parse(localStorage.getItem('fieldnotes.hybrid.v1')).notes[0].result.engine })`);
  if (!local.summary || local.actions < 3 || local.engine !== 'Deterministic local' || local.route !== 'On-device') {
    throw new Error(`Local briefing assertion failed: ${JSON.stringify(local)}`);
  }

  await send('Page.reload', { ignoreCache: true });
  await waitFor(`document.readyState === 'complete' && !document.querySelector('#result-content').hidden`, 'persisted briefing');
  const persisted = await evaluate(`JSON.parse(localStorage.getItem('fieldnotes.hybrid.v1')).notes[0].result.summary`);
  if (persisted !== local.summary) throw new Error('Briefing did not persist across reload.');

  await evaluate(`document.querySelector('[data-route="cloud"]').click()`);
  await waitFor(`document.querySelector('#consent-dialog').open`, 'consent dialog');
  const consentGated = await evaluate(`({ open: document.querySelector('#consent-dialog').open, allowDisabled: document.querySelector('#allow-cloud-button').disabled, network: document.querySelector('#consent-network').textContent })`);
  if (!consentGated.open || !consentGated.allowDisabled || consentGated.network !== 'No request is sent') throw new Error('Consent gating failed.');
  await evaluate(`document.querySelector('#consent-dialog [data-close-dialog]').click()`);

  await evaluate(`document.querySelector('#redact-toggle').click()`);
  await evaluate(`document.querySelector('[data-route="cloud"]').click()`);
  await evaluate(`document.querySelector('#consent-checkbox').click()`);
  const redactionGate = await evaluate(`({ warning: !document.querySelector('#consent-warning').hidden, allowDisabled: document.querySelector('#allow-cloud-button').disabled })`);
  if (!redactionGate.warning || !redactionGate.allowDisabled) throw new Error('Redaction gate failed.');
  await evaluate(`document.querySelector('#consent-dialog [data-close-dialog]').click()`);
  await evaluate(`document.querySelector('#redact-toggle').click()`);
  await evaluate(`document.querySelector('[data-route="cloud"]').click()`);
  await evaluate(`document.querySelector('#consent-checkbox').click()`);
  await evaluate(`document.querySelector('#allow-cloud-button').click()`);
  await waitFor(`document.querySelector('.route-option[data-route="cloud"]').classList.contains('is-active')`, 'cloud demo selection');
  await evaluate(`document.querySelector('#generate-button').click()`);
  await waitFor(`!document.querySelector('#result-content').hidden && document.querySelector('#result-engine').textContent === 'Cloud adapter mock'`, 'mock cloud briefing');
  const cloud = await evaluate(`({ engine: document.querySelector('#result-engine').textContent, route: document.querySelector('#result-route').textContent, audit: document.querySelector('#audit-line').textContent })`);
  if (!cloud.route.includes('simulated locally')) throw new Error('Cloud mock was not labeled honestly.');
  await evaluate(`document.querySelector('#revoke-button').click()`);
  await waitFor(`document.querySelector('.route-option[data-route="local"]').classList.contains('is-active')`, 'cloud revocation');

  await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  await send('Page.reload', { ignoreCache: true });
  await waitFor(`document.readyState === 'complete' && document.querySelectorAll('.note-card').length === 3`, 'offline reload');
  const offlineReload = await evaluate(`({ title: document.title, controlled: Boolean(navigator.serviceWorker.controller), connection: document.querySelector('#connection-label').textContent, summaryPresent: Boolean(JSON.parse(localStorage.getItem('fieldnotes.hybrid.v1')).notes[0].result) })`);
  if (!offlineReload.controlled || !offlineReload.summaryPresent) throw new Error('Offline shell or persistence failed.');
  await evaluate(`document.querySelector('#generate-button').click()`);
  await waitFor(`!document.querySelector('#result-content').hidden && document.querySelector('#result-engine').textContent === 'Deterministic local'`, 'offline local analysis');

  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await evaluate(`document.querySelector('#menu-toggle').click()`);
  await waitFor(`document.querySelector('#note-sidebar').classList.contains('is-open')`, 'mobile notes drawer');
  const mobile = await evaluate(`({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth, menuVisible: getComputedStyle(document.querySelector('#menu-toggle')).display !== 'none', drawerOpen: document.querySelector('#note-sidebar').classList.contains('is-open') })`);
  if (mobile.scrollWidth > mobile.width + 1 || !mobile.menuVisible || !mobile.drawerOpen) throw new Error(`Mobile layout assertion failed: ${JSON.stringify(mobile)}`);
  const mobileShot = await screenshot('fieldnotes-mobile.png');

  const origin = new URL(baseUrl).origin;
  const externalRequests = requests.filter((url) => !url.startsWith(origin) && !url.startsWith('data:') && !url.startsWith('blob:'));
  if (externalRequests.length) throw new Error(`Unexpected external requests: ${externalRequests.join(', ')}`);
  if (exceptions.length) throw new Error(`Browser runtime exceptions: ${exceptions.join(' | ')}`);
  console.log(JSON.stringify({
    browser: version.Browser,
    initial,
    local: { actions: local.actions, engine: local.engine, route: local.route },
    persisted: true,
    consentGated,
    redactionGate,
    cloud: { engine: cloud.engine, route: cloud.route },
    offlineReload,
    offlineLocalAnalysis: true,
    mobile,
    externalRequests: externalRequests.length,
    runtimeExceptions: exceptions.length,
    screenshots: [desktopShot, mobileShot],
  }, null, 2));
} finally {
  if (ws) ws.close();
  child.kill();
  await new Promise((resolve) => {
    if (child.exitCode !== null) return resolve();
    const timer = setTimeout(resolve, 2000);
    child.once('exit', () => { clearTimeout(timer); resolve(); });
  });
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
