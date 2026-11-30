import { analyzeLocally, formatResultText, parseGeneratedText } from './actions.js';
import { buildNotePrompt } from './prompts.js';

function hasValue(value) {
  return typeof value === 'string' && value.trim() && !/^(REPLACE_|YOUR_|<)/i.test(value.trim());
}

export function validateFirebaseConfig(config) {
  const required = ['apiKey', 'authDomain', 'projectId', 'appId', 'model'];
  const missing = required.filter((key) => !hasValue(config?.[key]));
  if (!hasValue(config?.appCheckSiteKey) && !hasValue(config?.appCheckDebugToken)) missing.push('appCheckSiteKey');
  return { valid: missing.length === 0, missing };
}

export function describeCloud({ mode = 'mock', config = null } = {}) {
  if (mode === 'mock' || !mode) {
    return {
      mode: 'mock',
      configured: true,
      network: false,
      label: 'Cloud demo',
      detail: 'Deterministic simulation on this device. No account, key, or request.',
    };
  }
  const validation = validateFirebaseConfig(config);
  return {
    mode: 'firebase',
    configured: validation.valid,
    network: validation.valid,
    label: validation.valid ? 'Firebase AI Logic' : 'Firebase not configured',
    detail: validation.valid
      ? 'Official Firebase adapter and App Check are enabled. Only consented, redacted notes may be sent.'
      : `Missing: ${validation.missing.join(', ')}. Cloud requests are blocked.`,
  };
}

async function* mockStream({ text, now = new Date(), signal, stepDelay = 30, onStage }) {
  const result = analyzeLocally(text, { now });
  const output = formatResultText(result);
  let partial = '';
  for (let index = 0; index < output.length; index += 36) {
    if (signal?.aborted) {
      const error = new Error('Analysis cancelled.');
      error.name = 'AbortError';
      throw error;
    }
    onStage?.('Simulating cloud response locally');
    partial += output.slice(index, index + 36);
    yield { type: 'chunk', text: partial };
    await new Promise((resolve) => setTimeout(resolve, stepDelay));
  }
  yield {
    type: 'complete',
    result: {
      ...result,
      engine: 'cloud-mock',
      route: 'cloud',
      model: 'Deterministic cloud adapter mock',
      analysis: { ...result.analysis, method: 'mock-extractive', onDevice: true },
    },
  };
}

async function defaultLoadModules() {
  const sdk = await import('../vendor/firebase-ai-logic.js');
  return { appSdk: sdk.appSdk, aiSdk: sdk.aiSdk, appCheckSdk: sdk.appCheckSdk };
}

const appCheckApps = new WeakSet();

export function createCloudAdapter({ mode = 'mock', config = null, loadModules = defaultLoadModules, signal, onStage } = {}) {
  if (mode === 'mock' || !mode) {
    return {
      info: describeCloud({ mode: 'mock' }),
      async *stream(request) {
        yield* mockStream({ ...request, signal, onStage });
      },
    };
  }
  if (mode !== 'firebase') throw new Error(`Unknown cloud adapter mode: ${mode}`);
  const validation = validateFirebaseConfig(config);
  if (!validation.valid) {
    throw new Error(`Firebase configuration is incomplete: ${validation.missing.join(', ')}`);
  }
  return {
    info: describeCloud({ mode: 'firebase', config }),
    async *stream({ text, title, now = new Date() }) {
      const { appSdk, aiSdk, appCheckSdk } = await loadModules();
      const requiredAi = ['getAI', 'getGenerativeModel', 'GoogleAIBackend'];
      for (const name of requiredAi) {
        if (typeof aiSdk?.[name] !== 'function') throw new Error(`Firebase AI Logic module is missing ${name}.`);
      }
      if (typeof appSdk?.initializeApp !== 'function' || typeof appSdk?.getApps !== 'function') {
        throw new Error('Firebase app module is missing initializeApp/getApps.');
      }
      if (typeof appCheckSdk?.initializeAppCheck !== 'function') {
        throw new Error('Firebase App Check module is missing initializeAppCheck.');
      }
      const firebaseConfig = {
        apiKey: config.apiKey,
        authDomain: config.authDomain,
        projectId: config.projectId,
        appId: config.appId,
      };
      const app = appSdk.getApps().length ? appSdk.getApp() : appSdk.initializeApp(firebaseConfig);
      let provider;
      if (hasValue(config.appCheckDebugToken)) {
        if (typeof appCheckSdk.CustomProvider !== 'function') throw new Error('Firebase App Check module is missing CustomProvider.');
        provider = new appCheckSdk.CustomProvider({
          getToken: async () => ({ token: config.appCheckDebugToken, expireTimeMillis: Date.now() + 60 * 60 * 1000 }),
        });
      } else {
        if (typeof appCheckSdk.ReCaptchaV3Provider !== 'function') throw new Error('Firebase App Check module is missing ReCaptchaV3Provider.');
        provider = new appCheckSdk.ReCaptchaV3Provider(config.appCheckSiteKey);
      }
      if (!appCheckApps.has(app)) {
        appCheckSdk.initializeAppCheck(app, { provider, isTokenAutoRefreshEnabled: true });
        appCheckApps.add(app);
      }
      const ai = aiSdk.getAI(app, { backend: new aiSdk.GoogleAIBackend() });
      const model = aiSdk.getGenerativeModel(ai, {
        model: config.model,
        systemInstruction: buildNotePrompt({ title, text, now }).system,
        generationConfig: { temperature: 0.1, maxOutputTokens: 1800 },
      });
      onStage?.('Streaming from Firebase AI Logic');
      const response = await model.generateContentStream(buildNotePrompt({ title, text, now }).user);
      if (!response?.stream || typeof response.stream[Symbol.asyncIterator] !== 'function') {
        throw new Error('Firebase AI Logic did not return the expected response.stream.');
      }
      let output = '';
      for await (const chunk of response.stream) {
        if (signal?.aborted) {
          const error = new Error('Analysis cancelled.');
          error.name = 'AbortError';
          throw error;
        }
        output += String(chunk?.text ?? '');
        yield { type: 'chunk', text: output };
      }
      const parsed = parseGeneratedText(output, { now });
      yield {
        type: 'complete',
        result: {
          ...parsed,
          engine: 'firebase-ai-logic',
          route: 'cloud',
          model: config.model,
          analysis: { ...parsed.analysis, onDevice: false },
        },
      };
    },
  };
}
