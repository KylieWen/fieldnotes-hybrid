const EMAIL = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const PHONE = /(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]\d{3}[\s.-]\d{4}\b/g;
const IPV4 = /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g;
const URL = /\bhttps?:\/\/[^\s<>"']+/gi;
const KNOWN_KEY = /\b(?:AIza[0-9A-Za-z_-]{30,}|sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{10,})\b/g;
const LABELED_SECRET = /\b(api[_ -]?key|access[_ -]?token|auth[_ -]?token|secret|password)\b(\s*[:=]\s*)["']?([^\s,"';\[\]]+)["']?/gi;
const CARD_CANDIDATE = /\b(?:\d[ -]*?){13,19}\b/g;

function luhn(value) {
  const digits = value.replace(/\D/g, '');
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let digit = Number(digits[i]);
    if (double) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    double = !double;
  }
  return sum % 10 === 0;
}

/**
 * Redacts common sensitive values before any cloud-bound prompt is built.
 * This is a heuristic safety net, not a guarantee that all PII is detected.
 */
export function redactText(input) {
  const source = String(input ?? '');
  const counts = { email: 0, phone: 0, card: 0, secret: 0, url: 0, ip: 0 };
  let text = source;

  function apply(pattern, type, replacement) {
    text = text.replace(pattern, (...args) => {
      const value = typeof replacement === 'function' ? replacement(...args) : replacement;
      counts[type] += 1;
      return value;
    });
  }

  apply(LABELED_SECRET, 'secret', (_match, label, separator) => `${label}${separator}[SECRET]`);
  apply(KNOWN_KEY, 'secret', '[SECRET]');
  apply(CARD_CANDIDATE, 'card', (value) => (luhn(value) ? '[CARD]' : value));
  // If a card-like value did not pass Luhn, undo only its count.
  if (!text.includes('[CARD]')) counts.card = 0;
  else {
    // Count actual replacements rather than candidates.
    counts.card = (source.match(/\b(?:\d[ -]*?){13,19}\b/g) ?? []).filter(luhn).length;
  }
  apply(URL, 'url', '[URL]');
  apply(EMAIL, 'email', '[EMAIL]');
  apply(PHONE, 'phone', '[PHONE]');
  apply(IPV4, 'ip', '[IP]');

  const types = Object.keys(counts).filter((type) => counts[type] > 0);
  return {
    text,
    count: types.reduce((total, type) => total + counts[type], 0),
    types,
    counts,
  };
}
