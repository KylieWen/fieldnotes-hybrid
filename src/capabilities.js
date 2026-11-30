const KNOWN_STATES = new Set(['unavailable', 'downloadable', 'downloading', 'available']);

const NANO_COPY = {
  unsupported: 'Chrome does not expose the Prompt API here. The extractive local engine is ready.',
  'not-secure': 'The Prompt API requires a secure context. Open the app on localhost or HTTPS.',
  unavailable: 'Chrome reports Gemini Nano unavailable on this device or profile. Extractive mode still works.',
  downloadable: 'The API is present, but the model is not installed. This app does not download it; extractive mode is used.',
  downloading: 'Chrome is downloading the model outside this app. Extractive mode is used until it is available.',
  available: 'Chrome reports Gemini Nano available. Auto mode can use it on-device without cloud routing.',
  unknown: 'Chrome returned an unrecognized availability state. Extractive mode is used.',
  error: 'The capability check failed. Extractive mode is used.',
};

export async function detectNano({
  languageModel = globalThis.LanguageModel,
  secureContext = globalThis.isSecureContext === true,
  checkAvailability = async () => languageModel.availability(),
  timeoutMs = 1500,
} = {}) {
  if (!languageModel || typeof languageModel.availability !== 'function') {
    return { apiPresent: false, available: false, availability: 'unsupported', label: NANO_COPY.unsupported };
  }
  if (!secureContext) {
    return { apiPresent: true, available: false, availability: 'not-secure', label: NANO_COPY['not-secure'] };
  }
  let timer;
  try {
    const availability = await Promise.race([
      checkAvailability(),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Capability check timed out.')), timeoutMs); }),
    ]);
    const state = KNOWN_STATES.has(availability) ? availability : 'unknown';
    return {
      apiPresent: true,
      available: state === 'available',
      availability: state,
      label: NANO_COPY[state],
    };
  } catch {
    return { apiPresent: true, available: false, availability: 'error', label: NANO_COPY.error };
  } finally {
    clearTimeout(timer);
  }
}

export function storageCapability(storage = globalThis.localStorage) {
  if (!storage) return { ok: false, label: 'Browser storage is unavailable. Changes will last only for this tab.' };
  try {
    const key = '__fieldnotes_probe__';
    storage.setItem(key, '1');
    storage.removeItem(key);
    return { ok: true, label: 'localStorage is available. Notes stay in this browser profile.' };
  } catch {
    return { ok: false, label: 'Browser storage is blocked or full. Export notes to avoid losing changes.' };
  }
}

export function serviceWorkerCapability() {
  const browserNavigator = globalThis.navigator;
  if (!browserNavigator || !('serviceWorker' in browserNavigator)) {
    return { supported: false, label: 'Service workers are unsupported here. Keep this tab open while offline.' };
  }
  return { supported: true, label: 'Service worker support detected. The shell is registered after the first load.' };
}
