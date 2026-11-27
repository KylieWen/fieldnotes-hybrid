import test from 'node:test';
import assert from 'node:assert/strict';
import { decideRoute, ROUTE_POLICY_VERSION } from '../src/routing.js';

const cloudState = { configured: true, adapter: 'mock', network: false };

test('routing defaults to local even when cloud consent is supplied', () => {
  const result = decideRoute({ consent: true, cloudState });
  assert.equal(result.route, 'local');
  assert.equal(result.adapter, null);
  assert.equal(result.network, false);
  assert.equal(ROUTE_POLICY_VERSION, 1);
});

test('explicit local mode never invokes a cloud adapter', () => {
  const result = decideRoute({ requestedMode: 'local', consent: true, redactCloud: true, cloudState });
  assert.equal(result.route, 'local');
  assert.match(result.reason, /No network adapter/);
});

test('cloud mode fails closed without per-note consent', () => {
  const result = decideRoute({ requestedMode: 'cloud', consent: false, redactCloud: true, cloudState });
  assert.equal(result.route, 'local');
  assert.match(result.reason, /consent is missing/);
});

test('cloud mode fails closed when redaction is disabled', () => {
  const result = decideRoute({ requestedMode: 'cloud', consent: true, redactCloud: false, cloudState });
  assert.equal(result.route, 'local');
  assert.match(result.reason, /requires redaction/);
});

test('cloud mode fails closed when configuration is missing', () => {
  const result = decideRoute({
    requestedMode: 'cloud',
    consent: true,
    redactCloud: true,
    cloudState: { configured: false, adapter: 'firebase', network: false },
  });
  assert.equal(result.route, 'local');
  assert.match(result.reason, /No cloud adapter/);
});

test('consented redacted mock route is explicitly marked as no-network', () => {
  const result = decideRoute({ requestedMode: 'cloud', consent: true, redactCloud: true, cloudState });
  assert.equal(result.route, 'cloud');
  assert.equal(result.adapter, 'mock');
  assert.equal(result.network, false);
  assert.match(result.reason, /no request is sent/);
});

test('consented redacted Firebase route is the only network-capable route', () => {
  const result = decideRoute({
    requestedMode: 'cloud',
    consent: true,
    redactCloud: true,
    cloudState: { configured: true, adapter: 'firebase', network: true },
  });
  assert.equal(result.route, 'cloud');
  assert.equal(result.network, true);
});

test('an aborted run cannot be routed to cloud', () => {
  const controller = new AbortController();
  controller.abort();
  const result = decideRoute({ requestedMode: 'cloud', consent: true, redactCloud: true, cloudState, signal: controller.signal });
  assert.equal(result.route, 'local');
  assert.equal(result.adapter, 'cancelled');
});
