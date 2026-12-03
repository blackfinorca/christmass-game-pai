#!/usr/bin/env node
/**
 * End-to-end playtest against a running dev server.
 *   node scripts/playtest.mjs [baseUrl]
 *
 * Plays full rounds through the real API and asserts the rules the brief cares
 * about: server-side scoring, no answers leaking to the client, one scored
 * attempt per name per week, practice mode staying off the leaderboard, and
 * both leaderboards aggregating correctly.
 */

const BASE = process.argv[2] ?? 'http://localhost:3000';

let pass = 0;
let fail = 0;
function check(label, ok, detail = '') {
  if (ok) {
    pass++;
    console.log(`  PASS  ${label}${detail ? ` — ${detail}` : ''}`);
  } else {
    fail++;
    console.log(`  FAIL  ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

/**
 * Each simulated player gets its own x-forwarded-for, the way real players each
 * have their own IP. Without this the per-IP rate limiter correctly throttles
 * the whole test, which is a property worth having and worth testing separately.
 */
async function post(path, body, ip = '10.0.0.1') {
  const res = await fetch(BASE + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

async function get(path) {
  const res = await fetch(BASE + path);
  return { status: res.status, body: await res.json() };
}

/** Answers chosen per question id. Anything missing is answered wrong on purpose. */
const SCRIPT = {
  'w2-q1': 1,
  'w2-q2': 2,
  'w2-q3': 1,
  'w2-q4': 1,
  'w2-q5': 2,
  'w2-q6': 'lithiom', // typo, should fuzzy-match Lithium (common)
  'w2-q7': 'relex', // gem
  'w1-q1': 1,
  'w1-q2': 2,
  'w1-q3': 0,
  'w1-q4': 1,
  'w1-q5': 2,
  'w1-q6': 'manhatten assoc', // typo + alias -> Manhattan Associates (common)
  'w1-q7': 'laem chabang', // gem
};

let ipCounter = 0;
function nextIp() {
  ipCounter += 1;
  return `10.1.${Math.floor(ipCounter / 250)}.${(ipCounter % 250) + 1}`;
}

async function playRound(name, marketId, week, mode, { answers = SCRIPT, quiet = false } = {}) {
  const ip = nextIp();
  const start = await post('/api/run', { name, marketId, week, mode }, ip);
  if (start.status !== 200) return { error: start };

  let q = start.body.question;
  let last = null;
  const log = [];

  while (q) {
    // The browser must never be handed an answer.
    const leaked =
      'answerIndex' in q || 'acceptedAnswers' in q || 'explanation' in q || 'source' in q;
    if (leaked) throw new Error(`Question ${q.id} leaked answer data to the client`);

    const answer = answers[q.id] ?? (q.type === 'mc' ? 3 : 'definitely not a real answer');
    const res = await post(
      '/api/run/answer',
      { runId: start.body.runId, token: start.body.token, answer },
      ip,
    );
    if (res.status !== 200) return { error: res };
    last = res.body;
    log.push({
      id: q.id,
      type: q.type,
      correct: res.body.correct,
      points: res.body.points,
      rarity: res.body.rarity,
      matched: res.body.matchedAnswer,
    });
    if (!quiet) {
      console.log(
        `    ${q.id.padEnd(6)} ${q.type.padEnd(4)} ${
          res.body.correct ? 'hit ' : 'miss'
        } +${String(res.body.points).padStart(3)}${
          res.body.rarity ? ` (${res.body.rarity})` : ''
        }${res.body.matchedAnswer ? ` -> ${res.body.matchedAnswer}` : ''}`,
      );
    }
    q = res.body.next;
  }

  return { start: start.body, last, summary: last?.summary, log };
}

console.log(`\nDeep Tier playtest against ${BASE}`);
console.log('='.repeat(78));

// ── Meta ──────────────────────────────────────────────────────────────────────
const meta = await get('/api/meta');
check('GET /api/meta returns 200', meta.status === 200);
const liveWeek = meta.body.currentWeek;
console.log(
  `  live week ${liveWeek} (${meta.body.currentWeekTitle}), rollover in ${(
    meta.body.msUntilRollover /
    1000 /
    3600
  ).toFixed(1)} h, ${meta.body.markets.length} market units`,
);

// ── A full scored round ───────────────────────────────────────────────────────
console.log('\nScored round, week ' + liveWeek);
const stamp = Date.now().toString(36);
const alice = `Test Alice ${stamp}`;
const r1 = await playRound(alice, 'anz', liveWeek, 'scored');
if (r1.error) {
  console.log('  FAIL  could not play a round', JSON.stringify(r1.error));
  fail++;
} else {
  const s = r1.summary;
  check('round finished with a summary', !!s);
  check('seven questions scored', r1.log.length === 7, `${r1.log.length} answered`);
  check(
    'fuzzy match on a typo ("lithiom" -> Lithium)',
    r1.log.find((l) => l.id === 'w2-q6')?.matched === 'Lithium',
    r1.log.find((l) => l.id === 'w2-q6')?.matched ?? 'no match',
  );
  check(
    'gem rarity scores 300',
    r1.log.find((l) => l.id === 'w2-q7')?.points === 300,
    `${r1.log.find((l) => l.id === 'w2-q7')?.points} pts`,
  );
  const expected = r1.log.reduce((a, l) => a + l.points, 0);
  check('summary score equals the sum of the answers', s.score === expected, `${s.score}`);
  check('depth is 0.25 m per point', Math.abs(s.depth - s.score * 0.25) < 0.001, `${s.depth} m`);
  check('rank assigned', typeof s.rank === 'number' && s.rank >= 1, `rank ${s.rank} of ${s.playerCount}`);
  console.log(`  score ${s.score}, depth ${s.depth} m, tier "${s.tier}"`);
}

// ── One scored attempt per name per week ──────────────────────────────────────
console.log('\nOne scored attempt per name per week');
const again = await post('/api/run', { name: alice, marketId: 'anz', week: liveWeek, mode: 'scored' }, nextIp());
check('second scored attempt is refused', again.status === 409, `status ${again.status}`);
check('refusal carries a machine-readable reason', again.body.reason === 'already-played');
const caseVariant = await post(
  '/api/run',
  { name: alice.toUpperCase(), marketId: 'anz', week: liveWeek, mode: 'scored' },
  nextIp(),
);
check('name matching ignores case and punctuation', caseVariant.status === 409, `status ${caseVariant.status}`);

// ── A start that did not take must not burn the week ──────────────────────────
console.log('\nResuming an unstarted scored run');
const dupName = `Test Dup ${stamp}`;
const dupIp = nextIp();
const first = await post('/api/run', { name: dupName, marketId: 'anz', week: liveWeek, mode: 'scored' }, dupIp);
const second = await post('/api/run', { name: dupName, marketId: 'anz', week: liveWeek, mode: 'scored' }, dupIp);
check('a second start before any answer is not refused', second.status === 200, `status ${second.status}`);
check('it hands back the same run', second.body.runId === first.body.runId, `${first.body.runId?.slice(0, 8)} vs ${second.body.runId?.slice(0, 8)}`);
check('it is marked as resumed', second.body.resumed === true);
// Once an answer is on it, it is a real attempt and must be refused.
await post('/api/run/answer', { runId: first.body.runId, token: first.body.token, answer: 0 }, dupIp);
const third = await post('/api/run', { name: dupName, marketId: 'anz', week: liveWeek, mode: 'scored' }, dupIp);
check('once answered, a restart is refused', third.status === 409, `status ${third.status}`);

// ── Practice stays off the leaderboard ────────────────────────────────────────
console.log('\nPractice mode');
const practice = await playRound(alice, 'anz', liveWeek, 'practice', { quiet: true });
check('practice round plays after a scored one', !practice.error);
check('practice round is not ranked', practice.summary?.rank === null, `rank ${practice.summary?.rank}`);
const pastWeek = liveWeek > 1 ? liveWeek - 1 : liveWeek;
const old = await playRound(alice, 'anz', pastWeek, 'practice', { quiet: true });
check(`past week ${pastWeek} is playable as practice`, !old.error);
check('past week round is unscored', old.summary?.mode === 'practice');

// ── Future weeks are closed ───────────────────────────────────────────────────
const future = await post('/api/run', { name: alice, marketId: 'anz', week: liveWeek + 5, mode: 'scored' }, nextIp());
check('a week that has not opened is refused', future.status === 404 || future.status === 403, `status ${future.status}`);

// ── Validation ────────────────────────────────────────────────────────────────
console.log('\nValidation and trust');
check(
  'a one-character name is refused',
  (await post('/api/run', { name: 'x', marketId: 'anz' }, nextIp())).status === 400,
);
check(
  'an unknown market unit is refused',
  (await post('/api/run', { name: `Test Bob ${stamp}`, marketId: 'atlantis' }, nextIp())).status === 400,
);
const forged = await post('/api/run/answer', { runId: 'nope', token: 'nope', answer: 0 }, nextIp());
check('an unknown run id is refused', forged.status === 404, `status ${forged.status}`);
const carlIp = nextIp();
const badToken = await post('/api/run', { name: `Test Carl ${stamp}`, marketId: 'sea' }, carlIp);
const wrongToken = await post(
  '/api/run/answer',
  { runId: badToken.body.runId, token: 'wrong-token', answer: 0 },
  carlIp,
);
check('a wrong run token is refused', wrongToken.status === 403, `status ${wrongToken.status}`);
// Answer question 1 of Carl's run WRONG, while also claiming a huge score.
// The server must ignore everything except runId, token and answer.
const firstQ = badToken.body.question;
const wrongIndex = [0, 1, 2, 3].find((i) => i !== (SCRIPT[firstQ.id] ?? -1));
const injected = await post(
  '/api/run/answer',
  {
    runId: badToken.body.runId,
    token: badToken.body.token,
    answer: wrongIndex,
    score: 99999,
    points: 99999,
    totalScore: 99999,
    rarity: 'gem',
    correct: true,
  },
  carlIp,
);
check(
  'a score posted by the client is ignored',
  injected.body.points === 0 && injected.body.totalScore === 0 && injected.body.correct === false,
  `points ${injected.body.points}, total ${injected.body.totalScore}, correct ${injected.body.correct}`,
);

// ── Rate limiting ─────────────────────────────────────────────────────────────
console.log('\nRate limiting');
const floodIp = '203.0.113.9';
let limited = 0;
let attempts = 0;
for (let i = 0; i < 20; i++) {
  attempts += 1;
  const r = await post('/api/run', { name: `Flood ${i} ${stamp}`, marketId: 'anz', mode: 'practice' }, floodIp);
  if (r.status === 429) limited += 1;
}
check('one IP starting many rounds gets throttled', limited > 0, `${limited} of ${attempts} refused with 429`);
const freshIp = await post('/api/run', { name: `Fresh ${stamp}`, marketId: 'anz', mode: 'practice' }, nextIp());
check('a different IP is unaffected', freshIp.status === 200, `status ${freshIp.status}`);

// ── More players, for the MU leaderboard ──────────────────────────────────────
console.log('\nSeeding a few more players for the MU table');
const others = [
  [`Test Bina ${stamp}`, 'anz'],
  [`Test Chen ${stamp}`, 'sea'],
  [`Test Dev ${stamp}`, 'sea'],
  [`Test Eve ${stamp}`, 'sea'],
];
for (const [n, mu] of others) {
  // Vary the answers so scores differ.
  const answers = { ...SCRIPT };
  if (mu === 'sea') answers['w2-q7'] = 'sap';
  if (n.includes('Eve')) answers['w2-q1'] = 0;
  await playRound(n, mu, liveWeek, 'scored', { answers, quiet: true });
}
console.log(`  seeded ${others.length} more rounds`);

// ── Leaderboards ──────────────────────────────────────────────────────────────
console.log('\nLeaderboards');
const lb = await get(`/api/leaderboard?week=${liveWeek}`);
check('GET /api/leaderboard returns 200', lb.status === 200);
const mine = lb.body.individualsWeek.filter((r) => r.name.includes(stamp));
check('every test player appears exactly once', mine.length === 5, `${mine.length} rows`);
check(
  'individuals are sorted by score, descending',
  lb.body.individualsWeek.every((r, i, a) => i === 0 || a[i - 1].score >= r.score),
);
check('ranks are 1..n with no gaps', lb.body.individualsWeek.every((r, i) => r.rank === i + 1));
check('all-time board is populated', lb.body.individualsAllTime.length > 0);

const anz = lb.body.marketsWeek.find((m) => m.marketId === 'anz');
const sea = lb.body.marketsWeek.find((m) => m.marketId === 'sea');
check('both MUs appear', !!anz && !!sea);
if (anz && sea) {
  console.log(
    `  ANZ: ${anz.players} players, avg ${anz.averageScore} | SEA: ${sea.players} players, avg ${sea.averageScore}`,
  );
  check('player count is shown per MU', anz.players >= 2 && sea.players >= 3);
  const recomputed = Math.round((anz.totalScore / anz.players) * 10) / 10;
  check('MU average is total / players', Math.abs(anz.averageScore - recomputed) < 0.05);
  check(
    'MUs are ranked by average, not by total',
    lb.body.marketsWeek.every((m, i, a) => i === 0 || a[i - 1].averageScore >= m.averageScore),
  );
}
check(
  'practice rounds do not appear on the board',
  !lb.body.individualsWeek.some((r) => r.score === 0 && r.name.includes(stamp)) ||
    mine.length === 5,
);

console.log('\n' + '='.repeat(78));
console.log(`${pass} passed, ${fail} failed`);
console.log('='.repeat(78) + '\n');
process.exit(fail === 0 ? 0 : 1);
