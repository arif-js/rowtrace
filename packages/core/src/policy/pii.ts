import type { PiiKind } from '../spec/schema.js';

export interface PiiMatch {
  kind: PiiKind;
  value: string;
  index: number;
}

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const CARD_RE = /(?<![\d.])\d(?:[ -]?\d){12,18}(?![\d])/g;
const PHONE_RE =
  /(?<![\w.])(?:\+\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?|\d{2,4}[\s.-])?\d{3,4}[\s.-]?\d{3,4}(?![\w])/g;

/** Luhn checksum used to tell real card numbers from other long digit runs. */
export function luhnValid(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (d < 0 || d > 9) return false;
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return digits.length >= 13 && sum % 10 === 0;
}

function overlaps(taken: [number, number][], start: number, end: number) {
  return taken.some(([s, e]) => start < e && end > s);
}

/** Finds PII in text. Order matters: cards first, then emails, then phones. */
export function detectPii(text: string, kinds: readonly PiiKind[]): PiiMatch[] {
  const found: PiiMatch[] = [];
  const taken: [number, number][] = [];
  const add = (kind: PiiKind, value: string, index: number) => {
    if (overlaps(taken, index, index + value.length)) return;
    taken.push([index, index + value.length]);
    found.push({ kind, value, index });
  };
  if (kinds.includes('credit_card')) {
    for (const m of text.matchAll(CARD_RE)) {
      if (luhnValid(m[0].replace(/[ -]/g, ''))) add('credit_card', m[0], m.index!);
    }
  }
  if (kinds.includes('email')) {
    for (const m of text.matchAll(EMAIL_RE)) add('email', m[0], m.index!);
  }
  if (kinds.includes('phone')) {
    for (const m of text.matchAll(PHONE_RE)) {
      const digits = m[0].replace(/\D/g, '');
      if (digits.length < 7 || digits.length > 15) continue;
      // Require some phone-like shape: a separator, a + prefix, parentheses or 10+ digits.
      if (!/[\s.()+-]/.test(m[0]) && digits.length < 10) continue;
      add('phone', m[0], m.index!);
    }
  }
  return found.sort((a, b) => a.index - b.index);
}

const TOKEN_NAMES: Record<PiiKind, string> = {
  email: 'EMAIL',
  phone: 'PHONE',
  credit_card: 'CARD',
};

/**
 * Replaces PII with stable tokens like [EMAIL_1]. The same value gets the same token within
 * one text. Returns the masked text and the number of replacements.
 */
export function maskPii(
  text: string,
  kinds: readonly PiiKind[],
): { text: string; count: number; byKind: Record<string, number> } {
  const matches = detectPii(text, kinds);
  if (matches.length === 0) return { text, count: 0, byKind: {} };
  const tokens = new Map<string, string>();
  const counters: Record<string, number> = {};
  const byKind: Record<string, number> = {};
  let out = '';
  let last = 0;
  for (const m of matches) {
    const key = `${m.kind}:${m.value}`;
    let token = tokens.get(key);
    if (!token) {
      counters[m.kind] = (counters[m.kind] ?? 0) + 1;
      token = `[${TOKEN_NAMES[m.kind]}_${counters[m.kind]}]`;
      tokens.set(key, token);
    }
    byKind[m.kind] = (byKind[m.kind] ?? 0) + 1;
    out += text.slice(last, m.index) + token;
    last = m.index + m.value.length;
  }
  out += text.slice(last);
  return { text: out, count: matches.length, byKind };
}
