import test from 'node:test';
import assert from 'node:assert/strict';
import { redactText } from '../src/redaction.js';

test('redacts email, phone, URL, IPv4, API key, and valid card values', () => {
  const input = [
    'Email maya@example.com or call +1 (415) 555-0123.',
    'Visit https://example.com/private?token=abc from 192.168.1.20.',
    'api_key=super-secret-value and card 4111 1111 1111 1111.',
  ].join('\n');
  const result = redactText(input);
  assert.equal(result.text.includes('maya@example.com'), false);
  assert.equal(result.text.includes('415'), false);
  assert.equal(result.text.includes('example.com'), false);
  assert.equal(result.text.includes('192.168.1.20'), false);
  assert.equal(result.text.includes('super-secret-value'), false);
  assert.equal(result.text.includes('4111'), false);
  assert.deepEqual(new Set(result.types), new Set(['email', 'phone', 'url', 'ip', 'secret', 'card']));
  assert.ok(result.count >= 6);
});

test('preserves labels and ordinary prose while replacing sensitive values', () => {
  const result = redactText('Owner: Maya. api_key: abc123. The road is clear.');
  assert.match(result.text, /Owner: Maya/);
  assert.match(result.text, /api_key: \[SECRET\]/);
  assert.match(result.text, /The road is clear/);
});

test('does not treat arbitrary long numbers as payment cards without Luhn validation', () => {
  const result = redactText('Reference 1234 5678 9012 3456.');
  assert.equal(result.counts.card, 0);
  assert.match(result.text, /1234 5678 9012 3456/);
});

test('redaction is idempotent', () => {
  const once = redactText('Contact maya@example.com. api_key=secret-value.');
  const twice = redactText(once.text);
  assert.equal(twice.text, once.text);
  assert.equal(twice.count, 0);
});

test('empty input is safe', () => {
  assert.deepEqual(redactText(''), { text: '', count: 0, types: [], counts: { email: 0, phone: 0, card: 0, secret: 0, url: 0, ip: 0 } });
});
