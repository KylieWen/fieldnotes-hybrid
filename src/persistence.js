export const STORAGE_KEY = 'fieldnotes.hybrid.v1';
export const SCHEMA_VERSION = 1;
const MAX_NOTES = 60;
const MAX_TEXT_LENGTH = 100_000;

function uid(prefix = 'note') {
  if (globalThis.crypto?.randomUUID) return `${prefix}-${globalThis.crypto.randomUUID()}`;
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createSampleNotes(now = new Date().toISOString()) {
  return [
    {
      id: 'sample-field-inspection',
      title: 'North field inspection',
      text: 'Site visit started at 08:30. Maya inspected the drainage channel and found minor erosion near the west gate.\n\nWe agreed to prioritize the west gate repair before the next heavy rain.\n\n- [ ] Maya will send the repair quote by Friday.\n- [ ] Confirm the contractor start date with @Luis by 2026-12-02.\n- Prepare a revised site map for the Friday review.\n\nThe access road is clear. Budget estimate is $4,800.',
      createdAt: now,
      updatedAt: now,
      cloudConsent: false,
      result: null,
      activity: [],
    },
    {
      id: 'sample-design-review',
      title: 'Community design review',
      text: 'The review covered the new waiting area and signage. Residents preferred the brighter wayfinding option.\n\nDecision: use option B for the entrance sign. Accessibility measurements still need verification.\n\nAction: Jordan to share the updated sign proof tomorrow.\nAction: Review the aisle width with the facilities team next week.\n\nNo electrical changes were approved.',
      createdAt: now,
      updatedAt: now,
      cloudConsent: false,
      result: null,
      activity: [],
    },
    {
      id: 'sample-quick-capture',
      title: 'Quick capture',
      text: 'Team check-in took 15 minutes. Launch checklist is 80 percent complete.\n\nFollow up with Priya about the final accessibility check.\n\nThe remaining risk is the delayed keyboard order. We agreed to submit the order today.',
      createdAt: now,
      updatedAt: now,
      cloudConsent: false,
      result: null,
      activity: [],
    },
  ];
}

export function createDefaultState({ now = new Date().toISOString(), samples = true } = {}) {
  const notes = samples ? createSampleNotes(now) : [];
  return {
    schemaVersion: SCHEMA_VERSION,
    activeNoteId: notes[0]?.id ?? null,
    settings: {
      routeMode: 'local',
      localEngine: 'auto',
      redactCloud: true,
    },
    notes,
  };
}

function safeString(value, fallback = '', maxLength = 10_000) {
  return typeof value === 'string' ? value.slice(0, maxLength) : fallback;
}

function safeBoolean(value, fallback) {
  return typeof value === 'boolean' ? value : fallback;
}

function normalizeAction(action) {
  if (!action || typeof action !== 'object' || typeof action.task !== 'string') return null;
  const status = action.status === 'done' ? 'done' : 'open';
  return {
    id: safeString(action.id, 'action', 120),
    task: safeString(action.task, '', 500),
    owner: typeof action.owner === 'string' ? action.owner.slice(0, 120) : null,
    due: typeof action.due === 'string' ? action.due.slice(0, 80) : null,
    dueDate: typeof action.dueDate === 'string' ? action.dueDate.slice(0, 10) : null,
    status,
    sourceQuote: safeString(action.sourceQuote, '', 500),
  };
}

function normalizeResult(result) {
  if (!result || typeof result !== 'object') return null;
  const summary = safeString(result.summary, '', 20_000);
  if (!summary) return null;
  const stringList = (value, max) => (Array.isArray(value)
    ? value.filter((item) => typeof item === 'string').slice(0, max).map((item) => item.slice(0, 2_000))
    : []);
  return {
    schemaVersion: SCHEMA_VERSION,
    summary,
    keyPoints: stringList(result.keyPoints, 12),
    decisions: stringList(result.decisions, 12),
    actions: (Array.isArray(result.actions) ? result.actions : [])
      .map(normalizeAction)
      .filter(Boolean)
      .slice(0, 30),
    engine: safeString(result.engine, 'extractive', 60),
    route: result.route === 'cloud' ? 'cloud' : 'local',
    model: typeof result.model === 'string' ? result.model.slice(0, 120) : null,
    redaction: {
      count: Number.isFinite(result.redaction?.count) ? Math.max(0, result.redaction.count) : 0,
      types: Array.isArray(result.redaction?.types)
        ? result.redaction.types.filter((type) => typeof type === 'string').slice(0, 10)
        : [],
    },
    routingReason: safeString(result.routingReason, '', 1_000),
    createdAt: safeString(result.createdAt, new Date().toISOString(), 40),
  };
}

function normalizeNote(note, now) {
  if (!note || typeof note !== 'object' || typeof note.id !== 'string') return null;
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(note.id)) return null;
  const id = note.id;
  return {
    id,
    title: safeString(note.title, 'Untitled note', 160),
    text: safeString(note.text, '', MAX_TEXT_LENGTH),
    createdAt: safeString(note.createdAt, now, 40),
    updatedAt: safeString(note.updatedAt, now, 40),
    cloudConsent: safeBoolean(note.cloudConsent, false),
    result: normalizeResult(note.result),
    activity: (Array.isArray(note.activity) ? note.activity : [])
      .filter((item) => item && typeof item === 'object')
      .slice(0, 20)
      .map((item) => ({
        id: safeString(item.id, uid('event'), 120),
        at: safeString(item.at, now, 40),
        route: item.route === 'cloud' ? 'cloud' : 'local',
        engine: safeString(item.engine, 'unknown', 60),
        message: safeString(item.message, '', 500),
      })),
  };
}

export function normalizeState(raw, { now = new Date().toISOString(), samples = true } = {}) {
  if (!raw || typeof raw !== 'object' || raw.schemaVersion !== SCHEMA_VERSION) {
    return createDefaultState({ now, samples });
  }
  const fallback = createDefaultState({ now, samples });
  const settings = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
  const notes = (Array.isArray(raw.notes) ? raw.notes : [])
    .map((note) => normalizeNote(note, now))
    .filter(Boolean)
    .slice(0, MAX_NOTES);
  const activeNoteId = notes.some((note) => note.id === raw.activeNoteId) ? raw.activeNoteId : notes[0]?.id ?? null;
  return {
    schemaVersion: SCHEMA_VERSION,
    activeNoteId,
    settings: {
      routeMode: settings.routeMode === 'cloud' ? 'cloud' : 'local',
      localEngine: ['auto', 'extractive', 'nano'].includes(settings.localEngine) ? settings.localEngine : 'auto',
      redactCloud: safeBoolean(settings.redactCloud, true),
    },
    notes,
  };
}

export function serializeState(state) {
  return JSON.stringify(normalizeState(state, { samples: false }));
}

export class PersistenceStore {
  constructor({ storage = globalThis.localStorage, key = STORAGE_KEY, now = () => new Date().toISOString() } = {}) {
    this.storage = storage;
    this.key = key;
    this.now = now;
  }

  load() {
    try {
      const raw = this.storage?.getItem(this.key);
      if (!raw) return { state: createDefaultState({ now: this.now(), samples: true }), status: 'empty' };
      const parsed = JSON.parse(raw);
      if (parsed?.schemaVersion !== SCHEMA_VERSION) {
        return { state: createDefaultState({ now: this.now(), samples: true }), status: 'reset' };
      }
      return { state: normalizeState(parsed, { now: this.now(), samples: true }), status: 'loaded' };
    } catch {
      return { state: createDefaultState({ now: this.now(), samples: true }), status: 'recovered' };
    }
  }

  save(state) {
    try {
      this.storage?.setItem(this.key, serializeState(state));
      return { ok: true, error: null };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'Storage is unavailable.' };
    }
  }
}

export { MAX_NOTES, MAX_TEXT_LENGTH, uid };
