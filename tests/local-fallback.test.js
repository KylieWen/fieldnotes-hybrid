import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeLocally, formatResultText, parseGeneratedText } from '../src/actions.js';
import { detectNano } from '../src/capabilities.js';
import { streamExtractive, streamNano } from '../src/local-engine.js';

async function collect(stream) {
  const events = [];
  for await (const event of stream) events.push(event);
  return events;
}

const sample = 'The crew inspected the west gate. We agreed to repair it before Friday. Maya will send the quote by 2026-12-02. The budget is $4,800.';

test('unsupported Chrome AI deterministically falls back to extractive analysis', async () => {
  const capability = await detectNano({ languageModel: undefined, secureContext: true });
  assert.equal(capability.availability, 'unsupported');
  const events = await collect(streamExtractive({ text: sample, now: new Date('2026-11-26T00:00:00Z'), stepDelay: 0 }));
  const result = events.at(-1).result;
  assert.equal(result.engine, 'extractive');
  assert.equal(result.analysis.method, 'extractive');
  assert.equal(result.analysis.deterministic, true);
  assert.match(result.summary, /west gate/);
  assert.equal(result.actions.length, 1);
  assert.equal(result.actions[0].owner, 'Maya');
  assert.ok(events.filter((event) => event.type === 'chunk').length > 5);
});

test('extractive analysis is deterministic for identical input and reference date', () => {
  const options = { now: new Date('2026-11-26T00:00:00Z') };
  assert.deepEqual(analyzeLocally(sample, options), analyzeLocally(sample, options));
});

test('formatted local output round-trips through the generated-text parser', () => {
  const options = { now: new Date('2026-11-26T00:00:00Z') };
  const result = analyzeLocally(sample, options);
  const parsed = parseGeneratedText(formatResultText(result), options);
  assert.equal(parsed.summary, result.summary);
  assert.deepEqual(parsed.decisions, result.decisions);
  assert.deepEqual(parsed.actions.map(({ id, task, owner, dueDate }) => ({ id, task, owner, dueDate })), result.actions.map(({ id, task, owner, dueDate }) => ({ id, task, owner, dueDate })));
});

test('capability detection reports downloadable without creating or downloading a session', async () => {
  let createCalls = 0;
  const languageModel = {
    availability: async () => 'downloadable',
    create: async () => { createCalls += 1; },
  };
  const capability = await detectNano({ languageModel, secureContext: true });
  assert.equal(capability.availability, 'downloadable');
  assert.equal(capability.available, false);
  assert.equal(createCalls, 0);
  await assert.rejects(collect(streamNano({ text: sample, languageModel })), /will not download a model/);
  assert.equal(createCalls, 0);
});

test('available Nano uses official LanguageModel create and promptStreaming names', async () => {
  const calls = [];
  const session = {
    async *promptStreaming(prompt, options) {
      calls.push(['promptStreaming', prompt, options.signal instanceof AbortSignal]);
      yield 'SUMMARY\n';
      yield 'The west gate needs repair.\n\nACTIONS\n- [ ] Send quote | Owner: Maya | Due: Friday';
    },
    destroy: async () => calls.push(['destroy']),
  };
  const languageModel = {
    availability: async () => 'available',
    create: async (options) => {
      calls.push(['create', options.expectedInputs, options.expectedOutputs]);
      options.monitor({ addEventListener: () => {} });
      return session;
    },
  };
  const events = await collect(streamNano({ text: sample, title: 'Inspection', languageModel, now: new Date('2026-11-26T00:00:00Z') }));
  const result = events.at(-1).result;
  assert.equal(result.engine, 'chrome-nano');
  assert.equal(result.route, 'local');
  assert.equal(result.analysis.onDevice, true);
  assert.equal(result.actions[0].owner, 'Maya');
  assert.equal(calls[0][0], 'create');
  assert.equal(calls[0][1][0].type, 'text');
  assert.equal(calls[1][0], 'promptStreaming');
  assert.equal(calls.at(-1)[0], 'destroy');
});

test('a hung capability check times out so service worker registration can continue', async () => {
  const capability = await detectNano({
    languageModel: { availability: () => new Promise(() => {}) },
    secureContext: true,
    timeoutMs: 5,
  });
  assert.equal(capability.availability, 'error');
  assert.equal(capability.available, false);
});

test('a failed capability check stays honest and falls back', async () => {
  const capability = await detectNano({
    languageModel: { availability: async () => { throw new Error('blocked'); } },
    secureContext: true,
  });
  assert.equal(capability.availability, 'error');
  assert.equal(capability.available, false);
});
