'use client';

import Link from 'next/link';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Descent, { type Insets, type ScoreEvent } from './Descent';
import PhysicsPanel from './PhysicsPanel';
import type { World } from '@/lib/physics/world';
import { api, type Player } from '@/lib/client';
import { sfx, setSoundEnabled, resumeAudio } from '@/lib/audio';
import { setMusicEnabled, startMusic, stopMusic } from '@/lib/music';
import type { PublicQuestion, Rarity, Tier } from '@/lib/types';

const MemoDescent = memo(Descent);

/** Where the player's sound choice is remembered between rounds. */
const SOUND_KEY = 'deep-tier:sound';

interface StartResponse {
  runId: string;
  token: string;
  week: number;
  weekTitle: string;
  mode: 'scored' | 'practice';
  total: number;
  index: number;
  score: number;
  depth: number;
  question: PublicQuestion;
}

interface AnswerResponse {
  correct: boolean;
  points: number;
  basePoints: number;
  speedBonus: number;
  rarity: Rarity | null;
  matchedAnswer: string | null;
  correctAnswer: string;
  explanation: string;
  source: string;
  totalScore: number;
  targetDepth: number;
  questionIndex: number;
  elapsedSec: number;
  done: boolean;
  next: PublicQuestion | null;
  summary: Summary | null;
}

interface Summary {
  runId: string;
  name: string;
  marketId: string;
  marketName: string;
  week: number;
  mode: 'scored' | 'practice';
  score: number;
  depth: number;
  tier: string;
  rank: number | null;
  playerCount: number;
  breakdown: { points: number; rarity: Rarity | null; correct: boolean }[];
}

const RARITY_LABEL: Record<Rarity, string> = {
  common: 'Common',
  uncommon: 'Uncommon',
  rare: 'Rare',
  gem: 'Gem',
};

const KEYS = ['A', 'B', 'C', 'D'];

interface Props {
  player: Player;
  tiers: Tier[];
  seabed: number;
  week: number;
  mode: 'scored' | 'practice';
  /** Opens the live physics tuning panel. Set by `?tune=1`. */
  tune?: boolean;
}

export default function Game({ player, tiers, seabed, week, mode, tune = false }: Props) {
  const [phase, setPhase] = useState<
    'loading' | 'question' | 'reveal' | 'done' | 'error' | 'already'
  >('loading');
  const [error, setError] = useState<string | null>(null);
  const [run, setRun] = useState<StartResponse | null>(null);
  const [question, setQuestion] = useState<PublicQuestion | null>(null);
  const [index, setIndex] = useState(0);
  const [result, setResult] = useState<AnswerResponse | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [targetDepth, setTargetDepth] = useState(0);
  const [scoreEvent, setScoreEvent] = useState<ScoreEvent | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [typed, setTyped] = useState('');
  const [sound, setSound] = useState(true);
  const [track, setTrack] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [world, setWorld] = useState<World | null>(null);
  const [insets, setInsets] = useState<Insets>({ left: 0, top: 0, bottom: 0 });
  const panelRef = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);

  const submitting = useRef(false);
  const timerBar = useRef<HTMLDivElement>(null);
  const timerText = useRef<HTMLSpanElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const seq = useRef(0);

  const stableTiers = useMemo(() => tiers, [tiers]);

  // Tell the descent scene how much of the canvas the panel is covering, so it
  // can centre the probe in whatever is left. A left column on a laptop, a
  // bottom sheet on a phone — measured rather than guessed from a breakpoint.
  useEffect(() => {
    const el = panelRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight;
      // On a narrow screen the sound and leave controls sit over the top of the
      // scene, so the probe is centred below them rather than behind them. On a
      // wide one they tuck into a corner with room to spare, and reserving the
      // whole strip would throw away eighty pixels of water for nothing.
      const crowded = window.innerWidth < 640;
      const controlsBottom = controlsRef.current?.getBoundingClientRect().bottom ?? 0;
      const next = {
        left: 0,
        top: crowded ? Math.round(controlsBottom) : 0,
        bottom: Math.round(Math.max(0, vh - r.top)),
      };
      setInsets((prev) =>
        prev.left === next.left && prev.top === next.top && prev.bottom === next.bottom
          ? prev
          : next,
      );
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [phase]);

  const onSceneEvent = useCallback((type: 'tier' | 'seabed' | 'creak', strength: number) => {
    if (type === 'creak') sfx.creak(strength);
    else sfx.contact(strength);
  }, []);

  // ── Start the round ────────────────────────────────────────────────────────
  //
  // Starting a round has a side effect on the server: it consumes this player's
  // one scored attempt for the week. React Strict Mode runs effects twice in
  // development, so without this guard the second run would POST again, collide
  // with the row the first one just created, and show "you have already played"
  // to someone who has not answered a single question. The ref survives the
  // remount that Strict Mode performs, so the request goes out exactly once per
  // set of parameters.
  const startedFor = useRef<string | null>(null);
  const startRequest = useRef<Promise<StartResponse> | null>(null);

  useEffect(() => {
    const key = `${player.name}|${player.marketId}|${week}|${mode}`;

    // Fire the request only once per set of parameters, but let every effect
    // invocation subscribe to the same promise. Guarding the request alone is
    // not enough: the first invocation's cleanup would mark its own result as
    // stale and nothing would ever apply it, leaving the round stuck on
    // "lowering the probe". Sharing the promise means whichever invocation is
    // still mounted applies the answer.
    if (startedFor.current !== key) {
      startedFor.current = key;
      startRequest.current = api<StartResponse>('/api/run', {
        method: 'POST',
        body: JSON.stringify({ name: player.name, marketId: player.marketId, week, mode }),
      });
    }
    const pending = startRequest.current;
    if (!pending) return;

    let active = true;
    pending
      .then((data) => {
        if (!active) return;
        setRun(data);
        setQuestion(data.question);
        setIndex(0);
        setPhase('question');
      })
      .catch((e: Error & { body?: { reason?: string } }) => {
        if (!active) return;
        if (e.body?.reason === 'already-played') {
          setPhase('already');
          return;
        }
        setError(e.message);
        setPhase('error');
      });

    return () => {
      active = false;
    };
  }, [player.name, player.marketId, week, mode]);

  // ── Submit ─────────────────────────────────────────────────────────────────
  const submit = useCallback(
    async (answer: number | string) => {
      if (submitting.current || !run) return;
      submitting.current = true;
      try {
        const data = await api<AnswerResponse>('/api/run/answer', {
          method: 'POST',
          body: JSON.stringify({ runId: run.runId, token: run.token, answer }),
        });
        setResult(data);
        setTargetDepth(data.targetDepth);
        seq.current += 1;
        setScoreEvent({ seq: seq.current, points: data.points, targetDepth: data.targetDepth });
        if (data.rarity === 'gem') sfx.gem();
        else if (data.correct) sfx.correct();
        else sfx.wrong();
        if (data.summary) setSummary(data.summary);
        setPhase('reveal');
      } catch (e) {
        setError((e as Error).message);
        setPhase('error');
      } finally {
        submitting.current = false;
      }
    },
    [run],
  );

  // ── Timer. Driven through refs, so a question never re-renders the scene. ──
  useEffect(() => {
    if (phase !== 'question' || !question) return;
    const limit = question.timeLimitSec;
    const bar = timerBar.current;
    const deadline = Date.now() + limit * 1000;

    if (bar) {
      bar.style.transition = 'none';
      bar.style.transform = 'scaleX(1)';
      // Force a reflow so the browser does not collapse the two style writes.
      void bar.offsetWidth;
      bar.style.transition = `transform ${limit}s linear`;
      bar.style.transform = 'scaleX(0)';
    }

    let lastWhole = limit;
    const tick = window.setInterval(() => {
      const left = Math.max(0, (deadline - Date.now()) / 1000);
      if (timerText.current) timerText.current.textContent = left.toFixed(0);
      const whole = Math.ceil(left);
      if (whole !== lastWhole && whole <= 5 && whole > 0) {
        lastWhole = whole;
        sfx.tick();
      }
      if (bar) bar.dataset.low = String(left <= 5);
    }, 120);

    const timeout = window.setTimeout(() => {
      void submit(question.type === 'mc' ? -1 : '');
    }, limit * 1000);

    return () => {
      window.clearInterval(tick);
      window.clearTimeout(timeout);
    };
  }, [phase, question, submit]);

  // ── Advance ────────────────────────────────────────────────────────────────
  const advance = useCallback(() => {
    if (!result) return;
    if (result.done) {
      setPhase('done');
      return;
    }
    setQuestion(result.next);
    setIndex(result.questionIndex);
    setResult(null);
    setSelected(null);
    setTyped('');
    setPhase('question');
  }, [result]);

  // ── Keyboard ───────────────────────────────────────────────────────────────
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (phase === 'reveal' && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        advance();
        return;
      }
      if (phase !== 'question' || !question || question.type !== 'mc') return;
      const i = KEYS.indexOf(e.key.toUpperCase());
      const n = Number(e.key) - 1;
      const pick = i >= 0 ? i : Number.isInteger(n) && n >= 0 ? n : -1;
      if (pick >= 0 && pick < question.options.length) {
        e.preventDefault();
        setSelected(pick);
        void submit(pick);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, question, submit, advance]);

  useEffect(() => {
    if (phase === 'question' && question?.type === 'deep') inputRef.current?.focus();
  }, [phase, question]);

  // ── Music. One of three tracks, chosen at random, looping for the round. ───
  useEffect(() => {
    let on = true;
    try {
      on = window.localStorage.getItem(SOUND_KEY) !== 'off';
    } catch {
      // Private browsing. Default on, as if nothing had been stored.
    }
    setSound(on);
    setSoundEnabled(on);
    setMusicEnabled(on);
    if (on) startMusic(setTrack);

    // Browsers refuse to start audio until the page itself has been interacted
    // with, and a click on the home page does not carry across the navigation.
    // So the first tap or key press inside the round is what actually opens it.
    const unlock = () => {
      if (!on) return;
      resumeAudio();
      startMusic(setTrack);
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      stopMusic();
    };
  }, []);

  const toggleSound = () => {
    const next = !sound;
    setSound(next);
    setSoundEnabled(next);
    setMusicEnabled(next);
    if (next) {
      resumeAudio();
      startMusic(setTrack);
    }
    try {
      window.localStorage.setItem(SOUND_KEY, next ? 'on' : 'off');
    } catch {
      // Private browsing. The choice simply does not outlive the round.
    }
  };

  // ── Share text. Shows progress, never an answer. ───────────────────────────
  const shareText = useMemo(() => {
    if (!summary) return '';
    const mc = summary.breakdown.slice(0, 5).map((b) => (b.correct ? '🟪' : '⬛')).join('');
    const deep = summary.breakdown
      .slice(5)
      .map((b) => (b.rarity ? RARITY_LABEL[b.rarity].toLowerCase() : 'missed'))
      .join(', ');
    const rank =
      summary.mode === 'scored' && summary.rank
        ? `Rank ${summary.rank} of ${summary.playerCount} · ${summary.marketName}`
        : `Practice round · ${summary.marketName}`;
    const url = typeof window !== 'undefined' ? window.location.origin : '';
    return [
      `Deep Tier · week ${summary.week} · ${summary.score.toLocaleString()} pts`,
      `Depth ${summary.depth.toFixed(1)} m — ${summary.tier}`,
      `${mc} · deep dives: ${deep || 'none'}`,
      rank,
      url,
    ].join('\n');
  }, [summary]);

  const copyShare = async () => {
    try {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      setCopied(false);
    }
  };

  // ── Render ─────────────────────────────────────────────────────────────────
  const total = run?.total ?? 7;

  return (
    <main className="relative h-dvh w-full overflow-hidden bg-acc-black">
      {/* While tuning, the scene gives up the right edge to the panel so the
          depth gauge stays visible next to the sliders. */}
      <div className={tune ? 'absolute inset-y-0 left-0 right-[20.5rem]' : 'absolute inset-0'}>
        <MemoDescent
          tiers={stableTiers}
          seabed={seabed}
          targetDepth={targetDepth}
          scoreEvent={scoreEvent}
          insets={insets}
          onWorldReady={setWorld}
          onEvent={onSceneEvent}
        />
      </div>

      {tune && <PhysicsPanel world={world} />}

      {/* Top-right controls, over the scene. */}
      <div
        ref={controlsRef}
        className={`absolute top-0 z-20 flex items-center gap-2 p-4 sm:p-5 ${
          tune ? 'right-[20.5rem]' : 'right-0'
        }`}
      >
        <button
          type="button"
          onClick={toggleSound}
          className="border border-line-strong bg-acc-black/70 px-3 py-1.5 text-xs font-semibold text-acc-gray-mid backdrop-blur-sm hover:border-acc-purple hover:text-acc-white"
          aria-pressed={sound}
          title={sound && track ? `Now playing: ${track}` : 'Music and sound effects'}
        >
          Sound {sound ? 'on' : 'off'}
          {sound && track && (
            <span className="hidden text-acc-gray-mid/70 sm:inline"> · {track}</span>
          )}
        </button>
        <Link
          href="/"
          className="border border-line-strong bg-acc-black/70 px-3 py-1.5 text-xs font-semibold text-acc-gray-mid backdrop-blur-sm hover:border-acc-purple hover:text-acc-white"
        >
          Leave
        </Link>
      </div>

      {/* The panel sits along the bottom at every size, so the descent always
          has the full width of the window above it. */}
      <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-end">
        <div
          ref={panelRef}
          className="pointer-events-auto w-full border-t border-line bg-acc-black/92 backdrop-blur-md"
        >
          <div className="mx-auto flex max-h-[66dvh] w-full max-w-5xl flex-col overflow-y-auto lg:max-h-[54dvh]">
            {/* Progress strip */}
            <div className="flex items-center justify-between gap-4 border-b border-line px-5 py-3">
              <div>
                <div className="eyebrow">
                  {run ? `Week ${run.week}` : 'Loading'}
                  {run?.mode === 'practice' ? ' · practice' : ''}
                </div>
                <div className="text-sm font-semibold">
                  {phase === 'done' ? 'Round complete' : `Question ${Math.min(index + 1, total)} of ${total}`}
                </div>
              </div>
              <div className="text-right">
                <div className="eyebrow">Score</div>
                <div className="num text-xl leading-none font-bold text-acc-purple-light">
                  {(summary?.score ?? result?.totalScore ?? 0).toLocaleString()}
                </div>
              </div>
            </div>

            {phase === 'loading' && (
              <div className="px-5 py-8 text-acc-gray">Lowering the probe…</div>
            )}

            {phase === 'already' && (
              <div className="px-5 py-8">
                <h2 className="reveal mb-2 text-lg font-semibold">
                  You have already played week {week}
                </h2>
                <p className="reveal reveal-1 mb-5 text-acc-gray-mid">
                  One scored attempt per person per week keeps the leaderboard honest. You can
                  still replay it unscored, or see where you landed.
                </p>
                <div className="reveal reveal-2 flex flex-wrap gap-3">
                  <Link href={`/play?week=${week}&mode=practice`} className="btn">
                    Replay unscored
                  </Link>
                  <Link href={`/leaderboard?week=${week}`} className="btn btn-ghost">
                    See the leaderboard
                  </Link>
                </div>
              </div>
            )}

            {phase === 'error' && (
              <div className="px-5 py-8">
                <h2 className="mb-2 text-lg font-semibold text-bad">Something went wrong</h2>
                <p className="mb-5 text-acc-gray-mid">{error}</p>
                <Link href="/" className="btn btn-ghost">
                  Back to the start
                </Link>
              </div>
            )}

            {phase === 'question' && question && (
              <QuestionPanel
                question={question}
                selected={selected}
                typed={typed}
                setTyped={setTyped}
                onPick={(i) => {
                  setSelected(i);
                  void submit(i);
                }}
                onSubmitText={() => void submit(typed)}
                timerBar={timerBar}
                timerText={timerText}
                inputRef={inputRef}
              />
            )}

            {phase === 'reveal' && result && (
              <RevealPanel result={result} onNext={advance} last={result.done} />
            )}

            {phase === 'done' && summary && (
              <DonePanel
                summary={summary}
                shareText={shareText}
                copied={copied}
                onCopy={copyShare}
              />
            )}
          </div>
        </div>
      </div>
    </main>
  );
}

// ── Question ─────────────────────────────────────────────────────────────────

function QuestionPanel({
  question,
  selected,
  typed,
  setTyped,
  onPick,
  onSubmitText,
  timerBar,
  timerText,
  inputRef,
}: {
  question: PublicQuestion;
  selected: number | null;
  typed: string;
  setTyped: (v: string) => void;
  onPick: (i: number) => void;
  onSubmitText: () => void;
  timerBar: React.RefObject<HTMLDivElement | null>;
  timerText: React.RefObject<HTMLSpanElement | null>;
  inputRef: React.RefObject<HTMLInputElement | null>;
}) {
  return (
    <div key={question.id} className="flex flex-1 flex-col">
      <div className="timer-track">
        <div ref={timerBar} className="timer-fill" />
      </div>

      <div className="flex-1 px-5 py-4">
        <div className="reveal mb-3 flex items-center gap-3">
          <span className="eyebrow">{question.category}</span>
          <span className="h-px flex-1 bg-line" />
          <span className="num text-xs text-acc-gray">
            <span ref={timerText}>{question.timeLimitSec}</span>s
          </span>
        </div>

        <h1 className="reveal reveal-1 mb-4 text-xl leading-snug font-semibold text-balance">
          {question.question}
        </h1>

        {question.type === 'mc' ? (
          // Two columns once there is room, so four options cost two rows of
          // height rather than four. The panel is a bottom bar now: every row
          // it does not use is water the player can see.
          <div className="grid gap-2 sm:grid-cols-2">
            {question.options.map((opt, i) => (
              <button
                key={opt}
                type="button"
                className={`option reveal reveal-${i + 2}`}
                data-state={selected !== null && selected !== i ? 'dim' : undefined}
                disabled={selected !== null}
                onClick={() => onPick(i)}
              >
                <span className="option-key">{KEYS[i]}</span>
                <span className="flex-1">{opt}</span>
              </button>
            ))}
            <p className="mt-1 text-xs text-acc-gray sm:col-span-2">
              Press A to D, or 1 to 4. Faster answers score a bigger speed bonus.
            </p>
          </div>
        ) : (
          <form
            className="reveal reveal-2 flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              onSubmitText();
            }}
          >
            {question.prompt && <p className="text-sm text-acc-gray-mid">{question.prompt}</p>}
            <input
              ref={inputRef}
              className="field"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder="Type one answer"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              maxLength={120}
              aria-label="Your answer"
            />
            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" className="btn" disabled={!typed.trim()}>
                Submit answer
              </button>
              <RarityLegend counts={question.rarityCounts} />
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

function RarityLegend({ counts }: { counts: Record<Rarity, number> }) {
  const total = counts.common + counts.uncommon + counts.rare + counts.gem;
  return (
    <p className="text-xs text-acc-gray">
      {total} answers accepted · {counts.gem} are gems
    </p>
  );
}

// ── Reveal ───────────────────────────────────────────────────────────────────

function RevealPanel({
  result,
  onNext,
  last,
}: {
  result: AnswerResponse;
  onNext: () => void;
  last: boolean;
}) {
  return (
    <div className="flex flex-1 flex-col px-5 py-4">
      <div className="reveal mb-4 flex items-start justify-between gap-4">
        <div>
          <div
            className={`text-lg font-semibold ${result.correct ? 'text-ok' : 'text-bad'}`}
          >
            {result.correct ? 'Correct' : result.points === 0 ? 'No points' : 'Close'}
          </div>
          {result.matchedAnswer && (
            <div className="mt-1 flex items-center gap-2">
              <span className="text-sm text-acc-gray-mid">{result.matchedAnswer}</span>
              {result.rarity && (
                <span className="rarity" data-r={result.rarity}>
                  {RARITY_LABEL[result.rarity]}
                </span>
              )}
            </div>
          )}
        </div>
        <div className="text-right">
          <div className="num text-3xl leading-none font-bold text-acc-purple-light">
            +{result.points}
          </div>
          {result.speedBonus > 0 && (
            <div className="num mt-1 text-xs text-acc-gray">
              {result.basePoints} + {result.speedBonus} speed
            </div>
          )}
        </div>
      </div>

      {/* Two columns once there is room: the answer on the left, what it
          teaches on the right. Half the height of a stack, which matters when
          the panel is a bottom bar. */}
      <div className="grid gap-x-6 gap-y-4 lg:grid-cols-2">
        <div className="reveal reveal-1 accent-edge bg-surface-raised px-4 py-3">
          <div className="eyebrow mb-1">Answer</div>
          <p className="text-sm text-acc-white">{result.correctAnswer}</p>
        </div>

        <div>
          <p className="reveal reveal-2 mb-2 text-[0.9375rem] leading-relaxed text-acc-gray-mid">
            {result.explanation}
          </p>
          <a
            href={result.source}
            target="_blank"
            rel="noreferrer noopener"
            className="reveal reveal-3 inline-block w-fit text-xs text-acc-purple-light underline underline-offset-4 hover:text-acc-white"
          >
            Where this comes from
          </a>
        </div>
      </div>

      <div className="reveal reveal-4 mt-4 flex items-center gap-3">
        <button type="button" className="btn" onClick={onNext} autoFocus>
          {last ? 'See your descent' : 'Next question'}
        </button>
        <span className="text-xs text-acc-gray">or press enter</span>
      </div>
    </div>
  );
}

// ── End screen ───────────────────────────────────────────────────────────────

function DonePanel({
  summary,
  shareText,
  copied,
  onCopy,
}: {
  summary: Summary;
  shareText: string;
  copied: boolean;
  onCopy: () => void;
}) {
  return (
    <div className="flex flex-1 flex-col px-5 py-4">
      <div className="reveal mb-1 eyebrow">Week {summary.week}</div>
      <h1 className="reveal reveal-1 mb-4 text-2xl font-semibold">
        {summary.mode === 'scored' ? 'Your descent is logged' : 'Practice run complete'}
      </h1>

      <div className="reveal reveal-2 mb-4 grid grid-cols-2 gap-px bg-line sm:grid-cols-4">
        <Stat label="Score" value={summary.score.toLocaleString()} accent />
        <Stat label="Depth reached" value={`${summary.depth.toFixed(1)} m`} />
        <Stat label="Deepest tier" value={summary.tier} />
        <Stat
          label={summary.mode === 'scored' ? 'Weekly rank' : 'Not ranked'}
          value={
            summary.mode === 'scored' && summary.rank
              ? `${summary.rank} of ${summary.playerCount}`
              : 'Practice'
          }
        />
      </div>

      <div className="grid gap-x-6 gap-y-4 lg:grid-cols-[1.4fr_1fr]">
        <div className="reveal reveal-3">
          <div className="eyebrow mb-2">Share, without giving the answers away</div>
          <pre className="mb-2 overflow-x-auto border border-line bg-surface-raised p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap text-acc-gray-mid">
            {shareText}
          </pre>
          <button type="button" className="btn btn-ghost" onClick={onCopy}>
            {copied ? 'Copied' : 'Copy share text'}
          </button>
        </div>

        <div className="reveal reveal-4 flex flex-wrap content-start gap-3">
          <Link href={`/leaderboard?week=${summary.week}`} className="btn">
            See the leaderboards
          </Link>
          <Link href="/" className="btn btn-ghost">
            Back to the start
          </Link>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="bg-acc-black px-4 py-3">
      <div className="eyebrow mb-1">{label}</div>
      <div
        className={`num text-xl leading-tight font-bold ${accent ? 'text-acc-purple' : 'text-acc-white'}`}
      >
        {value}
      </div>
    </div>
  );
}
