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

> **Careful: `vercel link` points local development at the production database.**
> Installing the Neon integration writes the real `DATABASE_URL` into
> `.env.local`, so from that moment `npm run dev` reads and writes the live
> leaderboard — every practice round you play locally becomes a row in
> production. The file store exists precisely so local work stays local. To get
> that back, comment out `DATABASE_URL` in `.env.local`, or point it at a Neon
> dev branch. Leave it as it is only when you actually mean to touch live data.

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

To tune the descent by feel, open a round with `?tune=1` — see **Physics > Tuning it by hand**.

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
| Buoyancy | `-ρ · V(y) · g` — net upward, because the hull displaces more than it weighs |
| Quadratic drag | `-½ · ρ · C_d · A · v·|v|` — this is what makes terminal velocity exist |
| Linear drag | a small viscous term that kills jitter near rest and does nothing at speed |
| Added mass | accelerating through a fluid drags fluid with you, so inertia is `m_dry + C_a·ρ·V` |
| Thrust | the controller's output, clamped and slew-limited |

**Buoyancy fades with depth.** The hull compresses under pressure,
`V(y) = V₀ / (1 + y/6000)`, which is a 6% squeeze by the seabed — and that is
enough to change everything, because net buoyancy is `(m − ρ·V)·g`, the small
difference between 168 kg and 179.6 kg. The force holding the probe up goes
**113 N at the surface → 84 N at 100 m → 29 N at 300 m → 3 N at the seabed**, so
it reaches neutral buoyancy at the bottom of the world. Near the surface the
descent is a fight; deep down it is a commitment.

Scoring does two things: it adds an **impulse** (`Δv = points × 0.062 m/s`, so a
gem is a six times harder shove than a common), and it moves the setpoint.

The impulse would be invisible without the third thing. The controller saturates
the thruster the instant points land, so a common and a gem both go straight to
full throttle and only the length of the burn differs — the shove is swallowed
before you can see it. So the ballast pulse **interrupts the thruster**, which
then spools back up over `SPOOL_SECONDS`. For that moment the body is coasting on
the impulse alone, and the size of the shove is the first thing you see:

| | kick | after 0.21 s | peak | settle |
| --- | --- | --- | --- | --- |
| Common, 50 | 3.1 m/s | 0.7 m @ 4.6 m/s | 21.7 m/s | 1.98 s |
| Choice, 150 | 9.3 m/s | 2.0 m @ 9.7 m/s | 32.6 m/s | 2.70 s |
| Rare, 200 | 12.4 m/s | 2.6 m @ 12.1 m/s | 32.9 m/s | 3.08 s |
| Gem, 300 | 18.6 m/s | 3.7 m @ 16.3 m/s | 33.4 m/s | 3.78 s |

Then the thruster bites and flies it the rest of the way: a drag-limited cruise,
a braking phase the weaker reverse thruster cannot quite win, a small overshoot,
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

### Life in the water

The water is populated, and the animals in it swim rather than slide. Each one
carries a velocity and a heading, steers toward a desired velocity under a capped
acceleration, and is slowed by quadratic drag, so nothing turns on a sixpence and
everything has a speed it cannot exceed. They feel the same current the probe
does, and they startle: a probe going past at thirty metres a second scatters
them, one hanging still does not.

| | How it moves |
| --- | --- |
| **Fish** | Arrive as a school and run a boids model against their own school: separation, alignment, cohesion, plus a wander term. Shallow water only, down to 200 m. |
| **Jellyfish** | Genuine pulse propulsion. A pulse is an impulse along the bell axis; between pulses they coast and sink, which is why the motion has a rhythm rather than a speed. |
| **Squid** | Jet propulsion — a hard, infrequent impulse along the heading, then a long glide with the arms streaming behind. |
| **Anglerfish** | Deep only, below 230 m. Slow and deliberate, with a lure on a stalk that is the one purple thing on the animal. |
| **Robotic fish** | Rare. Holds a heading precisely, then commits to a new one, with a tail that hinges in two rigid segments on a quantised phase so it reads as a machine imitating a fish. Blinking running lights. |
| **Crewed submersible** | Rare. Big, slow, unbothered by the probe, crossing well above or below with its lamps on. |
| **Shark** | Big and unhurried, with a long patrol and the occasional surge. Its body wave has far less amplitude at the head than a fish's, which is most of what makes a large animal look heavy rather than like a scaled-up small one. It never flees. |
| **Octopus** | Jets in bursts, then hangs with its arms splayed and sinks. The splay is read straight off the same timer that applied the jet. |
| **Crab** | Always side-on, always on the rock. It holds both its depth and the outer edge where the ledges are, because a crab hanging in mid-water is the one thing that gives it away. Legs step in two alternating sets at the swim phase. |
| **Alien** | Very rare, below 190 m. Hovers, then darts. Nothing else down there moves like it. |
| **Oddities** | Litter that has no business being down here — a trolley, a traffic cone, a rubber duck, a message in a bottle, an office chair — sinking and tumbling. And, occasionally, a road cyclist, pedalling past entirely unbothered. His cadence comes from the same phase that drives every tail in the scene, so he pedals faster when he is moving faster, and his cranks are half a turn apart because they have to be. |

Population is capped per kind, not only weighted. Schools arrive several animals
at a time and will otherwise fill the cap on their own, evicting every solitary
animal until the water contains nothing but fish — so fish have a ceiling that
leaves room for everything else.

Rarity is enforced by the same cap. Rarity is only rarity if you cannot see two at the same time: one
cyclist is a surprise, two is a theme, and the joke dies the moment it looks
deliberate. There is never more than one.

Body animation is derived rather than keyframed: a fish's tail beats at a
frequency proportional to how fast it is actually swimming, and a jellyfish's
bell is drawn from the same pulse timer that applied the impulse. Slow the animal
down and the animation slows with it, because they are the same number.

Spawning is depth-banded and weighted per *event*, not per animal — a fish event
brings a whole school, so its weight has to be far below its share of the
population or nothing else ever appears. The population target counts what is **in
frame**, not what exists, because animals that have wandered off into the dark
would otherwise hold the cap while the visible water empties out.

Constants live at the top of `lib/physics/creatures.ts`: `SPECS` for the per-kind
bands, weights, sizes and swim characteristics, `IN_VIEW_TARGET` for density, and
the `W_` weights for the boids. Drawing is separate, in
`components/creatureArt.ts`.

### The reef

The water is not empty and it is not the same all the way down. Scenery is
**generated, never stored**: every outcrop's kind, position, size and shape is
derived by hashing its cell index, so the same depth always produces the same
reef, there is nothing to spawn or cull, and swimming back up puts you in front
of the same wreck. `lib/physics/scenery.ts` holds no state at all.

Depth decides what grows, with the zones overlapping so no boundary reads as a
line:

| Depth | What you pass |
| --- | --- |
| 0–45 m | Kelp, hard coral, sunlight shafts angling down through the water |
| 15–100 m | Brain and branching coral, anemones |
| 40–210 m | Sea fans, flexing side-on to the current |
| 170–360 m | Broken hulls — ribs showing through the break, a leaning mast |
| 280–400 m | Hydrothermal vents, smoking into the dark |

Everything grows on a **ledge** jutting in from the side wall. That detail is
the whole difference between a reef and a set of stickers: coral growing out of
open water never looks like anything. Props are drawn across three parallax
layers, each with its own scroll rate, scale and haze, and the haze mixes them
toward the water colour at that depth — which is what gives the scene distance
without needing a separate palette per zone.

Parallax has a trap in it worth knowing about. A far layer's apparent position
is compressed toward the centre of the screen: at a rate of 0.5, a prop one
screen-height away is drawn only half a screen away. Generate the same span for
every layer and the far ones fill just the middle of the frame and snap into
existence at that boundary — rocks appearing out of nowhere, mid-screen.
Generation therefore reaches further by exactly the amount the slowest layer
compresses by, and props fade over the last stretch before the cull so nothing
ever blinks on or off.

Anything flexible sways from the same current field that pushes the probe
around, so the kelp and the sea fans move with the water rather than on a timer
of their own.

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

### Tuning it by hand

Open any round with **`?tune=1`** — for example
<http://localhost:3000/play?week=1&mode=practice&tune=1> — and a tuning panel
opens down the right-hand side. It is opt-in through the URL and nowhere else,
so it cannot turn up in front of an audience.

The sliders write straight into the mutable `TUNING` object the simulation reads
every step, so a change is felt on the very next frame with no reload. The panel
gives you:

- **Live telemetry** — depth, rate, throttle, pitch, frames per second and
  substeps per frame. If substeps is pinned at 12 the device is not keeping up.
- **Fire a score** — a one-click impulse of each rarity, plus *to surface* and
  *drive into seabed* for the contact cases. You do not have to play a round to
  feel a gem.
- **Measured response** — after each test it reports the kick, the peak rate, the
  overshoot in metres and per cent, and the settle time. The measuring is done
  inside the simulation, one sample per fixed step, so the peak is the real peak
  and not whatever the renderer happened to catch, and the timings are in
  simulated seconds — they stay honest on a slow device or a throttled tab.
- **Copy changes** — hands back only the constants you actually moved, as
  pasteable `export const` lines for `lib/physics/constants.ts`.

The three sliders that matter most are grouped first, under **Feel**:

| Slider | What it decides |
| --- | --- |
| **Impulse per point** | How hard a point shoves. This is what makes a gem feel unlike a common. |
| **Thruster spool** | How long the body coasts on the impulse before the thruster bites. At 0 the shove is invisible; too high and the controller feels absent. |
| **Brake optimism** | Above 1 it brakes later than it can, so it overshoots and settles back. `1.0` is clean, `1.35` is wallowy. |

### Tuning it in the source

Every constant is in `lib/physics/constants.ts` with a comment on what it does.
Beyond the three above:

| Constant | Effect |
| --- | --- |
| `THRUST_MAX` | How hard it accelerates. Raise for a snappier descent. |
| `THRUST_REVERSE` | Braking authority. Lower it for more overshoot and a heavier feel. |
| `DRAG_CD_AXIAL`, `DRAG_AREA_AXIAL` | Terminal velocity is `√(T/k_d)`. Lower drag, faster probe. |
| `KP_VELOCITY`, `KP_POSITION` | Inner and outer loop gains. Raise both for a tighter stop. |
| `HULL_COMPRESSION` | How fast buoyancy fades with depth. Lower makes the descent more committing. |
| `LIFT_COEFFICIENT` | Fishtailing. Water is dense, so a textbook 0.8 diverges — 0.08 keeps it visible and bounded. |
| `ANGULAR_DAMPING`, `RIGHTING_ARM` | How much the hull wobbles and how fast it rights itself. |
| `TETHER_ITERATIONS`, `TETHER_DAMPING` | Rope stiffness. Fewer iterations means a stretchier cable. |
| `PX_PER_M_SLOW`, `PX_PER_M_FAST` | The camera zooms out with speed. This is what sells the velocity. |

After changing anything, run:

```powershell
npm run physics
```

That prints the same measurements as the panel, for every rarity at once, plus
the integration guards. Current numbers on this build:

```
terminal velocity (full thrust) : 33.91 m/s
effective mass (axial)          : 189.5 kg  (dry 168, added 21.5)
buoyancy with depth             : 0m 113N  100m 84N  200m 56N  300m 29N  400m 3N

common (50)  12.5 m | kick  3.1 m/s -> coast 0.7 m @  4.6 m/s | peak 21.7 | over 0.64 m | settle 1.98 s
choice (150) 37.5 m | kick  9.3 m/s -> coast 2.0 m @  9.7 m/s | peak 32.6 | over 1.31 m | settle 2.70 s
gem    (300) 75.0 m | kick 18.6 m/s -> coast 3.7 m @ 16.3 m/s | peak 33.4 | over 1.40 m | settle 3.78 s

framerate independence : 30fps 150.060 m | 60fps 150.060 m | 144fps 150.060 m | spread 0.0001 m
simulation cost        : 0.054 ms per 60 fps frame (0.32% of the frame budget)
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
- **A start that did not take does not burn the week.** If a scored run already
  exists but is still active with no answers on it — a double submit, a refresh
  before the first answer, a retry — the same run is handed back with its clock
  reset, rather than refused. Only a run with an answer on it counts as played.
  Without this, one stray duplicate request locks a player out of the week
  permanently, which is exactly what happened in development: React Strict Mode
  runs effects twice, the second request collided with the row the first had
  just created, and the player saw "you have already played" without answering
  a single question. The client now shares one in-flight request across both
  effect invocations, and the server tolerates the duplicate either way.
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
- The question panel is a bar along the bottom at every size, so the descent gets
  the full width of the window above it. Multiple choice options go two-up once
  there is room, which costs two rows of height instead of four — every row the
  panel does not use is water the player can see.
- Graphik first, so anyone on an Accenture device with it licensed and installed
  gets the real brand font. Everyone else falls to **Plus Jakarta Sans**, the
  executive fallback the guidance names for dense internal tools, and offline to
  Gill Sans MT, which Office puts on every Windows machine. JetBrains Mono carries
  every number so the depth readout does not jitter as it counts. Never Inter,
  Roboto or system-ui.
- Fonts are **self-hosted** from `/public/fonts` (four variable woff2 subsets,
  92 KB total) rather than loaded through `next/font/google`. That keeps Google
  out of the build, which matters because the Google font loader broke outright
  on Next 15.5.29, and it means the page makes no third-party request — so it
  works behind a locked-down corporate proxy and leaks no viewer IP addresses.
- Rarity uses the purple sequential scale, brighter meaning rarer, because rarity
  is a value scale and that is what sequential palettes are for.
- The underwater scene is an illustration layer with its own depth palette:
  desaturated blue-greens, white outlines on dark as the dark-mode illustration
  rules require, grey fills, and purple reserved for the lamp and the thruster.
  Keeping the water desaturated is what lets purple stay the only chroma that
  draws the eye.

---

## Dependencies

`npm audit` reports **0 vulnerabilities**.

Getting there took two steps. The first install pulled **Next 15.3.3, which
carried a critical RCE** (GHSA-9qr9-h5gf-34mp, CVSS 10, React flight protocol
deserialisation) plus several high-severity denial-of-service advisories.
Next 15.5.29 cleared those, but left a high-severity PostCSS path traversal in
the copy bundled inside Next, fixable only by a major version. The project is
now on **Next 16.5.0 and React 19.3.1**, which clears everything.

What the Next 16 upgrade needed, for the record:

- `next lint` is removed, so the (unused) `lint` script went with it.
- Next rewrote `tsconfig.json`: `jsx` must be `react-jsx`, and `.next/dev/types`
  joins the include list.
- **Turbopack is now the default for `next build`**, not just `next dev`. There
  is no custom webpack config here, so nothing had to move.
- `next build` no longer prints bundle sizes.

Nothing else applied: no `middleware.ts` to rename to `proxy.ts`, no `params` or
`searchParams` page props to await, no `cookies()`/`headers()` calls, no
`next/image`, no parallel routes, no experimental flags. The route handlers take
`Request` directly, which is unchanged.

One surprise worth knowing about: **Next 16 writes an `AGENTS.md` into the repo
root** on `next dev` and `next build`, containing instructions aimed at AI coding
agents. Nobody here wrote it, so it is in `.gitignore` and not tracked. Next will
recreate the file on your first build; git will ignore it and the tree stays
clean. Deleting it is pointless — it comes straight back.

## Accessibility

- Body text is 16px minimum; nothing below it.
- Fully keyboard playable: `A`–`D` or `1`–`4` answer a multiple choice question,
  `Enter` submits a deep dive and advances the reveal. Focus rings are visible
  and square.
- The descent canvas is `aria-hidden`; everything it conveys — depth, tier,
  rate — is also live text in the DOM.
- `prefers-reduced-motion` is honoured by both the CSS and the descent scene.
- Sound is on by default and synthesised in WebAudio, so nothing is downloaded
  for it either way. The choice is remembered per browser under
  `deep-tier:sound`, and one button mutes music and effects together.

---

## Music

One of three tracks is chosen at random when a round begins and loops until the
player leaves, so a week of rounds is not a week of the same tune: **Full
ahead** (a brass march), **Step count** (a minor-key training montage) and
**Pressure party** (four on the floor). The chosen track is named on the sound
button.

Nothing is downloaded. Every note is synthesised from oscillators at play time
by `lib/music.ts`, and it loops with no seam, which a trimmed audio file almost
never manages. A score is written as note names and beat offsets; bass lines
and chord pads are derived from the chord of the bar rather than written out.

The brief asked for Star Wars, Rocky and YMCA. Those three are among the most
actively enforced copyrights in music, and a quiz anyone in ANZ or SEA can open
on a link is a public performance rather than private listening, so these are
original pieces written in those three moods. If Accenture holds a licence for
the real recordings, drop the files in `public/music` and list them in
`LICENSED_TRACKS` at the top of `lib/music.ts`; the player prefers that list
over the synthesised set whenever it is not empty, with the same random pick
and the same loop.

Browsers will not start audio until the page itself has been interacted with,
and a click on the home page does not carry across the navigation, so the first
tap or key press inside the round is what actually opens it. Scheduling runs
1.4 s ahead of the playhead because browsers clamp timers to once a second in a
background tab, and a shorter lookahead leaves audible holes the moment a
player switches away to look something up.

---

## What was verified

Run against the local dev server on 2 December 2026:

- `npm run build` — clean, no type errors, on Next 16.5.0 with Turbopack.
- `npm audit` — **0 vulnerabilities**. See **Dependencies** above.
- `npm run playtest` — **37 checks, all passing**: a full scored round, fuzzy
  matching on a typo, gem scoring, score equals the sum of its answers, depth
  equals 0.25 m per point, the one-attempt rule including a case variant,
  a second start before any answer resuming the same run rather than burning
  the week, practice staying unranked, past weeks playable and future weeks
  closed, name and MU validation, unknown run ids and wrong tokens refused, a
  client-posted score ignored, rate limiting firing on one IP and not on
  another, individual ranks contiguous, MU averages recomputed, MUs ranked by
  average not total.
- `npm run physics` — kick, coast, peak rate, overshoot and settle time for each
  rarity, buoyancy against depth, determinism at a fixed step, framerate
  independence across 30/60/144 fps, the backgrounded-tab guard, seabed
  restitution, the free body floating back to the surface, and per-frame cost.
- The tuning panel, in the browser: sliders drive the simulation live, and
  restoring them reproduces the original measurements to the digit (gem: kick
  18.6 m/s, peak 33.5, overshoot 1.40 m, settle 3.78 s — identical before and
  after a round trip through impulse 0.12 / spool 0.9 / brake 1.35). The panel's
  own measurements match the headless harness exactly.
- Played a full scored round in the browser on Next 16: 7 of 7 correct, 1,060
  points, 265.0 m, Tier 4, rank 9 of 27. On an earlier build the simulation
  settled at **268.05 m** against the server's 268.0 m target, having overshot
  to 269.4 m and come back — the descent and the number are the same object.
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
8. **Hull compression is exaggerated.** A real pressure hull barely moves over
   400 m; this one gives up 6% of its volume, which is what takes the probe from
   firmly buoyant at the surface to neutral at the seabed. The mechanism is real,
   the magnitude is a game decision.
9. **The thruster is interrupted by the ballast pulse.** That is the licence
   taken to make rarity readable — without it the controller saturates instantly
   and every rarity looks the same. A real vehicle's ballast and thrust are
   independent.
10. **The share text names rarity tiers but no answers** — "deep dives: common,
   gem" tells a colleague how you did without telling them what to type.
11. **Rate limiting is per process.** On Vercel each serverless instance keeps its
   own counters, so the real limit is looser than the configured one. Fine for an
   internal weekly quiz, not fine for a public one.
12. **Source links point at stable landing pages** rather than deep URLs, so they
    survive the site reorganisations that break citation links.
13. **"Accenture offering" questions describe publicly published positioning**
    only. Nothing in the content file is client-specific or confidential.

---

## Not in v1

Single sign-on, an admin interface, industry-specific tracks, live multiplayer.
