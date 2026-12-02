'use client';

import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, loadPlayer } from '@/lib/client';

interface Individual {
  rank: number;
  name: string;
  marketId: string;
  marketName: string;
  score: number;
  depth: number;
  week: number;
}

interface MarketRow {
  rank: number;
  marketId: string;
  marketName: string;
  players: number;
  averageScore: number;
  totalScore: number;
}

interface Payload {
  week: number;
  individualsWeek: Individual[];
  individualsAllTime: Individual[];
  marketsWeek: MarketRow[];
  marketsAllTime: MarketRow[];
  updatedAt: number;
}

const POLL_MS = 10_000;

export default function Leaderboards({
  weeks,
  liveWeek,
}: {
  weeks: { week: number; title: string; dates: string }[];
  liveWeek: number;
}) {
  const params = useSearchParams();
  const initial = Number(params.get('week'));
  const [week, setWeek] = useState(Number.isFinite(initial) && initial > 0 ? initial : liveWeek);
  const [scope, setScope] = useState<'week' | 'all'>('week');
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [age, setAge] = useState(0);
  const me = useRef<string | null>(null);

  useEffect(() => {
    me.current = loadPlayer()?.name ?? null;
  }, []);

  const load = useCallback(async () => {
    try {
      const d = await api<Payload>(`/api/leaderboard?week=${week}`);
      setData(d);
      setError(null);
      setAge(0);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [week]);

  useEffect(() => {
    void load();
    const poll = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, POLL_MS);
    const ageTick = window.setInterval(() => setAge((a) => a + 1), 1000);
    return () => {
      window.clearInterval(poll);
      window.clearInterval(ageTick);
    };
  }, [load]);

  const individuals = scope === 'week' ? data?.individualsWeek : data?.individualsAllTime;
  const markets = scope === 'week' ? data?.marketsWeek : data?.marketsAllTime;

  return (
    <div>
      {/* Controls */}
      <div className="reveal reveal-2 mb-8 flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap gap-6">
          <div>
            <label htmlFor="week" className="eyebrow mb-1.5 block">
              Week
            </label>
            <select
              id="week"
              className="field w-auto min-w-[14rem]"
              value={week}
              onChange={(e) => setWeek(Number(e.target.value))}
            >
              {weeks.map((w) => (
                <option key={w.week} value={w.week}>
                  Week {w.week} · {w.dates}
                  {w.week === liveWeek ? ' · live' : ''}
                </option>
              ))}
            </select>
          </div>
          <div>
            <span className="eyebrow mb-1.5 block">Range</span>
            <div className="flex gap-px bg-line">
              {(['week', 'all'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setScope(s)}
                  className={`px-4 py-2.5 text-sm font-semibold transition-colors ${
                    scope === s
                      ? 'bg-acc-purple text-acc-white'
                      : 'bg-surface-raised text-acc-gray-mid hover:text-acc-white'
                  }`}
                >
                  {s === 'week' ? 'This week' : 'All time'}
                </button>
              ))}
            </div>
          </div>
        </div>
        <p className="num text-xs text-acc-gray">
          {error ? (
            <span className="text-bad">{error}</span>
          ) : data ? (
            `Updated ${age}s ago · refreshes every ${POLL_MS / 1000}s`
          ) : (
            'Reading the logs…'
          )}
        </p>
      </div>

      <div className="grid gap-10 lg:grid-cols-[7fr_5fr] lg:gap-12">
        {/* Individuals */}
        <section className="reveal reveal-3">
          <h2 className="mb-1 text-lg font-semibold">Individuals</h2>
          <p className="mb-4 text-sm text-acc-gray">
            {scope === 'week'
              ? `Best scored round in week ${week}.`
              : 'Best single round anyone has logged, any week.'}
          </p>
          {individuals && individuals.length > 0 ? (
            <div className="overflow-x-auto border-l-[3px] border-acc-purple">
              <table className="lb-table">
                <thead>
                  <tr>
                    <th className="w-10">#</th>
                    <th>Name</th>
                    <th>MU</th>
                    {scope === 'all' && <th className="w-16">Week</th>}
                    <th className="w-24 text-right">Depth</th>
                    <th className="w-20 text-right">Score</th>
                  </tr>
                </thead>
                <tbody>
                  {individuals.map((r) => (
                    <tr key={`${r.name}-${r.week}-${r.rank}`} data-me={r.name === me.current}>
                      <td className="num text-acc-gray">{r.rank}</td>
                      <td className="font-medium">{r.name}</td>
                      <td className="text-acc-gray-mid">{r.marketName}</td>
                      {scope === 'all' && <td className="num text-acc-gray">{r.week}</td>}
                      <td className="num text-right whitespace-nowrap text-acc-gray-mid">
                        {r.depth.toFixed(1)} m
                      </td>
                      <td className="num text-right font-bold text-acc-purple-light">
                        {r.score.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty>No scored rounds yet. Be the first down.</Empty>
          )}
        </section>

        {/* Market units */}
        <section className="reveal reveal-4">
          <h2 className="mb-1 text-lg font-semibold">Market units</h2>
          <p className="mb-4 text-sm text-acc-gray">
            Ranked on average score per active player, so a big MU has no advantage.
          </p>
          {markets && markets.length > 0 ? (
            <div className="overflow-x-auto border-l-[3px] border-acc-purple-dark">
              <table className="lb-table">
                <thead>
                  <tr>
                    <th className="w-10">#</th>
                    <th>Market unit</th>
                    <th className="w-20 text-right">Players</th>
                    <th className="w-24 text-right">Average</th>
                  </tr>
                </thead>
                <tbody>
                  {markets.map((m) => (
                    <tr key={m.marketId}>
                      <td className="num text-acc-gray">{m.rank}</td>
                      <td className="font-medium">{m.marketName}</td>
                      <td className="num text-right text-acc-gray-mid">{m.players}</td>
                      <td className="num text-right font-bold text-acc-purple-light">
                        {m.averageScore.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty>No MU has a scored round yet.</Empty>
          )}
        </section>
      </div>
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div className="border border-line bg-surface px-4 py-6 text-sm text-acc-gray">{children}</div>
  );
}
