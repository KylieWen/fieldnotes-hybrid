import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeLocally, extractActionItem, extractActionItems, parseGeneratedText } from '../src/actions.js';

const now = new Date('2026-11-26T00:00:00Z'); // Thursday

test('extracts checkbox tasks, owners, mentions, and ISO dates', () => {
  const actions = extractActionItems('- [ ] Confirm the contractor with @Luis by 2026-12-02.\n- [x] Send the old map.', { now });
  assert.equal(actions.length, 2);
  assert.equal(actions[0].task, 'Confirm the contractor');
  assert.equal(actions[0].owner, 'Luis');
  assert.equal(actions[0].dueDate, '2026-12-02');
  assert.equal(actions[0].status, 'open');
});

test('extracts named commitments and resolves the next weekday', () => {
  const action = extractActionItem('Maya will send the repair quote by Friday.', { now });
  assert.equal(action.task, 'send the repair quote');
  assert.equal(action.owner, 'Maya');
  assert.equal(action.due, 'Friday');
  assert.equal(action.dueDate, '2026-11-27');
});

test('extracts TODO and labelled owner/date formats', () => {
  const action = extractActionItem('TODO: Review the aisle width | Owner: Jordan Chen | Due: next week', { now });
  assert.equal(action.task, 'Review the aisle width');
  assert.equal(action.owner, 'Jordan Chen');
  assert.equal(action.dueDate, '2026-12-03');
});

test('decisions are not incorrectly promoted to actions', () => {
  const actions = extractActionItems('We agreed to use option B. The decision was approved.', { now });
  assert.deepEqual(actions, []);
  const result = analyzeLocally('We agreed to use option B for the sign.', { now });
  assert.equal(result.decisions.length, 1);
});

test('action extraction deduplicates equivalent tasks', () => {
  const actions = extractActionItems('Send the quote by Friday.\n- [ ] Send the quote by Friday.', { now });
  assert.equal(actions.length, 1);
});

test('relative dates remain deterministic and unresolved dates stay null', () => {
  assert.equal(extractActionItem('Submit the report tomorrow.', { now }).dueDate, '2026-11-27');
  assert.equal(extractActionItem('Submit the report in 2 days.', { now }).dueDate, '2026-11-28');
  assert.equal(extractActionItem('Review the draft soon.', { now }).dueDate, null);
  assert.equal(extractActionItem('Review the draft soon.', { now }).owner, null);
});

test('questions and empty tasks are ignored', () => {
  assert.equal(extractActionItem('Should we send the quote?', { now }), null);
  assert.equal(extractActionItem('- [ ]', { now }), null);
});

test('generated action contract preserves owner and due fields', () => {
  const parsed = parseGeneratedText(`SUMMARY\nA short summary.\n\nKEY POINTS\n- One point\n\nDECISIONS\n- No explicit decisions recorded.\n\nACTIONS\n- [ ] Send quote | Owner: Maya | Due: Friday\n- [ ] Review map | Owner: Unassigned | Due: Not specified`, { now });
  assert.equal(parsed.summary, 'A short summary.');
  assert.equal(parsed.decisions.length, 0);
  assert.equal(parsed.actions.length, 2);
  assert.equal(parsed.actions[0].owner, 'Maya');
  assert.equal(parsed.actions[0].dueDate, '2026-11-27');
  assert.equal(parsed.actions[1].owner, null);
  assert.equal(parsed.actions[1].due, null);
});
