/**
 * Content loading. Everything a week needs comes from /content/questions.json,
 * /config/markets.json and /config/tiers.json. Adding a week is a content edit.
 *
 * The bank is imported, not read from disk at request time, so it is bundled
 * into the serverless function and works on Vercel's read-only filesystem.
 */

import bank from '@/content/questions.json';
import marketsConfig from '@/config/markets.json';
import tiersConfig from '@/config/tiers.json';
import type {
  DeepQuestion,
  Market,
  McQuestion,
  PublicQuestion,
  QuestionBank,
  Question,
  Rarity,
  Tier,
} from './types';
import { DEEP_TIME_LIMIT_SEC, MC_TIME_LIMIT_SEC } from './scoring';
import { weekNumberAt } from './week';

const QUESTIONS = bank as unknown as QuestionBank;

export const SEASON_START_SGT = QUESTIONS.seasonStartSgt;

export const MARKETS: Market[] = (marketsConfig.markets as Market[]).filter((m) => m.active);
export const ALL_MARKETS: Market[] = marketsConfig.markets as Market[];
export const MIN_ACTIVE_PLAYERS = marketsConfig.minActivePlayersForRanking ?? 1;

export const TIERS: Tier[] = tiersConfig.tiers as Tier[];
export const METRES_PER_POINT: number = tiersConfig.metresPerPoint;
export const SEABED_DEPTH: number = tiersConfig.seabedDepth;

export function marketName(id: string): string {
  return ALL_MARKETS.find((m) => m.id === id)?.name ?? id;
}

export function isValidMarket(id: string): boolean {
  return MARKETS.some((m) => m.id === id);
}

/** Depth in metres for a given score. The descent sim settles here. */
export function depthForScore(score: number): number {
  return Math.min(SEABED_DEPTH, Math.max(0, score * METRES_PER_POINT));
}

export function tierAtDepth(depth: number): Tier {
  let current = TIERS[0];
  for (const t of TIERS) if (depth >= t.depth) current = t;
  return current;
}

/** Week numbers that have questions, ascending. */
export function availableWeeks(): number[] {
  return [...new Set(QUESTIONS.questions.map((q) => q.week))].sort((a, b) => a - b);
}

export function currentWeek(nowMs: number = Date.now()): number {
  const forced = process.env.DEEP_TIER_FORCE_WEEK;
  if (forced && Number.isFinite(Number(forced))) return Number(forced);
  const weeks = availableWeeks();
  const live = weekNumberAt(SEASON_START_SGT, nowMs);
  const max = weeks.length ? weeks[weeks.length - 1] : 1;
  // Past the end of the bank we hold on the last authored week rather than
  // serving an empty round.
  return Math.min(live, max);
}

export function weekTitle(week: number): string {
  return QUESTIONS.weekTitles[String(week)] ?? `Week ${week}`;
}

/** Full questions, answers included. Server side only. Ordered MC first, then deep dives. */
export function questionsForWeek(week: number): Question[] {
  const all = QUESTIONS.questions.filter((q) => q.week === week);
  const mc = all.filter((q): q is McQuestion => q.type === 'mc');
  const deep = all.filter((q): q is DeepQuestion => q.type === 'deep');
  return [...mc, ...deep];
}

export function hasWeek(week: number): boolean {
  return questionsForWeek(week).length > 0;
}

function rarityCounts(q: DeepQuestion): Record<Rarity, number> {
  const counts: Record<Rarity, number> = { common: 0, uncommon: 0, rare: 0, gem: 0 };
  for (const a of q.acceptedAnswers) counts[a.rarity] += 1;
  return counts;
}

/**
 * Strip every answer before a question goes over the wire. This is the only
 * function allowed to produce a question for the browser.
 */
export function toPublic(q: Question): PublicQuestion {
  if (q.type === 'mc') {
    return {
      id: q.id,
      type: 'mc',
      category: q.category,
      difficulty: q.difficulty,
      question: q.question,
      options: q.options,
      timeLimitSec: MC_TIME_LIMIT_SEC,
    };
  }
  return {
    id: q.id,
    type: 'deep',
    category: q.category,
    difficulty: q.difficulty,
    question: q.question,
    prompt: q.prompt,
    timeLimitSec: DEEP_TIME_LIMIT_SEC,
    rarityCounts: rarityCounts(q),
  };
}

/** Human-readable correct answer for the reveal, after submission only. */
export function revealAnswer(q: Question): string {
  if (q.type === 'mc') return q.options[q.answerIndex];
  const byRarity = (r: Rarity) => q.acceptedAnswers.filter((a) => a.rarity === r).map((a) => a.answer);
  const examples = [...byRarity('common'), ...byRarity('uncommon')].slice(0, 3);
  return examples.length
    ? `${q.acceptedAnswers.length} answers accepted, for example ${examples.join(', ')}`
    : `${q.acceptedAnswers.length} answers accepted`;
}
