# Between Two Words

[![Made with pollinations.ai](https://raw.githubusercontent.com/pollinations/pollinations/main/packages/ui/src/brand/badge-made-with.svg)](https://pollinations.ai/?ref=badge)

**Find the word that sits between two words.**

Between Two Words is a browser-only daily game played with word embeddings, built for Pollinations
quest [#23936: A game played with embeddings](https://github.com/pollinations/pollinations/issues/23936).
Each UTC day the Cartographer pins three pairs of anchor words on a map of meanings and buries one
secret word under the hill. Find a word that sits between each pair, then dig out the buried word.
Every judgement comes from real Pollinations embeddings.

- **Play:** https://between-two-words.vercel.app
- **Source:** https://github.com/GekkeTovie/between-two-words
- **Quest:** https://github.com/pollinations/pollinations/issues/23936
- Built by [GekkeTovie](https://github.com/GekkeTovie). MIT licence.

![Between Two Words final map on desktop](docs/screenshots/desktop.jpg)

## What you can do

- **Sign in with Pollinations Pay** and get the same daily map as everyone else on this UTC date.
  Before signing in you can read the rules, the worked example and today's sealed sheet for free.
- **Cross three bridges.** Two anchors are pinned (for example `rain` and `letter`). Write the word
  that sits between them in meaning. Five tries per bridge; 72 or more crosses it. The chart draws
  every pin on the slope up to the midpoint, so you can see how close you are.
- **Dig for the buried word.** Seven digs. Every guess reads colder or warmer (glacial → blazing) and
  tells you whether it is your closest dig so far. The ring map places your dig on the ring that
  matches its closeness. Finding the exact word scores most.
- **Unroll the final map.** A tally of all four legs, a total out of 400, a Cartographer's note, your
  record (maps drawn, best, average, day streak, longest streak) and a spoiler-free share card you can
  copy with one button.
- **Come back tomorrow.** The deck rotates one map per UTC day, so your streak can continue. Today's
  sheet is saved in `localStorage` as you play, so a reload or a sign-in round trip does not lose it.
- **Try it on a phone.** The layout is single-column on phones: question, chart, input and log follow
  each other. There is no horizontal scrolling.

## The map room

Every word is a place, and words that mean alike lie close together. **The Cartographer**, keeper of
the map room, hands you the daily chart. The Cartographer does not judge by taste; the ridge on the
chart is wherever the meaning really lies, measured by Pollinations.

## How the scoring works

The full rulebook, with the formula and every threshold, is in
[`community/scoring.md`](community/scoring.md).

- **Bridge:** a guess is scored on its cosine to the unit midpoint of the two anchor directions,
  multiplied by a balance factor so a word that only hugs one anchor cannot pass. The result maps
  linearly to 0–100; 72 crosses the bridge.
- **Buried word:** cosine to the sealed word, reported as a temperature and a number out of 100.
  Exact match solves it: 100 points in one dig down to 20 in seven.
- Repeats and anchor words are free. Invalid input (numbers, one letter, more than three words) is
  refused locally and costs nothing.

## How Pollinations is used

Pollinations is the only backend. Hosting is static Vercel; there is no server, database or function
of our own. The browser talks directly to three Pollinations surfaces:

| Purpose | Endpoint | Notes |
| --- | --- | --- |
| Sign in / pay | `https://enter.pollinations.ai/authorize`, `/api/oauth/token`, `/api/oauth/userinfo` | OAuth 2.0 authorization code with PKCE (`S256`). |
| Word vectors | `POST https://gen.pollinations.ai/v1/embeddings` | `openai/text-embedding-3-small`, needs the player's key. |

### Requests and cost

One day makes at most **two kinds of request**:

1. **One batch for the day's seven words** (six anchors and the buried word) when the map is opened.
2. **One word per new guess.** Anchors and earlier guesses come from the local vector cache
   (`localStorage`, keyed by model and word), so they cost nothing and make no request. There are no
   hidden retries and no background calls.

Prices are from the live `GET https://gen.pollinations.ai/models` list, checked **2026-12-23**:

| Item | Access on that date | List price |
| --- | --- | --- |
| `openai/text-embedding-3-small` | Quest credit (`paid_only: false`) | `promptTextTokens: 0.000000015` USD per token, about **$0.015 per million tokens** |

A whole day is roughly 25 short words — a few dozen tokens. At that list price a day costs far less
than one US cent. **This is an estimate; live usage and a live payment have not been measured yet**
(see [Development status](#development-status)).

### Sign-in and payment

- **Sign in with Pollinations** opens `https://enter.pollinations.ai/authorize` with
  `response_type=code`, `scope=profile usage`, `models=text,embedding`, `budget=3`, `expiry=7`, a
  per-login `state`, and an `S256` code challenge. The redirect URI is the current origin plus
  pathname, with no query or hash.
- A publishable App Key can be supplied at build time as `VITE_POLLINATIONS_APP_KEY=pk_…` and is sent
  as `client_id`. Without it, sign-in still starts and the consent screen shows this site's hostname.
  **Never put a secret `sk_…` key in this frontend.**
- The callback `?code=…&state=…` is handled once in `src/main.tsx` before React mounts, so StrictMode
  cannot exchange the code twice. The code is exchanged at `/api/oauth/token` with the PKCE verifier;
  the player's name comes from `/api/oauth/userinfo`.
- The access token lives only in this tab's `sessionStorage`, is sent only to
  `gen.pollinations.ai`, and expires with the session (there is no refresh token). No token reaches
  our hosting, logs, analytics or a URL. There is no `localStorage` token, no third-party script, no
  analytics and no cookies.
- Every embedding request is billed to the player's own Pollinations balance through Pollinations Pay.
  The default (and only) model runs on Quest credit.

## Open for the community

- **[`community/puzzle-deck.json`](community/puzzle-deck.json)** — the daily map deck: 32 days,
  96 anchor pairs and 32 buried words, with `gentle` / `tricky` / `wild` tags. It is plain JSON under
  CC BY 4.0. Add a day object to the end of `days` to extend the deck; keep the order so past days
  stay the same for everyone. The app reads the file directly and the tests check it (three bridges
  per day, no repeated word inside a day, valid ids and tags). Nobody has to edit app code.
- **[`community/scoring.md`](community/scoring.md)** — the complete formula, temperature bands,
  points and the reasons for them. If you measure better calibration constants for
  `text-embedding-3-small`, that file is the place to argue for them.
- The `difficultyTags` in the deck (gentle, tricky, wild) are a label for players; they do not change
  the score.

## Run locally

Needs Node 20 or newer.

```bash
npm install
npm run dev        # http://localhost:3006
npm run typecheck  # tsc -b
npm test           # vitest run
npm run build      # tsc -b && vite build
npm run preview    # serves dist on http://localhost:4186
```

### Browser smoke test

`e2e/smoke.mjs` runs the production build in Chromium with Playwright at desktop (1280×900) and
phone (390×844) widths. In this environment Playwright and its Chromium come from the shared VM
paths; elsewhere just `npm i -D playwright && npx playwright install chromium` and run
`npm run e2e`:

```bash
NODE_PATH=/tmp/pw/node_modules node e2e/smoke.mjs
```

In the container it also needs the system libraries and fonts the VM provides:

```bash
LD_LIBRARY_PATH=/tmp/sysroot/usr/lib/x86_64-linux-gnu:/tmp/sysroot/lib/x86_64-linux-gnu \
FONTCONFIG_FILE=/tmp/fonts.conf NODE_PATH=/tmp/pw/node_modules node e2e/smoke.mjs
```

The smoke test:

- checks the signed-out landing, rules, worked example, the sealed sheet and the real OAuth authorize
  URL (captured at the network boundary; `code_challenge_method=S256`, `scope=profile usage`,
  `models=text,embedding`, budget 3, expiry 7, redirect URI, matching pending verifier and state);
- injects a fake tab token and stubs `POST /v1/embeddings` with deterministic vectors, then plays a
  whole day at desktop and phone widths: anchor word free guess, invalid input, perfect bridge,
  one-sided bridge (score 0), partial bridge (score 30), bridge closing after five tries, free
  duplicate, buried-word ranks and temperatures, blazing-but-not-solved, found in four digs, final
  tally 290 / 400, share grid, clipboard copy, stats and reload persistence with no extra calls;
- checks zero console errors, zero page errors, no horizontal overflow at every stage, and tap
  targets of at least 32px on phones;
- records the day it ran (2026-12-23, Day 5) and writes `e2e/report.json`.

Screenshots from the last run are in [`docs/screenshots/`](docs/screenshots/):
`desktop-landing.jpg`, `desktop-play.jpg`, `desktop.jpg`, `mobile-landing.jpg`, `mobile-play.jpg`,
`mobile.jpg`.

## Tests

`npm test` runs 54 unit tests in five files:

- `src/engine/game.test.ts` — vector normalisation, dot product, cosine, midpoint vector, opposite
  and zero vectors, bridge score curve (perfect 100, one-sided 0, pass mark 72, floor and ceiling,
  monotonic), labels, word input rules, free duplicate and anchor guesses, five-try closing, phase
  flow, buried temperatures and bands, ranks, closest-yet, exact match, points per dig, miss after
  seven, totals, Cartographer notes.
- `src/engine/deck.test.ts` — deck size (≥ 30 days, ≥ 60 anchor pairs, ≥ 30 buried words), deck
  structural checks, UTC date keys, malformed keys, day offsets, same-date-same-map, rotation and
  wrap-around, pre-epoch dates, year boundary, seven words per day, no repeated word within a day.
- `src/engine/vectors.test.ts` — vector cache round trip, corrupt/blocked storage, one batched
  request for missing words, cache hits making no request, no mutation of the old cache, key
  requirement, wrong-size responses, 401 mapping, out-of-order API rows.
- `src/engine/share.test.ts` — share grid lines and marks, hidden answers, buried line while open,
  stats recorded once per date, streaks across consecutive and skipped UTC days, average.
- `src/engine/chart.test.ts` — pin positions at crest and baseline, left/right lean, bounds and
  determinism, consistency with `measureBridge`, anchor and centre coordinates, buried ring radius
  and angle determinism, solved pin at the centre.

## Project structure

```text
community/
  puzzle-deck.json      daily maps (32 days, 96 bridges, 32 buried words) — CC BY 4.0
  scoring.md            formula, bands, points and reasons
docs/screenshots/       desktop and phone screenshots from the smoke run
e2e/smoke.mjs           Playwright browser test + e2e/report.json
public/favicon.svg      compass mark
src/
  main.tsx              handles the OAuth callback before React mounts
  App.tsx               landing, map room door, state and Pollinations calls
  styles.css            parchment map-room design, responsive rules
  components/
    Charts.tsx          compass rose, bridge chart, buried ring chart (SVG)
    GameBoard.tsx       bridge and buried-word rounds, guesses, results
    FinalMap.tsx        tally, share card, stats
  data/content.ts       world copy, rules, worked example
  engine/
    api.ts              Pollinations client (chat, embeddings, images, audio, Exa)
    oauth.ts            Pollinations Pay sign-in with PKCE
    deck.ts             deck types, daily selection, deck checks
    game.ts             vector math, scoring, input rules, state transitions
    vectors.ts          embedding cache and batched requests
    storage.ts          localStorage helpers for the day and stats
    stats.ts            record, streaks, average
    share.ts            spoiler-free share text
    chart.ts            pin and ring positions for the SVG charts
```

## Stack

React 19, Vite 8, TypeScript 7, Vitest 5 and plain custom CSS. Fonts: Fraunces Variable and Atkinson
Hyperlegible Next (self-hosted via `@fontsource-variable`). No UI framework, no analytics, no
third-party scripts.

## Development status

Checked on 2026-12-23 in this workspace:

- `npm run typecheck` passes.
- `npm test` passes: 54/54.
- `npm run build` passes.
- `npm run e2e` (production build, Chromium, desktop + phone) passes: **132/132 checks**, zero console
  errors and zero page errors. Screenshots in `docs/screenshots/` were viewed and the layout was
  adjusted after that review (phone masthead, example chart fit, formula scroller).

What was **live** (real requests to Pollinations):

- OAuth discovery document `https://enter.pollinations.ai/.well-known/oauth-authorization-server`
  answered HTTP 200 with `authorization_endpoint: https://enter.pollinations.ai/authorize` and
  `token_endpoint: https://enter.pollinations.ai/api/oauth/token`.
- The authorized endpoints match the URLs the app's sign-in code uses.
- A keyless `POST https://gen.pollinations.ai/v1/embeddings` answered HTTP 401 "A valid API key is
  required", which confirms that embeddings need the player's signed-in key. The app handles that
  response with a sign-in message.

What was **not** live (and how it was tested instead):

- **No Pollinations key or account was available in this environment.** Every embedding response
  during the browser tests came from a deterministic stub injected with `page.route` (vectors on
  orthogonal axes chosen so the expected scores are exact). A real OAuth token exchange, a real
  signed-in play and a real payment were not exercised; only the authorize URL, the pending PKCE
  record and the callback handler code are covered.
- **Live embedding scores were not measured.** The scoring curve (0.35 → 0, 0.62 → 100, pass mark 72)
  is a reasoned calibration for `text-embedding-3-small`, checked by unit tests against synthetic
  vectors. Real-word distribution and difficulty tags should be reviewed after the first signed-in
  play.
- The keyless trial idea from the brief was dropped: today `gen.pollinations.ai` refuses browser
  requests without a key, so the game is sign-in-first and the landing page offers a clearly labelled
  hand-made worked example instead of fake live scores.
- Sign-in with an App Key was not tested end to end: no App Key is configured. Without one the
  consent screen shows the site's hostname.
- The quest describes the buried word as returning a "cosine rank". Because there is no server or
  leaderboard, the rank shown is among your own digs so far plus "closest yet"; it is not a ranking
  against other players.
- WebKit/Firefox were not tested; only Chromium. Clipboard copy was tested in Chromium with
  clipboard permission granted; without permission the UI shows a fallback message.
