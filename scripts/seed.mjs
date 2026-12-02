#!/usr/bin/env node
/**
 * Optional: fill the leaderboards with demo players so a walkthrough does not
 * open on an empty table.
 *
 *   npm run dev          # in one terminal
 *   npm run seed         # in another
 *
 * It plays real rounds through the real API, so every score is produced by the
 * server's own scoring. Nothing is written to the database directly.
 * Safe to skip entirely — the app works fine with an empty board.
 */

const BASE = process.argv[2] ?? 'http://localhost:3000';

const PLAYERS = [
  ['Priya Raman', 'sea', 0.95],
  ['Tom Whitlock', 'anz', 0.9],
  ['Siti Rahman', 'sea', 0.85],
  ['James Okafor', 'anz', 0.8],
  ['Mei Ling Tan', 'sea', 0.75],
  ['Aaron Fitzgerald', 'anz', 0.7],
  ['Nguyen Thi Hoa', 'sea', 0.6],
  ['Claire Donnelly', 'anz', 0.55],
  ['Ravi Shankar', 'sea', 0.45],
  ['Beth Harrow', 'anz', 0.35],
];

/** Good answers, in question-id order. Weaker players get fewer of them. */
const GOOD = {
  'w1-q1': 1, 'w1-q2': 2, 'w1-q3': 0, 'w1-q4': 1, 'w1-q5': 2,
  'w1-q6': 'manhattan', 'w1-q7': 'colombo',
  'w2-q1': 1, 'w2-q2': 2, 'w2-q3': 1, 'w2-q4': 1, 'w2-q5': 2,
  'w2-q6': 'nickel', 'w2-q7': 'kinaxis',
};
/** Rarer answers for the stronger players. */
const BETTER = { 'w1-q6': 'made4net', 'w1-q7': 'laem chabang', 'w2-q6': 'vanadium', 'w2-q7': 'logility' };

let ip = 0;
const nextIp = () => `10.9.${Math.floor(ip / 250)}.${(ip++ % 250) + 1}`;

async function call(path, body, hostIp) {
  const res = await fetch(BASE + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': hostIp },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

const meta = await (await fetch(BASE + '/api/meta')).json();
const week = meta.currentWeek;
console.log(`Seeding demo players into week ${week} at ${BASE}`);

for (const [name, marketId, skill] of PLAYERS) {
  const hostIp = nextIp();
  const start = await call('/api/run', { name, marketId, week, mode: 'scored' }, hostIp);
  if (start.status !== 200) {
    console.log(`  skip ${name}: ${start.body.error ?? start.status}`);
    continue;
  }
  let q = start.body.question;
  while (q) {
    const strong = Math.random() < skill;
    let answer;
    if (q.type === 'mc') {
      answer = strong ? GOOD[q.id] : (GOOD[q.id] + 1) % 4;
    } else {
      // Even a strong player rarely reaches for the rarest answer.
      answer = strong
        ? (skill > 0.8 && Math.random() < 0.35 ? BETTER[q.id] : GOOD[q.id])
        : 'not a real answer';
    }
    // Think first. The speed bonus is measured on the server from real elapsed
    // time, so the only way to produce a realistic spread of bonuses is to
    // actually wait — which is why seeding takes a couple of minutes.
    const think = q.type === 'mc'
      ? 0.4 + Math.random() * Math.random() * 13 * (1.3 - skill)
      : 1.5 + Math.random() * 6;
    await new Promise((r) => setTimeout(r, think * 1000));
    const res = await call('/api/run/answer', { runId: start.body.runId, token: start.body.token, answer }, hostIp);
    if (res.status !== 200) break;
    q = res.body.next;
    if (!q) console.log(`  ${name.padEnd(18)} ${marketId.padEnd(4)} ${String(res.body.totalScore).padStart(5)} pts`);
  }
}

console.log('Done. Open /leaderboard.');
