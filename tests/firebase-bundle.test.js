import test from 'node:test';
import assert from 'node:assert/strict';

test('local Firebase bundle exposes the official modular app and AI APIs', async () => {
  const sdk = await import('../vendor/firebase-ai-logic.js');
  for (const name of ['initializeApp', 'getApps']) {
    assert.equal(typeof sdk.appSdk[name], 'function', `firebase/app must export ${name}`);
  }
  for (const name of ['getAI', 'getGenerativeModel', 'GoogleAIBackend']) {
    assert.equal(typeof sdk.aiSdk[name], 'function', `firebase/ai must export ${name}`);
  }
  for (const name of ['initializeAppCheck', 'ReCaptchaV3Provider', 'CustomProvider']) {
    assert.equal(typeof sdk.appCheckSdk[name], 'function', `firebase/app-check must export ${name}`);
  }
});
