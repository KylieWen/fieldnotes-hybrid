import { analyzeLocally, formatResultText, parseGeneratedText } from './actions.js';
import { buildNotePrompt } from './prompts.js';

function abortError() {
  const error = new Error('Analysis cancelled.');
  error.name = 'AbortError';
  return error;
}

function wait(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(abortError());
    }, { once: true });
  });
}

export async function* streamExtractive({ text, title, now = new Date(), signal, stepDelay = 45, onStage }) {
  onStage?.('Reading sentences locally');
  const result = analyzeLocally(text, { now });
  const formatted = formatResultText(result);
  const lines = formatted.split('\n');
  let output = '';
  for (let index = 0; index < lines.length; index += 1) {
    if (signal?.aborted) throw abortError();
    onStage?.(index < 3 ? 'Drafting summary on this device' : 'Extracting decisions and action items');
    output += `${index ? '\n' : ''}${lines[index]}`;
    yield { type: 'chunk', text: output };
    await wait(stepDelay, signal);
  }
  yield {
    type: 'complete',
    result: {
      ...result,
      engine: 'extractive',
      route: 'local',
      model: 'Deterministic extractive fallback',
    },
  };
}

export async function* streamNano({ text, title, now = new Date(), signal, languageModel = globalThis.LanguageModel, onStage, onModelProgress }) {
  if (!languageModel || typeof languageModel.create !== 'function') {
    throw new Error('Chrome Nano is not available. Use the extractive local engine.');
  }
  const availability = await languageModel.availability();
  if (availability !== 'available') {
    throw new Error(`Chrome Nano is ${availability}. This prototype will not download a model.`);
  }
  const prompt = buildNotePrompt({ title, text, now });
  onStage?.('Preparing an on-device Nano session');
  const session = await languageModel.create({
    expectedInputs: [{ type: 'text', languages: ['en'] }],
    expectedOutputs: [{ type: 'text', languages: ['en'] }],
    monitor(monitor) {
      monitor?.addEventListener?.('downloadprogress', (event) => {
        onModelProgress?.(event.loaded ?? 0);
      });
    },
  });
  try {
    onStage?.('Gemini Nano is writing on this device');
    const stream = await session.promptStreaming(prompt.user, { signal });
    let output = '';
    for await (const chunk of stream) {
      if (signal?.aborted) throw abortError();
      const delta = typeof chunk === 'string' ? chunk : String(chunk ?? '');
      output += delta;
      yield { type: 'chunk', text: output };
    }
    const parsed = parseGeneratedText(output, { now });
    yield {
      type: 'complete',
      result: {
        ...parsed,
        engine: 'chrome-nano',
        route: 'local',
        model: 'Gemini Nano (Chrome Prompt API)',
        analysis: { ...parsed.analysis, deterministic: false, onDevice: true },
      },
    };
  } finally {
    try {
      await session.destroy?.();
    } catch {
      // Session cleanup must not hide a completed local result.
    }
  }
}
