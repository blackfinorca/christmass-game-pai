/**
 * Fuzzy matching for deep dive answers.
 *
 * A player typing "manhatten assoc" or "s/4 hana" should be credited. A player
 * typing "SAP" when the answer list contains "SAP EWM" should also be credited,
 * which is why aliases carry the short forms explicitly.
 *
 * The pipeline is: normalise -> exact -> alias -> token containment -> edit
 * distance under a length-scaled threshold. Everything is deterministic and runs
 * server side only.
 */

import type { AcceptedAnswer, Rarity } from './types';

const NOISE_WORDS = new Set([
  'the', 'a', 'an', 'of', 'and', 'inc', 'inc.', 'ltd', 'ltd.', 'llc', 'plc',
  'corp', 'corporation', 'company', 'co', 'group', 'solutions', 'software',
  'systems', 'technologies', 'technology', 'port', 'of', 'international',
]);

/** Lowercase, strip accents and punctuation, collapse whitespace. */
export function normalise(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s/+-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Normalise further for comparison: drop separators and noise words. */
function canonical(input: string): string {
  const base = normalise(input).replace(/[/+-]/g, ' ').replace(/\s+/g, ' ').trim();
  const kept = base.split(' ').filter((w) => w && !NOISE_WORDS.has(w));
  return (kept.length ? kept : base.split(' ')).join(' ');
}

function tokens(input: string): string[] {
  return canonical(input).split(' ').filter(Boolean);
}

/** Levenshtein distance, early-exit above `max`. */
export function editDistance(a: string, b: string, max = 99): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    let rowMin = curr[0];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      if (curr[j] < rowMin) rowMin = curr[j];
    }
    if (rowMin > max) return max + 1;
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

/** Allowed typos scale with length: 0 for very short strings, up to 3 for long ones. */
function threshold(len: number): number {
  if (len <= 3) return 0;
  if (len <= 6) return 1;
  if (len <= 12) return 2;
  return 3;
}

export interface FuzzyMatch {
  answer: string;
  rarity: Rarity;
  via: 'exact' | 'alias' | 'token' | 'typo';
}

/**
 * Match a free text guess against the accepted answers for a deep dive question.
 * Returns the best match or null. Earlier strategies win, so an exact hit on a
 * common answer beats a typo-distance hit on a gem.
 */
export function matchAnswer(guess: string, accepted: AcceptedAnswer[]): FuzzyMatch | null {
  const g = canonical(guess);
  if (!g || g.length < 2) return null;
  const gTokens = tokens(guess);

  // Build the candidate surface for each accepted answer: the answer plus aliases.
  const candidates = accepted.map((a) => ({
    entry: a,
    surfaces: [a.answer, ...(a.aliases ?? [])].map(canonical).filter(Boolean),
  }));

  // 1. Exact on the canonical answer.
  for (const c of candidates) {
    if (canonical(c.entry.answer) === g) {
      return { answer: c.entry.answer, rarity: c.entry.rarity, via: 'exact' };
    }
  }

  // 2. Exact on any alias.
  for (const c of candidates) {
    if (c.surfaces.includes(g)) {
      return { answer: c.entry.answer, rarity: c.entry.rarity, via: 'alias' };
    }
  }

  // 3. Token containment, both directions. "manhattan" matches "manhattan associates",
  //    and "port of rotterdam" matches "rotterdam". Requires the shorter side to be a
  //    full subsequence of the longer one and at least one token of 4+ characters to
  //    avoid single-letter noise matching everything.
  let best: { entry: AcceptedAnswer; score: number } | null = null;
  for (const c of candidates) {
    for (const s of c.surfaces) {
      const sTokens = s.split(' ').filter(Boolean);
      const [short, long] = gTokens.length <= sTokens.length ? [gTokens, sTokens] : [sTokens, gTokens];
      if (!short.length) continue;
      const allPresent = short.every((t) => long.includes(t));
      const substantive = short.some((t) => t.length >= 4) || short.join('').length >= 4;
      if (allPresent && substantive) {
        const score = short.join('').length / Math.max(1, long.join('').length);
        if (!best || score > best.score) best = { entry: c.entry, score };
      }
    }
  }
  if (best) return { answer: best.entry.answer, rarity: best.entry.rarity, via: 'token' };

  // 4. Edit distance against every surface.
  let typo: { entry: AcceptedAnswer; dist: number } | null = null;
  for (const c of candidates) {
    for (const s of c.surfaces) {
      const max = threshold(Math.max(g.length, s.length));
      if (max === 0) continue;
      const d = editDistance(g, s, max);
      if (d <= max && (!typo || d < typo.dist)) typo = { entry: c.entry, dist: d };
    }
  }
  if (typo) return { answer: typo.entry.answer, rarity: typo.entry.rarity, via: 'typo' };

  return null;
}
