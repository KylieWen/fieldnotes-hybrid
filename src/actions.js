const IMPERATIVE = /^(?:add|arrange|ask|assign|book|call|check|collect|complete|confirm|contact|coordinate|create|draft|email|finalize|fix|follow\s+up|gather|include|inspect|install|invite|measure|order|pay|prepare|print|prioritize|provide|publish|reach\s+out|remove|renew|replace|reserve|review|schedule|send|share|sign|submit|test|update|upload|verify|write)\b/i;
const ACTION_CUE = /\[ \]|\[x\]|\btodo\b|\baction(?:\s+item)?\s*:/i;
const COMMITMENT_CUE = /\b(?:agreed|decided|planned|promised|need)\s+to\s+|\b(?:will|must|should)\s+(?:to\s+)?/i;

function cleanFragment(value) {
  return String(value ?? '')
    .replace(/^[\s>*_#-]+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitSentences(text) {
  const lines = String(text ?? '').replace(/\r/g, '').split(/\n+/);
  const sentences = [];
  for (const line of lines) {
    const segments = line.split(/\s+[-*]\s+(?=(?:\[[ xX]\]|[A-Z]))/);
    for (const segment of segments) {
      const cleaned = cleanFragment(segment);
      if (!cleaned) continue;
      const parts = cleaned.split(/(?<=[.!?])\s+(?=[A-Z@\[*])/u);
      sentences.push(...parts.map(cleanFragment).filter(Boolean));
    }
  }
  return sentences;
}

function hashId(value) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `action-${(hash >>> 0).toString(36)}`;
}

function isoDate(date) {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseDate(value, now) {
  const base = new Date(now ?? Date.now());
  const today = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate()));
  const explicit = String(value).match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (explicit) {
    const parsed = new Date(`${explicit[1]}T00:00:00Z`);
    return Number.isNaN(parsed.getTime()) ? { due: null, dueDate: null } : { due: explicit[1], dueDate: explicit[1] };
  }

  const text = String(value).toLowerCase();
  if (/\btoday\b/.test(text)) return { due: 'Today', dueDate: isoDate(today) };
  if (/\btomorrow\b/.test(text)) {
    const date = new Date(today);
    date.setUTCDate(date.getUTCDate() + 1);
    return { due: 'Tomorrow', dueDate: isoDate(date) };
  }
  if (/\bnext week\b/.test(text)) {
    const date = new Date(today);
    date.setUTCDate(date.getUTCDate() + 7);
    return { due: 'Next week', dueDate: isoDate(date) };
  }
  const relative = text.match(/\bin\s+(\d{1,2})\s+(day|days|week|weeks)\b/);
  if (relative) {
    const date = new Date(today);
    const amount = Number(relative[1]) * (relative[2].startsWith('week') ? 7 : 1);
    date.setUTCDate(date.getUTCDate() + amount);
    return { due: relative[0], dueDate: isoDate(date) };
  }
  const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const weekday = text.match(/\b(?:by\s+|on\s+|due\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/);
  if (weekday) {
    const target = weekdays.indexOf(weekday[1]);
    let delta = (target - today.getUTCDay() + 7) % 7;
    if (delta === 0) delta = 7;
    const date = new Date(today);
    date.setUTCDate(date.getUTCDate() + delta);
    const label = weekday[1][0].toUpperCase() + weekday[1].slice(1);
    return { due: label, dueDate: isoDate(date) };
  }
  const monthDate = text.match(/\b(janu?ary|february|march|april|may|june|july|august|september|october|november|december)\s+(\d{1,2})(?:st|nd|rd|th)?\b/);
  if (monthDate) {
    const months = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
    let month = months.findIndex((name) => name === monthDate[1] || (monthDate[1] === 'janury' && name === 'january'));
    if (month < 0) month = months.findIndex((name) => name.startsWith(monthDate[1].slice(0, 3)));
    let year = base.getUTCFullYear();
    const date = new Date(Date.UTC(year, month, Number(monthDate[2])));
    if (date < today) date.setUTCFullYear(year + 1);
    return { due: monthDate[0], dueDate: isoDate(date) };
  }
  return { due: null, dueDate: null };
}

function extractOwner(value) {
  const text = cleanFragment(value);
  const mention = text.match(/@([\p{L}\p{N}_.-]+)/u);
  if (mention) return mention[1];
  const labelled = text.match(/\b(?:owner|assigned to)\s*:\s*([^|;,.]+)/i);
  if (labelled) {
    const value = cleanFragment(labelled[1]);
    return /^(?:unassigned|unknown|none|not specified)$/i.test(value) ? null : value;
  }
  const namedWill = text.match(/\b([A-Z][\p{L}'-]+(?:\s+[A-Z][\p{L}'-]+)?)\s+(?:will|should)\s+/u);
  if (namedWill) return namedWill[1];
  const namedTo = text.match(/^([A-Z][\p{L}'-]+(?:\s+[A-Z][\p{L}'-]+)?)\s+to\s+/u);
  return namedTo ? namedTo[1] : null;
}

function normalizeTask(value) {
  let task = cleanFragment(value)
    .replace(/^\[[ xX]\]\s*/, '')
    .replace(/^todo\s*:?\s*/i, '')
    .replace(/^action(?:\s+item)?\s*:\s*/i, '');
  const owner = extractOwner(task);
  const mention = task.match(/\s+@[\p{L}\p{N}_.-]+/u);
  if (mention) task = task.replace(mention[0], ' ');
  const labelledOwner = task.match(/\s*\|?\s*(?:owner|assigned to)\s*:\s*[^|]+/i);
  if (labelledOwner) task = task.replace(labelledOwner[0], ' ');
  const due = task.match(/\s*\|?\s*due\s*:\s*[^|]+/i);
  if (due) task = task.replace(due[0], ' ');
  task = task.replace(/\s*(?:by|on|due)\s+(?:today|tomorrow|next week|(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday)|\d{4}-\d{2}-\d{2})\b.*$/i, '');
  task = cleanFragment(task).replace(/[.;]+$/, '');
  if (owner) task = task.replace(new RegExp(`\\b${owner.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+(?:will|to|should)\\s+`, 'i'), '');
  return cleanFragment(task).replace(/\s+(?:with|for|by|on|to|and)$/i, '');
}

export function extractActionItem(value, { now = Date.now() } = {}) {
  const source = cleanFragment(value);
  if (!source || source.length > 500 || source.endsWith('?')) return null;
  let candidate = source;
  if (!ACTION_CUE.test(candidate) && !IMPERATIVE.test(candidate)) {
    const commitment = candidate.match(COMMITMENT_CUE);
    if (!commitment) return null;
    candidate = commitment.input.slice(commitment.index + commitment[0].length);
    if (!IMPERATIVE.test(candidate)) return null;
  }
  const task = normalizeTask(candidate);
  if (!task || task.length < 3) return null;
  const owner = extractOwner(source);
  const due = parseDate(source, now);
  const idSource = `${task.toLowerCase()}|${owner ?? ''}|${due.dueDate ?? ''}`;
  return {
    id: hashId(idSource),
    task,
    owner,
    due: due.due,
    dueDate: due.dueDate,
    status: 'open',
    sourceQuote: source,
  };
}

export function extractActionItems(text, { now = Date.now() } = {}) {
  const found = [];
  const seen = new Set();
  for (const sentence of splitSentences(text)) {
    const action = extractActionItem(sentence, { now });
    if (!action) continue;
    const key = `${action.task.toLowerCase()}|${action.owner?.toLowerCase() ?? ''}|${action.dueDate ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    found.push(action);
  }
  return found.slice(0, 30);
}

function scoreSentence(sentence, index, total) {
  const text = sentence.toLowerCase();
  let score = index === 0 ? 5 : 0;
  if (index === total - 1) score += 1;
  if (ACTION_CUE.test(sentence) || IMPERATIVE.test(sentence) || COMMITMENT_CUE.test(sentence)) score += 3;
  if (/\b(?:decided|agreed|approved|blocked|risk|concern|deadline|budget|decision)\b/.test(text)) score += 2;
  if (/\b\d+(?:\.\d+)?%?\b/.test(sentence)) score += 1;
  if (sentence.length >= 45 && sentence.length <= 240) score += 1;
  if (sentence.length < 20) score -= 2;
  return score;
}

export function analyzeLocally(text, { now = Date.now() } = {}) {
  const source = String(text ?? '').trim();
  const sentences = splitSentences(source);
  const ranked = sentences
    .map((sentence, index) => ({ sentence, index, score: scoreSentence(sentence, index, sentences.length) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, Math.min(4, sentences.length))
    .sort((a, b) => a.index - b.index);
  const selected = ranked.map(({ sentence }) => sentence);
  const keyPoints = selected.slice(0, 3);
  const decisions = sentences
    .filter((sentence) => /\b(?:decided|agreed|approved|decision|consensus)\b/i.test(sentence))
    .map(cleanFragment)
    .slice(0, 5);

  return {
    schemaVersion: 1,
    summary: selected.join(' ') || 'No readable note content was found.',
    keyPoints,
    decisions,
    actions: extractActionItems(source, { now }),
    analysis: {
      method: 'extractive',
      deterministic: true,
      sentenceCount: sentences.length,
    },
  };
}

export function formatResultText(result) {
  const lines = ['SUMMARY', result.summary, '', 'KEY POINTS'];
  lines.push(...(result.keyPoints.length ? result.keyPoints.map((point) => `- ${point}`) : ['- No additional key points.']));
  lines.push('', 'DECISIONS');
  lines.push(...(result.decisions.length ? result.decisions.map((decision) => `- ${decision}`) : ['- No explicit decisions recorded.']));
  lines.push('', 'ACTIONS');
  lines.push(...(result.actions.length
    ? result.actions.map((action) => `- [ ] ${action.task} | Owner: ${action.owner ?? 'Unassigned'} | Due: ${action.due ?? 'Not specified'}`)
    : ['- No explicit action items found.']));
  return lines.join('\n');
}

export function parseGeneratedText(text, { now = Date.now() } = {}) {
  const cleaned = String(text ?? '')
    .replace(/^\s*```(?:text|json|markdown)?\s*/i, '')
    .replace(/\s*```\s*$/, '')
    .trim();
  const headings = /^(SUMMARY|KEY POINTS|DECISIONS|ACTIONS)\s*:?\s*$/gim;
  const matches = [...cleaned.matchAll(headings)];
  if (!matches.length) {
    const fallback = analyzeLocally(cleaned, { now });
    return { ...fallback, analysis: { ...fallback.analysis, method: 'generated-unstructured' } };
  }

  const sections = {};
  for (let i = 0; i < matches.length; i += 1) {
    const start = matches[i].index + matches[i][0].length;
    const end = matches[i + 1]?.index ?? cleaned.length;
    sections[matches[i][1].toUpperCase()] = cleaned.slice(start, end).trim();
  }
  const bullets = (section) => String(section ?? '')
    .split(/\n+/)
    .map((line) => cleanFragment(line.replace(/^[-*]\s+/, '')))
    .filter(Boolean);
  const actionLines = bullets(sections.ACTIONS).filter((line) => !/^no explicit action items found\.?$/i.test(line));
  return {
    schemaVersion: 1,
    summary: String(sections.SUMMARY ?? '').replace(/\s+/g, ' ').trim() || 'No summary was returned.',
    keyPoints: bullets(sections['KEY POINTS']).filter((line) => !/^no additional key points\.?$/i.test(line)).slice(0, 8),
    decisions: bullets(sections.DECISIONS).filter((line) => !/^no explicit decisions recorded\.?$/i.test(line)).slice(0, 8),
    actions: actionLines
      .map((line) => extractActionItem(line.replace(/^\[ \]\s*/, ''), { now }))
      .filter(Boolean)
      .slice(0, 30),
    analysis: { method: 'generated-structured', deterministic: false },
  };
}
