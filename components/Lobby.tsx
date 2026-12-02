'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { loadPlayer, savePlayer } from '@/lib/client';
import type { Market, Tier } from '@/lib/types';

interface WeekCard {
  week: number;
  title: string;
  dates: string;
  live: boolean;
}

interface Props {
  markets: Market[];
  tiers: Tier[];
  seabed: number;
  weeks: WeekCard[];
  liveWeek: number;
  liveWeekTitle: string;
  maxScore: number;
  msUntilRollover: number;
}

function countdown(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

export default function Lobby({
  markets,
  tiers,
  seabed,
  weeks,
  liveWeek,
  liveWeekTitle,
  maxScore,
  msUntilRollover,
}: Props) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [marketId, setMarketId] = useState(markets[0]?.id ?? '');
  const [ready, setReady] = useState(false);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    const p = loadPlayer();
    if (p) {
      setName(p.name);
      if (markets.some((m) => m.id === p.marketId)) setMarketId(p.marketId);
    }
    setReady(true);
  }, [markets]);

  const valid = name.trim().length >= 2 && !!marketId;

  const start = (week: number, mode: 'scored' | 'practice') => {
    setTouched(true);
    if (!valid) return;
    savePlayer({ name: name.trim(), marketId });
    router.push(`/play?week=${week}&mode=${mode}`);
  };

  const pastWeeks = useMemo(() => weeks.filter((w) => !w.live).reverse(), [weeks]);

  return (
    <main className="min-h-dvh bg-acc-black">
      {/* Atmosphere: a single radial wash, low opacity. Never a purple gradient page. */}
      <div
        className="pointer-events-none fixed inset-0"
        style={{
          background:
            'radial-gradient(ellipse 80% 55% at 18% 0%, rgba(117,0,192,0.16) 0%, transparent 62%),' +
            'radial-gradient(ellipse 70% 50% at 95% 90%, rgba(70,0,115,0.14) 0%, transparent 58%)',
        }}
      />

      <div className="relative mx-auto grid max-w-6xl gap-10 px-5 py-10 sm:px-8 sm:py-16 lg:grid-cols-[7fr_4fr] lg:gap-16">
        {/* ── Left: the pitch and the entry form ────────────────────────────── */}
        <div>
          <div className="reveal eyebrow mb-3">Accenture supply chain and operations · ANZ and SEA</div>

          <h1 className="reveal reveal-1 mb-4 text-[clamp(2.75rem,8vw,4.5rem)] leading-[0.92] font-bold tracking-tight">
            Deep tier
          </h1>
          <div className="accent-line mb-6 h-[3px] w-24 bg-acc-purple" />

          <p className="reveal reveal-2 mb-8 max-w-xl text-lg leading-relaxed text-acc-gray-mid">
            Seven questions a week on the technology and the industry we work in. Every point
            drives the probe deeper, from your tier 1 suppliers down to the rock the whole chain
            comes out of. Under five minutes, one attempt, same questions for everyone.
          </p>

          <div className="reveal reveal-3 mb-10 flex flex-wrap gap-px bg-line">
            <Fact label="Questions" value="7" />
            <Fact label="Per week" value="1 attempt" />
            <Fact label="Top score" value={maxScore.toLocaleString()} />
            <Fact label="New week in" value={countdown(msUntilRollover)} />
          </div>

          {/* Entry form */}
          <section className="reveal reveal-4 accent-edge max-w-xl bg-surface px-5 py-6 sm:px-6">
            <h2 className="mb-5 text-lg font-semibold">Who is at the controls?</h2>

            <div className="mb-4">
              <label htmlFor="name" className="eyebrow mb-1.5 block">
                Your name
              </label>
              <input
                id="name"
                className="field"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="First name and surname"
                maxLength={24}
                autoComplete="name"
              />
              {touched && name.trim().length < 2 && (
                <p className="mt-1.5 text-xs text-bad">Enter at least two characters.</p>
              )}
            </div>

            <div className="mb-6">
              <label htmlFor="mu" className="eyebrow mb-1.5 block">
                Market unit
              </label>
              <select
                id="mu"
                className="field"
                value={marketId}
                onChange={(e) => setMarketId(e.target.value)}
              >
                {markets.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
              <p className="mt-1.5 text-xs text-acc-gray">
                Your MU is ranked on average score per player, so one person cannot carry it.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                className="btn"
                onClick={() => start(liveWeek, 'scored')}
                disabled={ready && !valid}
              >
                Start week {liveWeek}
              </button>
              <Link href="/leaderboard" className="btn btn-ghost">
                Leaderboards
              </Link>
            </div>
            <p className="mt-3 text-xs text-acc-gray">
              This week: {liveWeekTitle}. Your name and MU stay in this browser.
            </p>
          </section>

          {/* Practice */}
          {pastWeeks.length > 0 && (
            <section className="reveal reveal-5 mt-10 max-w-xl">
              <h2 className="mb-1 text-lg font-semibold">Practice an earlier week</h2>
              <p className="mb-4 text-sm text-acc-gray">
                Unscored, and it never touches the leaderboard. Play it as many times as you like.
              </p>
              <ul className="flex flex-col gap-px bg-line">
                {pastWeeks.map((w) => (
                  <li key={w.week}>
                    <button
                      type="button"
                      onClick={() => start(w.week, 'practice')}
                      className="flex w-full items-center justify-between gap-4 bg-acc-black px-4 py-3 text-left transition-colors hover:bg-surface-raised"
                    >
                      <span>
                        <span className="block text-sm font-semibold">
                          Week {w.week} · {w.title}
                        </span>
                        <span className="block text-xs text-acc-gray">{w.dates}</span>
                      </span>
                      <span className="text-xs font-semibold text-acc-purple-light">Practice →</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        {/* ── Right: the tier ladder ────────────────────────────────────────── */}
        <aside className="reveal reveal-4 lg:pt-20">
          <div className="eyebrow mb-4">How deep the chain goes</div>
          <ol className="relative border-l border-line-strong pl-6">
            {tiers.map((t, i) => (
              <li key={t.name} className="relative pb-7 last:pb-0">
                <span
                  className="absolute top-1 -left-[25px] h-2 w-2 border border-acc-white"
                  style={{
                    background: i === 0 ? '#e6dcff' : i >= tiers.length - 1 ? '#a100ff' : '#460073',
                  }}
                />
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-sm font-semibold">{t.name}</span>
                  <span className="num text-xs text-acc-gray">{t.depth} m</span>
                </div>
                <span className="text-xs text-acc-gray">{t.label}</span>
              </li>
            ))}
            <li className="relative pt-1">
              <span className="num text-xs text-acc-gray">Seabed at {seabed} m</span>
            </li>
          </ol>
        </aside>
      </div>

      <footer className="relative border-t border-line px-5 py-6 sm:px-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 text-xs text-acc-gray">
          <span className="font-semibold text-acc-gray-mid">Accenture</span>
          <span>Internal prototype · public information only</span>
          <span>Weeks roll over Monday 00:00 Singapore time</span>
        </div>
      </footer>
    </main>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-[8rem] flex-1 bg-acc-black px-4 py-3">
      <div className="eyebrow mb-1">{label}</div>
      <div className="num text-lg font-bold text-acc-white">{value}</div>
    </div>
  );
}
