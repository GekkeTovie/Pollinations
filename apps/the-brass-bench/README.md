# The Brass Bench

[![Made with pollinations.ai](https://raw.githubusercontent.com/pollinations/pollinations/main/packages/ui/src/brand/badge-made-with.svg)](https://pollinations.ai/?ref=badge)

**Take a padlock apart, pin by pin — and find out what each part is for.**

The Brass Bench is a browser-only locksmith's workbench built for Pollinations quest
[#24040: Take it apart](https://github.com/pollinations/pollinations/issues/24040). Nell Tumbler has a five-pin
brass padlock on her bench. You open it up layer by layer, meet all twelve parts, read a checked fact card for
each one, ask Nell about it, and finally line up the pins and turn the key yourself.

- **Watch:** https://the-brass-bench.vercel.app (deployment planned; see [Development status](#development-status))
- **Source:** https://github.com/GekkeTovie/the-brass-bench (to be created on submission)
- **Quest:** https://github.com/pollinations/pollinations/issues/24040
- Built by [GekkeTovie](https://tovie.it.com). MIT licence.

![The Brass Bench on desktop](docs/screenshots/desktop.jpg)

## What you can do

- **Take the body off, step by step.** Four bench steps: the whole lock → the cutaway → one pin stack magnified →
  turn the key. Every step has its own drawing and a short, plain explanation.
- **Meet all twelve parts.** Tap a part on the drawing or pick it from the list: shackle, body, keyway, key,
  plug, shear line, key pins, driver pins, pin springs, locking bolts, cam and shackle spring. Each part has a
  fact card with **What it does**, **Without it**, and **True detail**, plus a link to its source.
- **Turn the key.** With the right key in, every pin stack is split exactly at the shear line. Press *Turn the
  key*: the plug turns, the cam swings, both locking bolts slide out of the shackle notches and the shackle
  spring lifts the shackle. Press *Try a wrong key*: the fourth cut is too deep, stack 4 sits low, its driver pin
  still crosses the shear line, and the plug will not budge.
- **Ask Nell.** Nell Tumbler answers questions about the selected part from that part's card only. Questions
  about picking, bypassing or breaking a lock are refused locally, in character, without spending a model call.
  Honest questions about how the parts work (including why the lock stays shut without a key) go through.
  Two trial questions are free in this tab and the count survives a reload; after that you sign in with
  Pollinations Pay and pay from your own Pollen balance.
- **See where the facts come from.** The bench notes list the four written lock references and a short true
  history of the pin-tumbler lock. No AI-generated pictures are used for the teaching: the drawings are
  hand-coded schematic SVGs, labelled as schematics.

## The cast

| Who | Role |
| --- | --- |
| **Nell Tumbler** | Locksmith, thirty years at the bench. Plain-spoken, exact, kind to apprentices. She explains how locks are built and used — never how to get past one you do not own. |
| **The padlock** | A five-pin brass pin-tumbler padlock with a hardened steel shackle, two locking bolts, a cam and a shackle spring. |

## How Pollinations is used

Pollinations is the only backend. Hosting is static Vercel; there is no server, database or function of our own.
The browser talks directly to two Pollinations surfaces:

| Purpose | Endpoint | Notes |
| --- | --- | --- |
| Sign in / pay | `https://enter.pollinations.ai/authorize`, `/api/oauth/token`, `/api/oauth/userinfo` | OAuth 2.0 authorization code with PKCE (`S256`). |
| Nell's answers | `POST https://gen.pollinations.ai/v1/chat/completions` | Plain text chat completion. One call per question, no hidden retries. |

Model: **`openai/gpt-5.4-nano`** — the default Quest-credit text model (`paid_only: false`). Each question to Nell
is one call with `max_tokens: 220`, `temperature: 0.35` and `reasoning_effort: "minimal"`. Answers are cleaned of
markdown and capped at 95 words. No image, audio or embedding model is ever called, so the complete default
experience runs on Quest credit; there are no paid-only features.

### Keeping the facts true

- The twelve fact cards and four sources live in [`src/data/lockParts.ts`](src/data/lockParts.ts) and are mirrored
  in [`community/lock-bench-fact-pack.md`](community/lock-bench-fact-pack.md).
- Nell's system prompt carries **only the card of the selected part** and tells her to say so plainly when the card
  cannot answer a question. See [`community/nell-guide.md`](community/nell-guide.md).
- The drawing is deterministic, hand-coded SVG with geometry driven by `src/engine/lock.ts`. No image model ever
  draws a lock part, so the app cannot show an invented component.
- A local picking guard (`isPickingQuestion`) refuses how-to-get-in questions before any network call (picking,
  raking, shimming, bumping, drilling, breaking in, forcing, or opening/unlocking/getting past a lock without a
  key). It only matches how-to phrasing, so honest mechanism questions pass straight through to Nell.

### Sign-in and payment

- **Sign in with Pollinations** starts `https://enter.pollinations.ai/authorize` with `response_type=code`,
  `scope=profile usage`, `models=text`, `budget=3`, `expiry=7`, a per-login `state`, and an `S256` code challenge.
  The redirect URI is the current origin plus pathname, with no query or hash.
- A publishable App Key can be supplied at build time as `VITE_POLLINATIONS_APP_KEY=pk_…`; it is sent as
  `client_id`. Without it, sign-in still starts and shows the site's hostname. **Never put a secret `sk_…` key in
  this frontend.**
- The callback `?code=…&state=…` is handled once in `src/main.tsx` before React mounts, so StrictMode cannot
  exchange the code twice. The access token lives only in `sessionStorage` for the tab, is sent only to
  Pollinations, and ends with the session. No token reaches our hosting, logs, URLs or `localStorage`.
- **Trial mode:** two questions to Nell per tab work without signing in; the count is kept in `sessionStorage`
  (`app_trial_v1`), so a reload does not hand out a fresh pair. After that (or when the free trial line answers
  HTTP 401), the sign-in gate opens and explains Pollinations Pay.
- The question draft, the selected part and the trial count survive a reload and the OAuth redirect in
  `sessionStorage`; nothing else is stored.

## Open for the community

Everything that makes the bench is plain text in this repo:

- [`community/lock-bench-fact-pack.md`](community/lock-bench-fact-pack.md) — all twelve fact cards, their sources
  and the short history note, ready to correct, extend or translate. The app's `src/data/lockParts.ts` must stay
  in step with it; a unit test checks the structure.
- [`community/nell-guide.md`](community/nell-guide.md) — Nell's full rules, the system prompt template, the local
  picking guard and the trial/sign-in behaviour.
- [`src/components/BenchDiagram.tsx`](src/components/BenchDiagram.tsx) — three hand-coded schematic SVGs (whole
  lock, cutaway, pin stack) with tappable parts. Remix them for another everyday object.

If you find a mistake in a fact card, or you take another everyday thing apart, open a PR or fork the format.

## Run locally

Needs Node 20 or newer.

```bash
npm install
npm run dev        # http://localhost:3010
npm run typecheck  # tsc -b --pretty false
npm test           # vitest run
npm run build      # tsc -b && vite build  -> dist/
npm run preview    # serves dist/ on http://localhost:4194
```

### Browser smoke test

`e2e/smoke.mjs` starts the preview server, drives Chromium with Playwright at 1280×900 and 390×844, fails on any
console error or page error, and writes JPEG screenshots to `docs/screenshots/`.

```bash
npm run build
npm run e2e
```

In this cloud workspace Playwright and Chromium live outside the app folder, so the script runs with:

```bash
FONTCONFIG_FILE=/tmp/fonts.conf \
LD_LIBRARY_PATH=/tmp/sysroot/usr/lib/x86_64-linux-gnu:/tmp/sysroot/lib/x86_64-linux-gnu \
NODE_PATH=/tmp/pw/node_modules \
node e2e/smoke.mjs
```

## Tests

`npm test` runs 44 unit tests in four files:

- `src/engine/lock.test.ts` — pin-stack geometry: five stacks, the right key splits every stack at the shear line
  and leaves the plug free; the wrong key blocks on stack 4 only because its fourth cut is too deep; spring spans;
  the key cut profile; the turn state machine and its status copy.
- `src/engine/nell.test.ts` — bench card, Nell's rules, message history cap, local picking guard (refusals and
  honest questions, including "without the key" questions that must pass), answer cleaning and word cap, the
  request shape (free model, token optional, `max_tokens`, `temperature`, `reasoning_effort`, no JSON mode), error
  copy, trial label.
- `src/engine/trial.test.ts` — the tab-only trial counter: round trip through `sessionStorage`, clamping, corrupt
  values, and blocked or missing storage.
- `src/data/lockParts.test.ts` — twelve numbered parts with unique ids, full cards, real https sources, stage
  coverage, four parts on the whole lock and eleven in the cutaway, focus parts, history note.

The browser smoke test (`e2e/smoke.mjs`, 100 checks) covers:

1. **Signed-out desktop:** the whole lock opens on the shackle card; tapping the key on the drawing opens its fact
   card; the cutaway step lists eleven parts; selecting the shear line shows its card and source; a picking
   question is refused without a model call; an honest question about working without a key is not refused; two
   trial questions succeed against a stubbed chat endpoint (model `openai/gpt-5.4-nano`, no Authorization header,
   part card in the system prompt, no JSON mode, token usage shown); the third opens the gate (focus moves to its
   close button; Escape closes it and returns focus to Ask Nell); the OAuth URL carries code + PKCE S256,
   `scope=profile usage`, `models=text`, `budget=3`, `expiry=7`, state, the right `redirect_uri`, and no secret;
   zero console errors.
2. **Cutaway, pin stack and turning:** tapping the driver pin on the magnified drawing opens its card; the right
   key opens the lock with visible transforms on shackle, bolts and cam; the wrong key draws stack 4 blocked
   (`BLOCKED`) with the "fourth cut is too deep" explanation; turning it anyway reports "It will not budge"; all
   twelve parts can be met; the footer credit links to `https://tovie.it.com`; zero console errors.
3. **Trial survives a reload:** after two trial questions the counter is kept in `sessionStorage` (never
   `localStorage`); a reload still shows "Trial used up" and a third question opens the trial gate with no extra
   keyless request; zero console errors.
4. **Honest 401:** when the keyless endpoint answers 401, the gate opens with "the free trial line is closed right
   now", exactly one call is made, no page errors.
5. **Signed-in (stubbed endpoint):** the chip shows the session user; the token lives in `sessionStorage` only; one
   call carries the Bearer token and only the selected key card; the answer appears in the thread; zero console
   errors.
6. **Mobile 390×844:** tapping the brass shoulder of the body opens its card; walking to the turn step and turning
   the key opens the lock; no horizontal overflow; every visible button is at least 32 px high; zero console
   errors.
7. **Anonymous probe:** a fresh keyless chat call from Node records HTTP 401 today.

Screenshots in `docs/screenshots/`: `desktop.jpg`, `desktop-cutaway.jpg`, `desktop-turn.jpg`, `desktop-ask.jpg`,
`mobile.jpg`, `mobile-workbench.jpg`, `mobile-turn.jpg`.

## Development status

Checked in this workspace on 2026-12-28:

- `npm run typecheck`, `npm test` (44/44), `npm run build` and the browser smoke test (100/100) pass.
- The cutaway, pin-stack drawing, turn animation, parts list, fact cards, the reload-proof trial counter and the
  trial/sign-in gate were exercised in real Chromium on desktop and a 390×844 mobile viewport with zero console
  errors.
- **Anonymous live model calls do not work from this workspace.** A fresh keyless request to
  `gen.pollinations.ai/v1/chat/completions` returns HTTP 401 (`A valid API key is required`); the probe in
  `e2e/report.json` records this. That is why the trial path is labelled and why the 401 path opens the sign-in gate.
- **Not verified:** a real signed-in question against the live model (answer quality, latency, actual token use and
  cost), a real OAuth token exchange and payment, and a live deployment. Those paths were tested against a stubbed
  endpoint and with unit tests only.
- Not tested in Firefox or Safari; the app uses standard SVG, CSS transforms and `AbortSignal.any`.

## Project structure

```text
src/
  App.tsx                     bench state, stages, turn state machine, sign-in gate, ask flow
  components/BenchDiagram.tsx WholeLock, Cutaway and PinStack schematics with tappable parts
  components/FactCard.tsx     the paper fact card for the selected part
  components/AskNell.tsx      the Ask Nell box (thread, trial label, errors, refusal)
  engine/api.ts               Pollinations client
  engine/oauth.ts             Pollinations Pay OAuth code + PKCE, draft storage
  engine/lock.ts              pin-stack geometry, spring paths, key cut profile, turn states
  engine/nell.ts              Nell's rules, bench card, picking guard, answer cleaning, request
  engine/trial.ts             tab-only trial counter (sessionStorage)
  data/lockParts.ts           twelve parts, four stages, four sources, history note
community/                    open fact pack and Nell guide
e2e/smoke.mjs                 Playwright browser smoke test (+ report.json)
docs/screenshots/             JPEG screenshots from the smoke test
```
