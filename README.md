# Deep Tier

A weekly quiz for Accenture supply chain and operations teams in ANZ and SEA.
Seven questions, the same ones for everybody, one scored attempt a week. Every
point drives a probe deeper through the supply chain, from tier 1 suppliers down
to the rock it all comes out of.

Next.js (App Router, TypeScript), Tailwind CSS, Neon Postgres. Runs with no
database at all for local work.

---

## Run it

```powershell
npm install
npm run dev
```

Open <http://localhost:3000>. With no `DATABASE_URL` set it uses a file-backed
store at `.data/deep-tier.json`, so it plays end to end on the first click.

Optional, to open on a populated leaderboard rather than an empty table:

```powershell
npm run seed
```

That plays ten demo rounds through the real API against a running dev server.
It takes two or three minutes, because the speed bonus is measured on the server
from real elapsed time — the only way to produce a realistic spread of bonuses is
to actually wait.

| Script | What it does |
| --- | --- |
| `npm run dev` | Dev server on port 3000 |
| `npm run build` | Production build |
| `npm run migrate` | Applies `/migrations` to `DATABASE_URL` |
| `npm run seed` | Fills the leaderboards with demo players |
| `npm run playtest` | End-to-end API test against a running server |
| `npm run physics` | Compiles the sim and prints its response characteristics |

---

## How it plays

- **Five multiple choice**, four options, 20 seconds each. Correct is 100 points
  plus up to 50 speed bonus, decaying linearly across the timer.
- **Two deep dives**, open text, 45 seconds each. Accepted answers carry a rarity
  tier: common 50, uncommon 100, rare 200, gem 300. Anything unlisted scores zero.
  Matching is fuzzy and alias-aware, so `s4` matches `SAP S/4HANA` and
  `manhatten assoc` matches `Manhattan Associates`.
- A perfect week is **1,350 points**, which puts the probe at 337.5 m. The seabed
  is at 400 m, so nobody bottoms out.
- After every answer the correct answer, a one-line explanation and a source link
  appear, so the round teaches even when you miss.
- The end screen gives score, depth, deepest tier, weekly rank and a share text
  that shows your pattern without giving any answer away.

Weeks roll over **every Monday at 00:00 Singapore time**. Singapore has had a
fixed +08:00 offset since 1982 and no daylight saving, so `lib/week.ts` uses a
constant offset rather than a timezone database.

---

## Adding a new week

This needs no code change and no deploy-time ceremony.

1. Open `content/questions.json`.
2. Append seven objects to `questions`, all with the same new `week` number:
   five with `"type": "mc"` and two with `"type": "deep"`.
3. Add a title for it in `weekTitles`.
4. Commit and `vercel --prod`.

A multiple choice question:

```json
{
  "week": 3,
  "id": "w3-q1",
  "type": "mc",
  "category": "technology",
  "difficulty": "medium",
  "question": "Question text, in sentence case.",
  "options": ["First option", "Second option", "Third option", "Fourth option"],
  "answerIndex": 1,
  "explanation": "One line on why, which is what makes the game teach.",
  "source": "https://example.org/a-public-page"
}
```

A deep dive question:

```json
{
  "week": 3,
  "id": "w3-q6",
  "type": "deep",
  "category": "industry",
  "difficulty": "medium",
  "question": "Name a ...",
  "prompt": "One answer is enough. Rarer answers are worth more.",
  "explanation": "One line on why this separates people who have done it.",
  "source": "https://example.org/a-public-page",
  "acceptedAnswers": [
    { "answer": "Obvious one", "rarity": "common", "aliases": ["obvious", "obv"] },
    { "answer": "Harder one", "rarity": "rare", "aliases": [] },
    { "answer": "Really niche one", "rarity": "gem", "aliases": [] }
  ]
}
```

Rules worth knowing:

- `id` must be unique across the whole file. It is the key the server scores
  against, so never reuse one for different content.
- `category` is `technology`, `industry` or `accenture offering`.
- Aliases are matched after normalisation — lowercased, accents and punctuation
  stripped — so you only need genuinely different spellings and short forms, not
  case or punctuation variants.
- Put the **common** answers in. If a deep dive only lists exotic answers, most
  players score zero and the question stops teaching.
- Public information only. No client names, no confidential data.

`seasonStartSgt` at the top of the file is the Monday that week 1 begins. Moving
it shifts every week. To preview a future week locally without waiting, set
`DEEP_TIER_FORCE_WEEK=3` in `.env.local`.

**Market units** live in `config/markets.json`. Set `"active": true` on an entry
and it appears in the picker and on the MU leaderboard. The file already carries
inactive per-country SEA entries, so splitting SEA is a one-character change per
country. Never reuse an `id` for a different MU — it is stored against every run.

**Tiers and depth** live in `config/tiers.json`.

---

## Deploying to Vercel

```powershell
npm i -g vercel
vercel login
```

```powershell
vercel link
```

```powershell
vercel install neon
```

That provisions a Neon Postgres database through the Vercel Marketplace and sets
`DATABASE_URL` in the project's environment. Pull it down so you can migrate:

```powershell
vercel env pull .env.local
```

```powershell
npm run migrate
```

```powershell
vercel --prod
```

Then share the production URL. There is no login, so one link is all a player
needs.

Notes:

- The app picks its store at runtime: **Neon when `DATABASE_URL` is set, the file
  store when it is not**. Both sit behind the same `Store` interface in
  `lib/db/types.ts`, so nothing else in the app knows which is in use.
- Vercel's filesystem is read-only outside `/tmp`, so the file store degrades to
  in-memory there and says so. Always set `DATABASE_URL` in production.
- `npm run migrate` is safe to run repeatedly.
- To rotate to a different database later, change `DATABASE_URL` and migrate.

---

## Physics

The descent is the game's progress bar, so it is a real simulation rather than a
height transition. `lib/physics/` is plain TypeScript with no React and no DOM,
which is why it can be tested headlessly.

### The model

A probe of known mass and displaced volume hangs in seawater. It is slightly
**positively buoyant**, so with the thruster off it floats back to the surface. A
vertical thruster under a **saturating depth-hold controller** flies it down to a
setpoint, which is `score x 0.25` metres. Quadratic drag sets terminal velocity.

Vertical axis `y` is positive **downward**, everything is SI, and the forces are:

| Term | What it is |
| --- | --- |
| Weight | `m_dry · g` |
| Buoyancy | `-ρ · V · g` — net upward, because the hull displaces more than it weighs |
| Quadratic drag | `-½ · ρ · C_d · A · v·|v|` — this is what makes terminal velocity exist |
| Linear drag | a small viscous term that kills jitter near rest and does nothing at speed |
| Added mass | accelerating through a fluid drags fluid with you, so inertia is `m_dry + C_a·ρ·V` |
| Thrust | the controller's output, clamped and slew-limited |

Scoring does two things: it adds an **impulse** (`Δv = points × 0.05 m/s`, so a
gem is a six times harder shove than a common), and it moves the setpoint. The
probe then gets there through genuine dynamics — a kick, a drag-limited cruise, a
braking phase the weaker reverse thruster cannot quite win, a small overshoot,
and a settle. Depth is `∫v dt`, so the number on screen and the object on screen
are the same thing.

The controller is cascaded. The outer loop turns depth error into a desired
velocity, taking the lowest of three limits: the cruise ceiling, the stopping
curve `√(2·a·e)`, and a plain proportional term. That third limit matters — the
stopping curve has unbounded slope as the error goes to zero, which on its own
turns the controller bang-bang and makes the probe chatter around the setpoint.
The inner loop turns velocity error into commanded acceleration, with feedforward
cancelling the buoyancy and drag it already knows about.

Secondary motion falls out of the same sim rather than being keyframed:

- **Lateral drift and sway** from a depth- and time-varying cross-current, with
  quadratic lateral drag and lift from angle of attack.
- **Hull tilt** from the righting moment of a bottom-heavy body, a weathervane
  term that aligns it with the relative flow, and the cable pulling on the tail —
  so a drifting probe hangs nose-out, and straightens up at speed.
- **The tether** is a Verlet rope: 26 nodes, distance constraints relaxed six
  times a step, pinned to the hull at the bottom and to the gloom at the top,
  feeling the same current the probe does.
- **Bubbles** leave the duct carrying part of the hull's velocity, then rise
  under their own buoyancy against drag, wobbling as real bubbles do.
- **Parallax** scroll rate is the camera's rate, and the camera's rate is the
  probe's velocity. Nothing is on a timer.
- **Tier boundaries are pycnoclines** — thin layers of denser water that cost
  real momentum to punch through, which is why crossing one reads as contact. The
  seabed is a hard floor with restitution.

### Integration

Fixed timestep, 1/120 s, behind a variable-rate `requestAnimationFrame`:

```
accumulator += clamp(frameDelta, 0, 0.25)
while (accumulator >= 1/120 && steps < 12) { step(1/120); accumulator -= 1/120 }
alpha = accumulator / (1/120)   // render between the previous and current state
```

Semi-implicit (symplectic) Euler, not explicit — it updates velocity first and
position from the new velocity, so it does not pump energy into an oscillating
system, and this body is an oscillator the moment the controller fights its own
momentum.

Two guards matter. The **delta clamp** means a tab backgrounded for thirty
seconds does not try to run 3,600 substeps on its first frame back. The
**substep cap** means a device that cannot keep up falls behind in simulated time
instead of spiralling into an ever-longer frame. Below about 10 fps the descent
runs in slow motion rather than stuttering, which is the right failure.

### Tuning

Every constant is in `lib/physics/constants.ts` with a comment on what it does.
The ones you are most likely to want:

| Constant | Effect |
| --- | --- |
| `THRUST_MAX` | How hard it accelerates. Raise for a snappier descent. |
| `DRAG_CD_AXIAL`, `DRAG_AREA_AXIAL` | Terminal velocity is `√(T/k_d)`. Lower drag, faster probe. |
| `BRAKE_OPTIMISM` | How optimistic the braking curve is about available deceleration. Above 1 it commits to a later brake than it can make, so it overshoots. `1.0` is clean, `1.3` is wallowy. **This is the single constant that decides whether the descent feels heavy or twitchy.** |
| `KP_VELOCITY`, `KP_POSITION` | Inner and outer loop gains. Raise both for a tighter stop. |
| `IMPULSE_DV_PER_POINT` | How much of a shove a point is worth. |
| `LIFT_COEFFICIENT` | Fishtailing. Water is dense, so a textbook 0.8 diverges — 0.08 keeps it visible and bounded. |
| `ANGULAR_DAMPING`, `RIGHTING_ARM` | How much the hull wobbles and how fast it rights itself. |
| `TETHER_ITERATIONS`, `TETHER_DAMPING` | Rope stiffness. Fewer iterations means a stretchier cable. |
| `PX_PER_M_SLOW`, `PX_PER_M_FAST` | The camera zooms out with speed. This is what sells the velocity. |

After changing anything, run:

```powershell
npm run physics
```

That prints terminal velocity, effective mass, and the peak velocity, overshoot
and settle time for each size of score, plus the integration guards. Current
numbers on this build:

```
terminal velocity (full thrust) : 33.91 m/s
effective mass (axial)          : 189.5 kg  (dry 168, added 21.5)
max accel down / up             : 70.6 / 39.6 m/s^2

deep dive common   (50)    move   12.5 m | peak v  24.4 m/s | overshoot 1.01 m (8.1%) | settle 1.80 s
multiple choice    (100)   move   25.0 m | peak v  30.2 m/s | overshoot 1.18 m (4.7%) | settle 2.22 s
deep dive gem      (300)   move   75.0 m | peak v  33.4 m/s | overshoot 1.34 m (1.8%) | settle 3.67 s

framerate independence : 30fps 149.971 m | 60fps 149.971 m | 144fps 149.971 m | spread 0.0004 m
simulation cost        : 0.024 ms per 60 fps frame (0.14% of the frame budget)
```

In the browser, `__deepTierWorld` in the console is the live sim and
`__deepTierPerf` is the rolling per-frame cost, so you can poke at it while it runs.

### Reduced motion

`prefers-reduced-motion: reduce` swaps the canvas for a static depth column with
the same tiers, the same depth and the same tier labels. No camera movement, no
particles. Reduced motion means less movement, never less information.

---

## How the rules are enforced

- **Correct answers never reach the browser before submission.** `toPublic()` in
  `lib/content.ts` is the only function allowed to build a question for the
  client, and it strips `answerIndex`, `acceptedAnswers`, `explanation` and
  `source`. The playtest asserts this on every question it is served.
- **The client cannot submit a score.** `/api/run/answer` takes a run id, a run
  token and an answer. Everything else in the body is ignored; points are
  computed server side from the content file.
- **The speed bonus is measured on the server**, from when the question was
  issued to when the answer arrived, with a 0.35 s allowance for the round trip
  and a hard clamp at the time limit. A client cannot claim to have been faster
  than the server saw.
- **One scored attempt per name per week** is checked before the run starts and
  backed by a partial unique index on `(name_key, week)` for scored, non-abandoned
  runs, so a double submit loses the race rather than creating two runs. Name
  matching is case- and punctuation-insensitive.
- **Rate limiting** is a per-IP sliding window: 12 round starts per 10 minutes,
  120 answers per minute, 180 reads per minute. It is per process, which is enough
  to stop one machine hammering an internal quiz. A shared limiter (Vercel KV,
  Upstash) is the upgrade if this ever goes outside Accenture.
- **Practice rounds** never reach a leaderboard and are never ranked.

---

## Leaderboards

- **Individuals, this week** — each player's best scored round in that week.
- **Individuals, all time** — each player's best single round, any week.
- **Market units** — ranked on **average score per active player**, with the
  player count shown next to each MU, so a big MU gets no advantage from volume.

Both refresh every ten seconds while the tab is visible. `minActivePlayersForRanking`
in `config/markets.json` raises the bar for an MU to appear at all; it is 1 for the
prototype so a new MU shows up immediately.

---

## Brand

Accenture Branding Guidelines, July 2025 v4. Dark mode throughout, because the
brand forbids mixing light and dark in one layout and a descent into deep water is
not a light-mode subject.

- Core purple `#A100FF` as the single strong accent, with `#C2A3FF`, `#E6DCFF`,
  `#7500C0` and `#460073` in support. Neutrals carry 60–70% of every view.
- Sentence case everywhere, text left-aligned, square corners (`border-radius: 0`
  is set globally).
- Plus Jakarta Sans as the executive fallback for Graphik — the guidance names it
  for dense internal tools — with JetBrains Mono on every number so the depth
  readout does not jitter as it counts. Never Inter, Roboto or system-ui.
- Rarity uses the purple sequential scale, brighter meaning rarer, because rarity
  is a value scale and that is what sequential palettes are for.
- The underwater scene is an illustration layer with its own depth palette:
  desaturated blue-greens, white outlines on dark as the dark-mode illustration
  rules require, grey fills, and purple reserved for the lamp and the thruster.
  Keeping the water desaturated is what lets purple stay the only chroma that
  draws the eye.

---

## Accessibility

- Body text is 16px minimum; nothing below it.
- Fully keyboard playable: `A`–`D` or `1`–`4` answer a multiple choice question,
  `Enter` submits a deep dive and advances the reveal. Focus rings are visible
  and square.
- The descent canvas is `aria-hidden`; everything it conveys — depth, tier,
  rate — is also live text in the DOM.
- `prefers-reduced-motion` is honoured by both the CSS and the descent scene.
- Sound is off by default and synthesised in WebAudio, so a muted player
  downloads nothing and the audio context is never even created.

---

## What was verified

Run against the local dev server on 2 December 2026:

- `npm run build` — clean, no type errors.
- `npm run playtest` — **33 checks, all passing**: a full scored round, fuzzy
  matching on a typo, gem scoring, score equals the sum of its answers, depth
  equals 0.25 m per point, the one-attempt rule including a case variant,
  practice staying unranked, past weeks playable and future weeks closed, name
  and MU validation, unknown run ids and wrong tokens refused, a client-posted
  score ignored, rate limiting firing on one IP and not on another, individual
  ranks contiguous, MU averages recomputed, MUs ranked by average not total.
- `npm run physics` — settle times, overshoot, determinism at a fixed step,
  framerate independence across 30/60/144 fps, the backgrounded-tab guard,
  seabed restitution, the free body floating back to the surface, and per-frame
  cost.
- Played a full scored round in the browser: 1,072 points, 268.0 m, Tier 4,
  rank 1. The simulation settled at **268.05 m** against the server's 268.0 m
  target, having overshot to 269.4 m and come back — the descent and the number
  are the same object.
- Checked both leaderboards, practice mode, the already-played panel, the share
  text, and the layout at phone width.

---

## Assumptions made

1. **No database is required to run it.** The brief specifies Neon, and Neon is
   wired up and documented, but a reviewer should not need credentials to see the
   prototype. The file store is the default and the Neon store takes over the
   moment `DATABASE_URL` appears.
2. **The season starts 23 November 2026**, set by `seasonStartSgt`. That makes
   week 2 live today and week 1 practisable, so both modes are visible
   immediately. Change that one date to re-anchor the whole season.
3. **Deep dives get 45 seconds**, not the 20 the brief sets for multiple choice —
   the brief only specifies a timer for multiple choice, and typing an answer
   takes longer than clicking one.
4. **Identity is the typed name.** No SSO in v1, so "one attempt per person" is
   really "one attempt per name", normalised for case and punctuation. Someone
   determined can play twice under a different name. For an internal game with a
   visible leaderboard that seemed the right trade; SSO closes it properly.
5. **The MU leaderboard counts only players who finished a scored round** that
   week. An MU with one strong player will top the average table early on, which
   is why the player count sits next to the average.
6. **Depth is 0.25 m per point**, so a perfect week is 337.5 m and the seabed at
   400 m is never reached. It keeps the depth numbers in a believable deep-sea
   range while leaving headroom.
7. **The simulation is tuned for feel, not for a real vehicle.** Every force term
   is the one you would actually write, and the model is internally consistent,
   but the probe descends at 34 m/s where a real deep-sea vehicle does about 1.
   A quiz cannot spend six minutes on a descent.
8. **The share text names rarity tiers but no answers** — "deep dives: common,
   gem" tells a colleague how you did without telling them what to type.
9. **Rate limiting is per process.** On Vercel each serverless instance keeps its
   own counters, so the real limit is looser than the configured one. Fine for an
   internal weekly quiz, not fine for a public one.
10. **Source links point at stable landing pages** rather than deep URLs, so they
    survive the site reorganisations that break citation links.
11. **"Accenture offering" questions describe publicly published positioning**
    only. Nothing in the content file is client-specific or confidential.

---

## Not in v1

Single sign-on, an admin interface, industry-specific tracks, live multiplayer.
