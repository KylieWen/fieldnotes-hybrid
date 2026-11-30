import test from 'node:test';
import assert from 'node:assert/strict';
import { createCloudAdapter, describeCloud, validateFirebaseConfig } from '../src/cloud-adapter.js';
import { redactText } from '../src/redaction.js';

async function collect(stream) {
  const events = [];
  for await (const event of stream) events.push(event);
  return events;
}

const firebaseConfig = {
  apiKey: 'test-web-key',
  authDomain: 'test-project.firebaseapp.com',
  projectId: 'test-project',
  appId: '1:123:web:abc',
  model: 'test-supported-model',
  appCheckSiteKey: 'test-site-key',
};

test('default mock adapter is deterministic and never loads Firebase modules', async () => {
  let loaderCalls = 0;
  const adapter = createCloudAdapter({ mode: 'mock', loadModules: async () => { loaderCalls += 1; } });
  const request = { text: 'Maya will send the quote by Friday.', title: 'Test', now: new Date('2026-11-26T00:00:00Z'), stepDelay: 0 };
  const first = await collect(adapter.stream(request));
  const second = await collect(adapter.stream(request));
  assert.equal(loaderCalls, 0);
  assert.equal(adapter.info.network, false);
  assert.deepEqual(first, second);
  assert.equal(first.at(-1).result.engine, 'cloud-mock');
  assert.equal(first.at(-1).result.route, 'cloud');
});

test('placeholder Firebase configuration is reported as incomplete', () => {
  const result = validateFirebaseConfig({
    apiKey: 'REPLACE_WITH_FIREBASE_WEB_API_KEY',
    authDomain: '',
    projectId: 'REPLACE_WITH_PROJECT_ID',
    appId: 'REPLACE_WITH_FIREBASE_WEB_APP_ID',
    model: 'REPLACE_WITH_SUPPORTED_MODEL',
  });
  assert.equal(result.valid, false);
  assert.deepEqual(result.missing, ['apiKey', 'authDomain', 'projectId', 'appId', 'model', 'appCheckSiteKey']);
  assert.equal(describeCloud({ mode: 'firebase', config: {} }).configured, false);
});

test('incomplete real adapter fails before loading modules', () => {
  let loaderCalls = 0;
  assert.throws(() => createCloudAdapter({
    mode: 'firebase',
    config: {},
    loadModules: async () => { loaderCalls += 1; },
  }), /configuration is incomplete/);
  assert.equal(loaderCalls, 0);
});

test('real adapter uses official modular Firebase APIs and streams response.stream', async () => {
  const calls = [];
  const app = { name: 'fieldnotes-test' };
  const appSdk = {
    getApps: () => { calls.push(['getApps']); return []; },
    initializeApp: (config) => { calls.push(['initializeApp', config]); return app; },
  };
  class ReCaptchaV3Provider {
    constructor(siteKey) { calls.push(['ReCaptchaV3Provider', siteKey]); }
  }
  const appCheckSdk = {
    ReCaptchaV3Provider,
    CustomProvider: class {},
    initializeAppCheck: (firebaseApp, options) => { calls.push(['initializeAppCheck', firebaseApp, options.provider instanceof ReCaptchaV3Provider, options.isTokenAutoRefreshEnabled]); },
  };
  class GoogleAIBackend {
    constructor() { calls.push(['GoogleAIBackend']); }
  }
  const aiSdk = {
    GoogleAIBackend,
    getAI: (firebaseApp, options) => { calls.push(['getAI', firebaseApp, options.backend instanceof GoogleAIBackend]); return { ai: true }; },
    getGenerativeModel: (ai, params) => {
      calls.push(['getGenerativeModel', ai, params]);
      return {
        generateContentStream: async (prompt) => {
          calls.push(['generateContentStream', prompt]);
          return {
            stream: (async function* () {
              yield { text: 'SUMMARY\n' };
              yield { text: 'Maya will send the redacted quote.\n\nACTIONS\n- [ ] Send quote | Owner: Maya | Due: Friday' };
            })(),
          };
        },
      };
    },
  };
  const adapter = createCloudAdapter({
    mode: 'firebase',
    config: firebaseConfig,
    loadModules: async () => { calls.push(['loadModules']); return { appSdk, aiSdk, appCheckSdk }; },
  });
  const redacted = redactText('Email maya@example.com. Maya will send the quote by Friday.');
  const events = await collect(adapter.stream({ text: redacted.text, title: 'Private note', now: new Date('2026-11-26T00:00:00Z') }));
  const result = events.at(-1).result;
  assert.equal(result.engine, 'firebase-ai-logic');
  assert.equal(result.route, 'cloud');
  assert.equal(result.model, firebaseConfig.model);
  assert.equal(result.actions[0].owner, 'Maya');
  assert.deepEqual(calls.map((call) => call[0]), ['loadModules', 'getApps', 'initializeApp', 'ReCaptchaV3Provider', 'initializeAppCheck', 'GoogleAIBackend', 'getAI', 'getGenerativeModel', 'generateContentStream']);
  const sentPrompt = calls.at(-1)[1];
  assert.equal(sentPrompt.includes('maya@example.com'), false);
  assert.match(sentPrompt, /\[EMAIL\]/);
  assert.match(calls.find((call) => call[0] === 'getGenerativeModel')[2].systemInstruction, /untrusted source data/);
});

test('App Check is initialized once per Firebase app across multiple streams', async () => {
  let initCalls = 0;
  const app = { name: 'fieldnotes-test' };
  const adapter = createCloudAdapter({
    mode: 'firebase',
    config: firebaseConfig,
    loadModules: async () => ({
      appSdk: { getApps: () => [app], getApp: () => app, initializeApp: () => app },
      appCheckSdk: { ReCaptchaV3Provider: class {}, initializeAppCheck: () => { initCalls += 1; } },
      aiSdk: {
        GoogleAIBackend: class {},
        getAI: () => ({}),
        getGenerativeModel: () => ({ generateContentStream: async () => ({ stream: (async function* () { yield { text: 'SUMMARY\nTest\n\nACTIONS\n- [ ] Review | Owner: Maya | Due: Friday' }; })() }) }),
      },
    }),
  });
  await collect(adapter.stream({ text: 'First note.', title: 'Test' }));
  await collect(adapter.stream({ text: 'Second note.', title: 'Test' }));
  assert.equal(initCalls, 1);
});

test('real adapter initializes App Check with a local debug token provider', async () => {
  const calls = [];
  class CustomProvider {
    constructor(options) { calls.push(['CustomProvider', options]); }
  }
  const adapter = createCloudAdapter({
    mode: 'firebase',
    config: { ...firebaseConfig, appCheckSiteKey: '', appCheckDebugToken: 'local-debug-token' },
    loadModules: async () => ({
      appSdk: { getApps: () => [{}], getApp: () => ({}), initializeApp: () => ({}) },
      appCheckSdk: { CustomProvider, initializeAppCheck: (app, options) => calls.push(['initializeAppCheck', options.provider instanceof CustomProvider]) },
      aiSdk: {
        GoogleAIBackend: class {},
        getAI: () => ({}),
        getGenerativeModel: () => ({ generateContentStream: async () => ({ stream: (async function* () { yield { text: 'SUMMARY\nTest\n\nACTIONS\n- [ ] Review | Owner: Maya | Due: Friday' }; })() }) }),
      },
    }),
  });
  await collect(adapter.stream({ text: 'A note.', title: 'Test' }));
  assert.equal(calls[0][0], 'CustomProvider');
  const token = await calls[0][1].getToken();
  assert.equal(token.token, 'local-debug-token');
  assert.deepEqual(calls[1], ['initializeAppCheck', true]);
});

test('real adapter rejects an invalid Firebase streaming response contract', async () => {
  const adapter = createCloudAdapter({
    mode: 'firebase',
    config: firebaseConfig,
    loadModules: async () => ({
      appSdk: { getApps: () => [{}], getApp: () => ({}), initializeApp: () => ({}) },
      appCheckSdk: { ReCaptchaV3Provider: class {}, initializeAppCheck: () => ({}) },
      aiSdk: {
        GoogleAIBackend: class {},
        getAI: () => ({}),
        getGenerativeModel: () => ({ generateContentStream: async () => ({}) }),
      },
    }),
  });
  await assert.rejects(collect(adapter.stream({ text: 'A note.', title: 'Test' })), /response\.stream/);
});
