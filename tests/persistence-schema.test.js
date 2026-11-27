import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PersistenceStore,
  SCHEMA_VERSION,
  STORAGE_KEY,
  createDefaultState,
  normalizeState,
  serializeState,
} from '../src/persistence.js';

class FakeStorage {
  constructor() { this.values = new Map(); }
  getItem(key) { return this.values.get(key) ?? null; }
  setItem(key, value) { this.values.set(key, String(value)); }
  removeItem(key) { this.values.delete(key); }
}

const now = '2026-11-26T12:00:00.000Z';

test('default schema is local, redacted-for-cloud, and has no cloud consent', () => {
  const state = createDefaultState({ now, samples: false });
  assert.equal(state.schemaVersion, SCHEMA_VERSION);
  assert.equal(state.settings.routeMode, 'local');
  assert.equal(state.settings.localEngine, 'auto');
  assert.equal(state.settings.redactCloud, true);
  assert.deepEqual(state.notes, []);
});

test('notes, settings, action completion, and activity survive a storage round-trip', () => {
  const storage = new FakeStorage();
  const store = new PersistenceStore({ storage, now: () => now });
  const state = createDefaultState({ now });
  state.activeNoteId = state.notes[0].id;
  state.notes[0].result = {
    schemaVersion: 1,
    summary: 'A local summary.',
    keyPoints: ['A point'],
    decisions: [],
    actions: [{ id: 'a1', task: 'Send quote', owner: 'Maya', due: 'Friday', dueDate: '2026-11-27', status: 'done', sourceQuote: 'Maya will send the quote.' }],
    engine: 'extractive',
    route: 'local',
    model: null,
    redaction: { count: 0, types: [] },
    routingReason: 'Local mode.',
    createdAt: now,
  };
  state.notes[0].activity = [{ id: 'e1', at: now, route: 'local', engine: 'extractive', message: 'Completed.' }];
  assert.equal(store.save(state).ok, true);
  assert.equal(storage.values.has(STORAGE_KEY), true);
  const loaded = store.load();
  assert.equal(loaded.status, 'loaded');
  assert.equal(loaded.state.activeNoteId, state.notes[0].id);
  assert.equal(loaded.state.notes[0].result.actions[0].status, 'done');
  assert.equal(loaded.state.notes[0].activity[0].engine, 'extractive');
});

test('malformed JSON is recovered without crashing', () => {
  const storage = new FakeStorage();
  storage.setItem(STORAGE_KEY, '{not-json');
  const result = new PersistenceStore({ storage, now: () => now }).load();
  assert.equal(result.status, 'recovered');
  assert.equal(result.state.settings.routeMode, 'local');
  assert.ok(result.state.notes.length > 0);
});

test('unsupported schema versions reset to safe defaults', () => {
  const storage = new FakeStorage();
  storage.setItem(STORAGE_KEY, JSON.stringify({ schemaVersion: 99, settings: { routeMode: 'cloud' } }));
  const result = new PersistenceStore({ storage, now: () => now }).load();
  assert.equal(result.status, 'reset');
  assert.equal(result.state.settings.routeMode, 'local');
});

test('normalization bounds note text and rejects malformed notes', () => {
  const state = createDefaultState({ now, samples: false });
  state.notes = [
    { id: '../bad', title: 'Bad', text: 'x', createdAt: now, updatedAt: now },
    { id: 'good', title: 'Good', text: 'x'.repeat(100_001), createdAt: now, updatedAt: now },
    null,
  ];
  const normalized = normalizeState(state, { now, samples: false });
  assert.equal(normalized.notes.length, 1);
  assert.equal(normalized.notes[0].id, 'good');
  assert.equal(normalized.notes[0].text.length, 100_000);
});

test('serialized state contains no functions or undefined values', () => {
  const serialized = serializeState(createDefaultState({ now }));
  assert.equal(serialized.includes('undefined'), false);
  assert.equal(JSON.parse(serialized).schemaVersion, SCHEMA_VERSION);
});

test('quota errors are returned rather than thrown', () => {
  const storage = {
    getItem: () => null,
    setItem: () => { throw new Error('QuotaExceededError'); },
    removeItem: () => {},
  };
  const result = new PersistenceStore({ storage }).save(createDefaultState({ now }));
  assert.equal(result.ok, false);
  assert.match(result.error, /QuotaExceededError/);
});
