import { NextResponse } from 'next/server';
import { normalise } from './fuzzy';

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { 'cache-control': 'no-store' } });
}

export function fail(message: string, status = 400, extra: Record<string, unknown> = {}) {
  return json({ error: message, ...extra }, status);
}

export const NAME_MIN = 2;
export const NAME_MAX = 24;

/** Trim, collapse whitespace, strip control characters. Returns null if unusable. */
export function cleanName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const name = raw
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, NAME_MAX);
  if (name.length < NAME_MIN) return null;
  return name;
}

/** Case- and punctuation-insensitive identity for "one attempt per name per week". */
export function nameKeyFor(name: string): string {
  return normalise(name).replace(/\s+/g, '');
}

export function randomId(bytes = 16): string {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}
