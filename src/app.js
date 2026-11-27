import { APP_CONFIG } from './config.js';
import { detectNano, serviceWorkerCapability, storageCapability } from './capabilities.js';
import { createCloudAdapter, describeCloud } from './cloud-adapter.js';
import { streamExtractive, streamNano } from './local-engine.js';
import { PersistenceStore, uid } from './persistence.js';
import { redactText } from './redaction.js';
import { decideRoute } from './routing.js';

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const dom = {
  noteList: $('#note-list'),
  noteCount: $('#note-count'),
  search: $('#note-search'),
  title: $('#note-title'),
  input: $('#note-input'),
  breadcrumb: $('#breadcrumb-title'),
  meta: $('#note-meta'),
  chars: $('#character-count'),
  saveStatus: $('#save-status'),
  workspace: $('#note-workspace'),
  emptyWorkspace: $('#empty-workspace'),
  routeButtons: $$('.route-option'),
  routeExplanation: $('#route-explanation'),
  engine: $('#engine-select'),
  redact: $('#redact-toggle'),
  cloudRouteLabel: $('#cloud-route-label'),
  nanoChipLabel: $('#nano-chip-label'),
  cloudChipLabel: $('#cloud-chip-label'),
  consentBanner: $('#consent-banner'),
  consentBannerTitle: $('#consent-banner-title'),
  consentBannerCopy: $('#consent-banner-copy'),
  generate: $('#generate-button'),
  resultsEmpty: $('#results-empty'),
  resultContent: $('#result-content'),
  progressPanel: $('#progress-panel'),
  progressTitle: $('#progress-title'),
  progressStage: $('#progress-stage'),
  stream: $('#stream-output'),
  errorPanel: $('#error-panel'),
  errorMessage: $('#error-message'),
  resultEngine: $('#result-engine'),
  resultRoute: $('#result-route'),
  resultTime: $('#result-time'),
  resultSummary: $('#result-summary'),
  keyPoints: $('#result-keypoints'),
  decisions: $('#result-decisions'),
  keyPointsSection: $('#key-points-section'),
  decisionsSection: $('#decisions-section'),
  actionList: $('#action-list'),
  actionProgress: $('#action-progress'),
  audit: $('#audit-line p'),
  activityList: $('#activity-list'),
  activityCount: $('#activity-count'),
  capabilityDialog: $('#capabilities-dialog'),
  capabilityList: $('#capability-list'),
  consentDialog: $('#consent-dialog'),
  consentCheckbox: $('#consent-checkbox'),
  allowCloud: $('#allow-cloud-button'),
  consentWarning: $('#consent-warning'),
  deleteDialog: $('#delete-dialog'),
  deleteName: $('#delete-note-name'),
  sidebar: $('#note-sidebar'),
  sidebarScrim: $('#sidebar-scrim'),
  menuToggle: $('#menu-toggle'),
  connectionLabel: $('#connection-label'),
  connectionPill: $('#connection-pill'),
  toastRegion: $('#toast-region'),
};

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
}

function browserStorage() {
  try {
    return globalThis.localStorage ?? memoryStorage();
  } catch {
    return memoryStorage();
  }
}

const store = new PersistenceStore({ storage: browserStorage() });
const loaded = store.load();
let state = loaded.state;
let cloudInfo = describeCloud({ mode: APP_CONFIG.cloudAdapter, config: APP_CONFIG.firebase });
let nanoCapability = { apiPresent: false, available: false, availability: 'unsupported', label: 'Checking Chrome Nano…' };
let swInfo = serviceWorkerCapability();
let swReady = false;
let activeRun = null;
let currentError = null;
let saveTimer = null;
let sidebarOpen = false;

function activeNote() {
  return state.notes.find((note) => note.id === state.activeNoteId) ?? null;
}

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>'"]/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;',
  })[character]);
}

function formatDate(value, includeTime = false) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unknown date';
  return new Intl.DateTimeFormat(undefined, includeTime
    ? { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }
    : { month: 'short', day: 'numeric' }).format(date);
}

function relativeDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unknown date';
  const diff = Date.now() - date.getTime();
  if (diff < 60_000) return 'just now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  if (diff < 172_800_000) return 'yesterday';
  return formatDate(value);
}

function showToast(message, isError = false) {
  const toast = document.createElement('div');
  toast.className = `toast${isError ? ' is-error' : ''}`;
  toast.innerHTML = `<svg class="icon" aria-hidden="true"><use href="#i-info"></use></svg><span></span>`;
  toast.querySelector('span').textContent = message;
  dom.toastRegion.append(toast);
  setTimeout(() => toast.remove(), 4500);
}

function setSaveStatus(message, isError = false) {
  dom.saveStatus.classList.toggle('is-error', isError);
  dom.saveStatus.lastElementChild.textContent = message;
}

function persist({ quiet = false } = {}) {
  const result = store.save(state);
  if (!result.ok) {
    setSaveStatus('Not saved · export a copy', true);
    if (!quiet) showToast(`Local save failed: ${result.error}`, true);
    return false;
  }
  setSaveStatus('Saved locally');
  return true;
}

function scheduleSave() {
  setSaveStatus('Saving locally…');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => persist({ quiet: false }), 350);
}

function setSidebar(open) {
  sidebarOpen = open;
  dom.sidebar.classList.toggle('is-open', open);
  dom.sidebarScrim.hidden = !open;
  dom.menuToggle.setAttribute('aria-expanded', String(open));
  dom.menuToggle.setAttribute('aria-label', open ? 'Close notes panel' : 'Open notes panel');
}

function renderNoteList() {
  const query = dom.search.value.trim().toLowerCase();
  const notes = [...state.notes]
    .filter((note) => !query || `${note.title} ${note.text}`.toLowerCase().includes(query))
    .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
  dom.noteCount.textContent = String(state.notes.length);
  dom.noteList.replaceChildren();
  if (!notes.length) {
    const empty = document.createElement('p');
    empty.className = 'note-list-empty';
    empty.textContent = query ? 'No notes match your search.' : 'No notes yet. Create one to get started.';
    dom.noteList.append(empty);
    return;
  }
  for (const note of notes) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `note-card${note.id === state.activeNoteId ? ' is-active' : ''}`;
    button.dataset.noteId = note.id;
    button.setAttribute('aria-current', note.id === state.activeNoteId ? 'page' : 'false');
    const actionCount = note.result?.actions?.filter((action) => action.status !== 'done').length ?? 0;
    button.innerHTML = `
      <div class="note-card-top"><span class="note-card-title"></span><span class="note-card-date">${escapeHTML(relativeDate(note.updatedAt))}</span></div>
      <p class="note-card-preview"></p>
      <div class="note-card-footer"><svg class="icon" aria-hidden="true"><use href="#i-note"></use></svg><span>${escapeHTML(formatDate(note.createdAt))}</span>${note.result ? `<span class="note-card-badge">${actionCount} open</span>` : ''}</div>`;
    button.querySelector('.note-card-title').textContent = note.title || 'Untitled note';
    button.querySelector('.note-card-preview').textContent = note.text.trim().slice(0, 130) || 'Empty note — ready for your thoughts.';
    dom.noteList.append(button);
  }
}

function renderNoteHeading() {
  const note = activeNote();
  dom.workspace.hidden = !note;
  dom.emptyWorkspace.hidden = Boolean(note);
  if (!note) return;
  dom.title.value = note.title;
  dom.input.value = note.text;
  dom.breadcrumb.textContent = note.title || 'Untitled note';
  dom.meta.textContent = `Edited ${relativeDate(note.updatedAt)} · Created ${formatDate(note.createdAt)}`;
  dom.chars.textContent = `${note.text.length.toLocaleString()} characters`;
}

function nanoShortLabel() {
  if (!nanoCapability.apiPresent) return 'Chrome Nano not exposed';
  if (nanoCapability.available) return 'Chrome Nano ready';
  return `Chrome Nano · ${nanoCapability.availability}`;
}

function renderRouting() {
  const note = activeNote();
  if (!note) return;
  for (const button of dom.routeButtons) {
    const active = button.dataset.route === state.settings.routeMode;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  }
  dom.engine.value = state.settings.localEngine;
  dom.redact.checked = state.settings.redactCloud;
  dom.cloudRouteLabel.textContent = cloudInfo.mode === 'mock' ? 'Cloud demo' : 'Cloud';
  dom.nanoChipLabel.textContent = nanoShortLabel();
  dom.cloudChipLabel.textContent = cloudInfo.network ? 'Firebase · configured' : cloudInfo.configured ? 'Cloud demo · no network' : 'Cloud · not configured';
  $('#nano-chip .status-dot').classList.toggle('is-muted', !nanoCapability.available);
  $('#cloud-chip .status-dot').classList.toggle('is-amber', cloudInfo.network);

  let message = 'Local mode. Nothing leaves this browser.';
  if (state.settings.routeMode === 'cloud') {
    if (!note.cloudConsent) message = 'Cloud selected, but consent is required. Analysis will stay local.';
    else if (!state.settings.redactCloud) message = 'Cloud is blocked until redaction is enabled. Analysis will stay local.';
    else if (!cloudInfo.configured) message = 'Cloud is blocked because no adapter is configured. Analysis will stay local.';
    else if (cloudInfo.network) message = 'Consent is active. A redacted request may be sent when you generate.';
    else message = 'Cloud demo is active. The response is simulated on this device; no request is sent.';
  }
  dom.routeExplanation.innerHTML = `<span class="status-dot${state.settings.routeMode === 'cloud' && cloudInfo.network ? ' is-amber' : ''}"></span><p>${escapeHTML(message)}</p>`;

  const showBanner = state.settings.routeMode === 'cloud';
  dom.consentBanner.hidden = !showBanner;
  if (!showBanner) return;
  const ready = note.cloudConsent && state.settings.redactCloud && cloudInfo.configured;
  dom.consentBannerTitle.textContent = ready ? 'Cloud access allowed for this note' : 'Cloud access needs review';
  dom.consentBannerCopy.textContent = ready
    ? cloudInfo.network
      ? 'Only redacted text will be sent. Revoke to return to on-device processing.'
      : 'Demo mode simulates the adapter locally. No text leaves this browser.'
    : !note.cloudConsent
      ? 'Review and explicitly allow this note before any cloud adapter can run.'
      : !state.settings.redactCloud
        ? 'Enable redaction to satisfy the cloud routing policy.'
        : 'Complete the Firebase configuration to enable this adapter.';
}

function makeList(items) {
  const fragment = document.createDocumentFragment();
  for (const item of items) {
    const li = document.createElement('li');
    li.textContent = item;
    fragment.append(li);
  }
  return fragment;
}

function renderActions(result) {
  dom.actionList.replaceChildren();
  const actions = result.actions ?? [];
  const done = actions.filter((action) => action.status === 'done').length;
  dom.actionProgress.textContent = actions.length ? `${done} of ${actions.length} complete` : '';
  if (!actions.length) {
    const empty = document.createElement('p');
    empty.className = 'no-actions';
    empty.textContent = 'No explicit action items found. General commitments may need a human review.';
    dom.actionList.append(empty);
    return;
  }
  for (const action of actions) {
    const row = document.createElement('div');
    row.className = `action-item${action.status === 'done' ? ' is-done' : ''}`;
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'action-check';
    checkbox.checked = action.status === 'done';
    checkbox.dataset.actionId = action.id;
    checkbox.setAttribute('aria-label', `Mark “${action.task}” ${action.status === 'done' ? 'open' : 'complete'}`);
    const body = document.createElement('div');
    const task = document.createElement('p');
    task.className = 'action-task';
    task.textContent = action.task;
    body.append(task);
    if (action.owner || action.due) {
      const meta = document.createElement('div');
      meta.className = 'action-meta';
      if (action.owner) {
        const owner = document.createElement('span');
        owner.textContent = `Owner · ${action.owner}`;
        meta.append(owner);
      }
      if (action.due) {
        const due = document.createElement('span');
        due.textContent = `Due · ${action.due}`;
        meta.append(due);
      }
      body.append(meta);
    }
    if (action.sourceQuote) {
      const details = document.createElement('details');
      details.className = 'action-source';
      const summary = document.createElement('summary');
      summary.textContent = 'Source excerpt';
      const quote = document.createElement('blockquote');
      quote.textContent = action.sourceQuote;
      details.append(summary, quote);
      body.append(details);
    }
    row.append(checkbox, body);
    dom.actionList.append(row);
  }
}

function renderResults() {
  const note = activeNote();
  const running = activeRun?.noteId === note?.id;
  const result = note?.result;
  dom.progressPanel.hidden = !running;
  dom.errorPanel.hidden = !currentError || running;
  dom.resultsEmpty.hidden = Boolean(running || result || currentError);
  dom.resultContent.hidden = !result || running || Boolean(currentError);
  if (running) return;
  if (currentError) {
    dom.errorMessage.textContent = currentError;
    return;
  }
  if (!result) return;
  const engineNames = {
    extractive: 'Deterministic local',
    'chrome-nano': 'Chrome Gemini Nano',
    'cloud-mock': 'Cloud adapter mock',
    'firebase-ai-logic': 'Firebase AI Logic',
  };
  dom.resultEngine.textContent = engineNames[result.engine] ?? result.engine;
  dom.resultRoute.textContent = result.route === 'cloud'
    ? result.engine === 'cloud-mock' ? 'Cloud demo · simulated locally' : 'Cloud · consented'
    : 'On-device';
  dom.resultRoute.classList.toggle('is-cloud', result.route === 'cloud');
  dom.resultTime.textContent = formatDate(result.createdAt, true);
  dom.resultSummary.textContent = result.summary;
  dom.keyPoints.replaceChildren(makeList(result.keyPoints ?? []));
  dom.decisions.replaceChildren(makeList(result.decisions ?? []));
  dom.keyPointsSection.hidden = !(result.keyPoints ?? []).length;
  dom.decisionsSection.hidden = !(result.decisions ?? []).length;
  renderActions(result);
  const redactionCopy = result.redaction?.count
    ? `${result.redaction.count} sensitive value${result.redaction.count === 1 ? '' : 's'} redacted (${result.redaction.types.join(', ')}).`
    : 'No redactions were needed.';
  dom.audit.textContent = `${result.routingReason} ${redactionCopy}`;
}

function renderActivity() {
  const note = activeNote();
  const activity = note?.activity ?? [];
  dom.activityCount.textContent = `${activity.length} event${activity.length === 1 ? '' : 's'}`;
  dom.activityList.replaceChildren();
  if (!activity.length) {
    const empty = document.createElement('p');
    empty.className = 'activity-empty';
    empty.textContent = 'No processing events yet. Local and cloud decisions will appear here.';
    dom.activityList.append(empty);
    return;
  }
  for (const event of activity) {
    const row = document.createElement('div');
    row.className = 'activity-item';
    row.innerHTML = `<time>${escapeHTML(formatDate(event.at, true))}</time><span class="activity-route${event.route === 'cloud' ? ' is-cloud' : ''}">${event.route}</span><p></p>`;
    row.querySelector('p').textContent = `${event.engine}: ${event.message}`;
    dom.activityList.append(row);
  }
}

function renderConnection() {
  const offline = navigator.onLine === false;
  dom.connectionLabel.textContent = offline ? (swReady ? 'Working offline' : 'Offline · tab only') : (swReady ? 'Offline-ready' : 'Local app');
  dom.connectionPill.querySelector('.status-dot').classList.toggle('is-amber', offline && !swReady);
}

function renderAll() {
  renderNoteList();
  renderNoteHeading();
  renderRouting();
  renderResults();
  renderActivity();
  renderConnection();
}

function setBusy(busy) {
  dom.generate.disabled = busy || !activeNote();
  dom.generate.querySelector('span').textContent = busy ? 'Working…' : 'Generate briefing';
  dom.title.disabled = busy;
  dom.input.disabled = busy;
  dom.engine.disabled = busy;
  dom.redact.disabled = busy;
  for (const button of dom.routeButtons) button.disabled = busy;
  $('#delete-button').disabled = busy;
  $('#review-consent-button').disabled = busy;
  $('#revoke-button').disabled = busy;
  renderResults();
}

function clearProgress() {
  dom.stream.textContent = '';
  dom.progressTitle.textContent = 'Preparing local analysis';
  dom.progressStage.textContent = 'Reading your note…';
}

function updateProgress(stage, text) {
  dom.progressStage.textContent = stage;
  if (typeof text === 'string') {
    dom.stream.textContent = text;
    dom.stream.scrollTop = dom.stream.scrollHeight;
  }
}

async function consumeStream(stream, snapshot) {
  let finalResult = null;
  for await (const event of stream) {
    if (activeRun?.controller.signal.aborted) {
      const error = new Error('Analysis cancelled.');
      error.name = 'AbortError';
      throw error;
    }
    if (event.type === 'chunk') updateProgress(dom.progressStage.textContent, event.text);
    if (event.type === 'complete') finalResult = event.result;
  }
  if (!finalResult) throw new Error('The adapter finished without returning a result.');
  return finalResult;
}

async function generateBriefing() {
  const note = activeNote();
  if (!note || activeRun) return;
  if (!note.text.trim()) {
    showToast('Add some note content before generating a briefing.', true);
    dom.input.focus();
    return;
  }
  currentError = null;
  clearProgress();
  const controller = new AbortController();
  const snapshot = {
    id: note.id,
    title: note.title || 'Untitled note',
    text: note.text,
    consent: note.cloudConsent,
  };
  activeRun = { controller, noteId: note.id };
  setBusy(true);
  const route = decideRoute({
    requestedMode: state.settings.routeMode,
    consent: snapshot.consent,
    redactCloud: state.settings.redactCloud,
    cloudState: cloudInfo,
    signal: controller.signal,
  });
  const redaction = route.route === 'cloud' ? redactText(snapshot.text) : { text: snapshot.text, count: 0, types: [], counts: {} };
  let fallbackReason = '';
  let result;
  try {
    let stream;
    if (route.route === 'cloud') {
      const adapter = createCloudAdapter({ mode: cloudInfo.mode, config: APP_CONFIG.firebase, signal: controller.signal });
      dom.progressTitle.textContent = cloudInfo.network ? 'Streaming consented cloud analysis' : 'Simulating cloud analysis locally';
      stream = adapter.stream({ text: redaction.text, title: snapshot.title, now: new Date(), signal: controller.signal, onStage: updateProgress });
    } else if (state.settings.localEngine !== 'extractive' && nanoCapability.available) {
      dom.progressTitle.textContent = 'Gemini Nano is analyzing on-device';
      stream = streamNano({
        text: snapshot.text,
        title: snapshot.title,
        now: new Date(),
        signal: controller.signal,
        onStage: updateProgress,
        onModelProgress: (progress) => updateProgress(`On-device model progress: ${Math.round(progress * 100)}%`),
      });
    } else {
      fallbackReason = state.settings.localEngine === 'nano'
        ? `Nano was requested but is ${nanoCapability.availability}; deterministic local fallback used.`
        : state.settings.localEngine === 'auto' && nanoCapability.apiPresent
          ? `Nano is ${nanoCapability.availability}; deterministic local fallback used without downloading a model.`
          : '';
      dom.progressTitle.textContent = 'Analyzing privately on this device';
      stream = streamExtractive({ text: snapshot.text, title: snapshot.title, now: new Date(), signal: controller.signal, onStage: updateProgress });
    }
    try {
      result = await consumeStream(stream, snapshot);
    } catch (error) {
      if (error.name === 'AbortError' || controller.signal.aborted) throw error;
      fallbackReason = `${route.route === 'cloud' ? 'Cloud adapter failed' : 'Nano failed'}: ${error.message} Deterministic local fallback used.`;
      dom.progressTitle.textContent = 'Using the private local fallback';
      updateProgress('The selected engine was unavailable; finishing on-device', '');
      result = await consumeStream(streamExtractive({
        text: snapshot.text,
        title: snapshot.title,
        now: new Date(),
        signal: controller.signal,
        onStage: updateProgress,
      }), snapshot);
    }
    if (controller.signal.aborted || state.activeNoteId !== snapshot.id) return;
    const createdAt = new Date().toISOString();
    const routingReason = [route.reason, fallbackReason].filter(Boolean).join(' ');
    note.result = {
      ...result,
      schemaVersion: 1,
      redaction: { count: redaction.count, types: redaction.types },
      routingReason,
      createdAt,
    };
    note.activity.unshift({
      id: uid('event'),
      at: createdAt,
      route: result.route,
      engine: result.engine,
      message: routingReason,
    });
    note.activity = note.activity.slice(0, 20);
    persist();
    renderAll();
  } catch (error) {
    if (error.name !== 'AbortError' && !controller.signal.aborted) {
      currentError = error.message || 'The local analysis failed.';
      showToast(currentError, true);
      renderResults();
    }
  } finally {
    if (activeRun?.controller === controller) activeRun = null;
    setBusy(false);
  }
}

function createNote() {
  activeRun?.controller.abort();
  activeRun = null;
  const now = new Date().toISOString();
  const note = {
    id: uid(),
    title: 'Untitled note',
    text: '',
    createdAt: now,
    updatedAt: now,
    cloudConsent: false,
    result: null,
    activity: [],
  };
  state.notes.unshift(note);
  state.activeNoteId = note.id;
  state.settings.routeMode = 'local';
  currentError = null;
  persist();
  dom.search.value = '';
  setSidebar(false);
  renderAll();
  setTimeout(() => dom.title.focus(), 0);
}

function selectNote(id) {
  if (id === state.activeNoteId) {
    setSidebar(false);
    return;
  }
  activeRun?.controller.abort();
  activeRun = null;
  currentError = null;
  state.activeNoteId = id;
  persist({ quiet: true });
  setSidebar(false);
  renderAll();
  setBusy(false);
}

function updateCurrentNote({ title, text } = {}) {
  const note = activeNote();
  if (!note || activeRun) return;
  if (typeof title === 'string') {
    note.title = title;
    dom.breadcrumb.textContent = title || 'Untitled note';
  }
  if (typeof text === 'string') {
    note.text = text;
    dom.chars.textContent = `${text.length.toLocaleString()} characters`;
  }
  note.updatedAt = new Date().toISOString();
  note.result = null;
  currentError = null;
  dom.meta.textContent = `Edited ${relativeDate(note.updatedAt)} · Created ${formatDate(note.createdAt)}`;
  renderNoteList();
  renderResults();
  scheduleSave();
}

function useSample() {
  const note = activeNote();
  if (!note) return;
  if (note.text.trim()) {
    showToast('Create or clear a note before inserting the sample.');
    return;
  }
  note.text = 'Site visit started at 08:30. Maya inspected the drainage channel and found minor erosion near the west gate.\n\nWe agreed to prioritize the west gate repair before the next heavy rain.\n\n- [ ] Maya will send the repair quote by Friday.\n- [ ] Confirm the contractor start date with @Luis by 2026-12-02.\n- Prepare a revised site map for the Friday review.\n\nThe access road is clear. Budget estimate is $4,800.';
  note.title = note.title === 'Untitled note' ? 'North field inspection' : note.title;
  note.updatedAt = new Date().toISOString();
  persist();
  renderAll();
  showToast('Sample field note inserted. Generate a briefing when ready.');
}

function prepareConsentDialog() {
  if (!cloudInfo.configured) {
    showToast(cloudInfo.detail, true);
    return;
  }
  dom.consentCheckbox.checked = false;
  dom.allowCloud.disabled = true;
  dom.consentWarning.hidden = state.settings.redactCloud;
  $('#consent-intro').textContent = cloudInfo.network
    ? 'Firebase AI Logic can process this note off-device. Review the destination and explicitly allow access for this note.'
    : 'The default cloud adapter is a deterministic local simulation. It exercises the same adapter contract without an account or network request.';
  $('#consent-destination').textContent = cloudInfo.network ? `Firebase project · ${APP_CONFIG.firebase.projectId}` : 'Local simulation only';
  $('#consent-network').textContent = cloudInfo.network ? 'Firebase AI Logic request after consent' : 'No request is sent';
  dom.consentDialog.showModal();
}

function allowCloud() {
  const note = activeNote();
  if (!note || !dom.consentCheckbox.checked || !state.settings.redactCloud) return;
  note.cloudConsent = true;
  state.settings.routeMode = 'cloud';
  dom.consentDialog.close();
  persist();
  renderRouting();
  showToast(cloudInfo.network ? 'Cloud access allowed for this note. Redaction is required.' : 'Cloud demo allowed for this note. No network request will be sent.');
}

function revokeCloud() {
  const note = activeNote();
  if (!note) return;
  note.cloudConsent = false;
  state.settings.routeMode = 'local';
  persist();
  renderRouting();
  showToast('Cloud access revoked. Processing is on-device.');
}

function requestDelete() {
  const note = activeNote();
  if (!note) return;
  dom.deleteName.textContent = note.title || 'Untitled note';
  dom.deleteDialog.showModal();
}

function deleteNote() {
  const note = activeNote();
  if (!note) return;
  state.notes = state.notes.filter((item) => item.id !== note.id);
  state.activeNoteId = state.notes[0]?.id ?? null;
  state.settings.routeMode = 'local';
  dom.deleteDialog.close();
  persist();
  renderAll();
  setBusy(false);
  showToast('Note deleted from this browser.');
}

function exportNote() {
  const note = activeNote();
  if (!note) return;
  const result = note.result;
  const lines = [
    `# ${note.title || 'Untitled note'}`,
    '',
    `Created: ${note.createdAt}`,
    `Updated: ${note.updatedAt}`,
    '',
  ];
  if (result) {
    lines.push('## Summary', '', result.summary, '', '## Key points', '');
    lines.push(...(result.keyPoints.length ? result.keyPoints.map((point) => `- ${point}`) : ['- None recorded.']));
    lines.push('', '## Decisions', '');
    lines.push(...(result.decisions.length ? result.decisions.map((decision) => `- ${decision}`) : ['- None recorded.']));
    lines.push('', '## Action items', '');
    lines.push(...(result.actions.length
      ? result.actions.map((action) => `- [${action.status === 'done' ? 'x' : ' '}] ${action.task}${action.owner ? ` — ${action.owner}` : ''}${action.due ? ` — due ${action.due}` : ''}`)
      : ['- None extracted.']));
    lines.push('', `Processing: ${result.engine} (${result.route}). ${result.routingReason}`, '');
  }
  lines.push('## Source note', '', note.text, '');
  const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${(note.title || 'fieldnote').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'fieldnote'}.md`;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast('Markdown export created locally.');
}

function renderCapabilities() {
  const storage = storageCapability();
  const rows = [
    { icon: 'i-spark', title: 'Deterministic local engine', detail: 'Extractive summaries and rule-based action extraction work without an API, account, model, or network.', state: 'Ready', limited: false },
    { icon: 'i-chip', title: 'Chrome Prompt API · Gemini Nano', detail: nanoCapability.label, state: nanoCapability.available ? 'Ready' : nanoCapability.availability, limited: !nanoCapability.available },
    { icon: 'i-download', title: 'Offline application shell', detail: swInfo.label, state: swReady ? 'Cached' : swInfo.supported ? 'Pending' : 'Unsupported', limited: !swReady },
    { icon: 'i-lock', title: 'Browser persistence', detail: storage.label, state: storage.ok ? 'Ready' : 'Limited', limited: !storage.ok },
    { icon: 'i-cloud', title: 'Cloud adapter', detail: cloudInfo.detail, state: cloudInfo.network ? 'Configured' : cloudInfo.configured ? 'Demo' : 'Missing config', limited: !cloudInfo.configured || cloudInfo.network },
  ];
  dom.capabilityList.innerHTML = rows.map((row) => `
    <div class="capability-row"><svg class="icon" aria-hidden="true"><use href="#${row.icon}"></use></svg><div><strong>${escapeHTML(row.title)}</strong><p>${escapeHTML(row.detail)}</p></div><span class="capability-state${row.limited ? ' is-limited' : ''}">${escapeHTML(row.state)}</span></div>`).join('');
  if (!dom.capabilityDialog.open) dom.capabilityDialog.showModal();
}

function bindEvents() {
  $('#new-note-button').addEventListener('click', createNote);
  $('#empty-new-note').addEventListener('click', createNote);
  dom.search.addEventListener('input', renderNoteList);
  dom.noteList.addEventListener('click', (event) => {
    const card = event.target.closest('[data-note-id]');
    if (card) selectNote(card.dataset.noteId);
  });
  dom.title.addEventListener('input', () => updateCurrentNote({ title: dom.title.value }));
  dom.input.addEventListener('input', () => updateCurrentNote({ text: dom.input.value }));
  dom.engine.addEventListener('change', () => {
    state.settings.localEngine = dom.engine.value;
    persist({ quiet: true });
    renderRouting();
  });
  dom.redact.addEventListener('change', () => {
    state.settings.redactCloud = dom.redact.checked;
    persist({ quiet: true });
    renderRouting();
    if (!state.settings.redactCloud && state.settings.routeMode === 'cloud') showToast('Cloud routing is blocked until redaction is enabled.');
  });
  for (const button of dom.routeButtons) {
    button.addEventListener('click', () => {
      if (button.dataset.route === 'local') {
        const note = activeNote();
        if (note) note.cloudConsent = false;
        state.settings.routeMode = 'local';
        persist({ quiet: true });
        renderRouting();
      } else {
        prepareConsentDialog();
      }
    });
  }
  $('#review-consent-button').addEventListener('click', prepareConsentDialog);
  $('#revoke-button').addEventListener('click', revokeCloud);
  dom.consentCheckbox.addEventListener('change', () => {
    dom.allowCloud.disabled = !dom.consentCheckbox.checked || !state.settings.redactCloud;
  });
  dom.allowCloud.addEventListener('click', allowCloud);
  $('#capabilities-button').addEventListener('click', renderCapabilities);
  $$('[data-open-capabilities]').forEach((button) => button.addEventListener('click', renderCapabilities));
  $$('[data-close-dialog]').forEach((button) => button.addEventListener('click', () => button.closest('dialog').close()));
  $$('dialog').forEach((dialog) => dialog.addEventListener('click', (event) => {
    if (event.target === dialog) {
      const rect = dialog.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
    }
  }));
  $('#sample-button').addEventListener('click', useSample);
  dom.generate.addEventListener('click', generateBriefing);
  $('#cancel-button').addEventListener('click', () => activeRun?.controller.abort());
  dom.actionList.addEventListener('change', (event) => {
    const checkbox = event.target.closest('[data-action-id]');
    const note = activeNote();
    if (!checkbox || !note?.result) return;
    const action = note.result.actions.find((item) => item.id === checkbox.dataset.actionId);
    if (!action) return;
    action.status = checkbox.checked ? 'done' : 'open';
    note.updatedAt = new Date().toISOString();
    persist();
    renderResults();
    renderNoteList();
  });
  $('#delete-button').addEventListener('click', requestDelete);
  $('#confirm-delete-button').addEventListener('click', deleteNote);
  $('#export-button').addEventListener('click', exportNote);
  dom.menuToggle.addEventListener('click', () => setSidebar(!sidebarOpen));
  dom.sidebarScrim.addEventListener('click', () => setSidebar(false));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && sidebarOpen) setSidebar(false);
  });
  window.addEventListener('online', renderConnection);
  window.addEventListener('offline', renderConnection);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') persist({ quiet: true });
  });
}

async function initialize() {
  bindEvents();
  renderAll();
  setBusy(false);
  if (loaded.status === 'recovered') showToast('Damaged local data was recovered with a fresh workspace. Export important notes regularly.', true);
  if (loaded.status === 'reset') showToast('Unsupported saved data was reset. Export important notes regularly.', true);
  nanoCapability = await detectNano();
  renderRouting();
  renderCapabilitiesIfOpen();
  if (swInfo.supported) {
    try {
      await navigator.serviceWorker.register('./sw.js');
      await navigator.serviceWorker.ready;
      swReady = true;
      renderConnection();
    } catch {
      swInfo = { supported: true, label: 'Service worker registration failed. The loaded app still works, but offline reload may not.' };
    }
  }
}

function renderCapabilitiesIfOpen() {
  if (dom.capabilityDialog.open) renderCapabilities();
}

initialize();
