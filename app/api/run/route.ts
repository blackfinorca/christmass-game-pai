import { cleanName, fail, json, nameKeyFor, randomId } from '@/lib/api';
import { currentWeek, depthForScore, hasWeek, isValidMarket, questionsForWeek, toPublic, weekTitle } from '@/lib/content';
import { getStore } from '@/lib/db';
import type { Run } from '@/lib/db/types';
import { LIMITS, clientKey, rateLimit } from '@/lib/ratelimit';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const limit = rateLimit(clientKey(req, 'start'), LIMITS.startRun);
  if (!limit.ok) return fail('Too many rounds started. Try again shortly.', 429, { retryAfterSec: limit.retryAfterSec });

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return fail('Malformed request body.');
  }

  const name = cleanName(body.name);
  if (!name) return fail(`Enter a name between ${2} and ${24} characters.`);

  const marketId = typeof body.marketId === 'string' ? body.marketId : '';
  if (!isValidMarket(marketId)) return fail('Choose a market unit from the list.');

  const live = currentWeek();
  const requested = Number.isFinite(Number(body.week)) ? Number(body.week) : live;
  if (!hasWeek(requested)) return fail('That week has no questions yet.', 404);
  if (requested > live) return fail('That week has not opened yet.', 403);

  const questions = questionsForWeek(requested);
  const nameKey = nameKeyFor(name);
  const store = await getStore();

  // Scored only on the live week, and only once per name.
  const wantsPractice = body.mode === 'practice' || requested !== live;
  const mode: Run['mode'] = wantsPractice ? 'practice' : 'scored';

  if (mode === 'scored') {
    const existing = await store.findScoredRun(nameKey, requested);
    if (existing) {
      // An active run with no answers yet is not a played week, it is a start
      // that did not take: a double submit, a refresh before the first answer,
      // a retry. Refusing it would lock the player out of the week for good, so
      // hand the same run back and reset its clock. Anything with an answer on
      // it is a real attempt and is refused.
      if (existing.status === 'active' && existing.answers.length === 0) {
        existing.issuedAt = Date.now();
        await store.saveRun(existing);
        return json({
          runId: existing.id,
          token: existing.token,
          week: existing.week,
          weekTitle: weekTitle(existing.week),
          mode: existing.mode,
          total: questions.length,
          index: 0,
          score: 0,
          depth: depthForScore(0),
          question: toPublic(questions[0]),
          resumed: true,
        });
      }
      return fail('You have already played this week.', 409, {
        reason: 'already-played',
        week: requested,
      });
    }
  }

  const now = Date.now();
  const run: Run = {
    id: randomId(),
    token: randomId(),
    nameKey,
    displayName: name,
    marketId,
    week: requested,
    mode,
    status: 'active',
    score: 0,
    depth: 0,
    cursor: 0,
    issuedAt: now,
    createdAt: now,
    finishedAt: null,
    answers: [],
  };

  try {
    await store.createRun(run);
  } catch (err) {
    // The unique index is the real guard against a double submit racing the check above.
    if (String(err).includes('runs_one_scored_per_week')) {
      return fail('You have already played this week.', 409, { reason: 'already-played', week: requested });
    }
    throw err;
  }

  return json({
    runId: run.id,
    token: run.token,
    week: run.week,
    weekTitle: weekTitle(run.week),
    mode: run.mode,
    total: questions.length,
    index: 0,
    score: 0,
    depth: depthForScore(0),
    question: toPublic(questions[0]),
  });
}
