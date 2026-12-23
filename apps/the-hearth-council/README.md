# The Hearth Council

[![Made with pollinations.ai](https://raw.githubusercontent.com/pollinations/pollinations/main/packages/ui/src/brand/badge-made-with.svg)](https://pollinations.ai/?ref=badge)

**One question. Six voices around a round table by the fire.**

The Hearth Council is a browser-only advice parlour built for Pollinations quest
[#23940: A council of voices answers your question](https://github.com/pollinations/pollinations/issues/23940).
You bring one real-life question to the round table at the Lighthouse Inn. Five regulars answer from
the lives they have lived, one after another. Then the Keeper draws the threads together: what the
table agrees on, where it splits, and one thing worth trying this week.

- **Play:** https://the-hearth-council.vercel.app
- **Source:** https://github.com/GekkeTovie/the-hearth-council
- **Quest:** https://github.com/pollinations/pollinations/issues/23940
- Built by [GekkeTovie](https://github.com/GekkeTovie). MIT licence.

![The Hearth Council landing page](docs/screenshots/desktop.jpg)

![A full council around the table](docs/screenshots/desktop-council-full.jpg)

## What you can do

- **Ask once.** Write a real question up to 240 characters, or tap one of five example chips. The
  question is checked locally before any model call is made.
- **Choose the table.** Seat 3 to 5 regulars by tapping their seat around the round table or their
  card in the picker. The Keeper always takes the chair and always speaks last. The table refuses to
  drop below three regulars.
- **Read the council.** Each regular answers in turn with a paper card that appears as the answer
  arrives. Answers are cleaned and held to 2 to 4 spoken sentences and at most 90 words; no lists,
  no markdown. The Keeper card follows with three blocks: *The common thread*, *Where the table
  splits*, *One thing to try this week*, and a closing line.
- **Hear the table** (optional, signed in). Plays each answer aloud in turn with a different
  `openai/tts-1` voice per regular. Each card also has its own **Hear this** button. Silence stops
  playback. Spoken answers are billed to the player too.
- **Read a specimen council for free.** Before signing in, anyone can load a hand-written specimen
  council (four regulars and the Keeper, written in advance by the author). It is labelled as a
  specimen, makes zero network calls, is never saved to the shelf and adds nothing to the cost line.
- **Come back to earlier councils.** The last five live councils stay in this browser's `localStorage`
  and can be reopened from *Earlier at the table* without calling the model again.
- **See what it cost.** After a live council the footer shows the real call count, prompt and
  completion tokens returned by Pollinations, and the cost at list prices for that date.
- **Failed turns are honest.** If the session ends, a model reply is unusable, or the Keeper's note
  arrives malformed twice, the table stops, says what happened, and offers **Try again** when it can.
  Partial answers stay on screen; the question stays in the box.

## The cast

| Seat | Name | Role | How they answer | Speech voice |
| --- | --- | --- | --- | --- |
| 1 | **Ilse** | the Ferrywoman (52) | Practical, plain, one clear next step; pictures from the water and the morning fog. | `sage` |
| 2 | **Brother Ansel** | the Philosopher (61) | Gentle and exact; names what the asker is really asking before he advises. | `onyx` |
| 3 | **Nia** | the Bowler (29) | Blunt and funny on purpose; the joke lands on the point, never on the asker. | `nova` |
| 4 | **Old Tobias** | the Harbour Watchman (74) | Cautious and steady; remembers how it went the last time. | `fable` |
| 5 | **Rook** | the Messenger (22) | Hopeful, fast, concrete; one small step the asker could take this week. | `echo` |
| chair | **The Keeper** | takes the chair (45) | Does not argue a side; says what the table agrees on, where it splits, and one thing to try. | `shimmer` |

The full persona cards and the seven house rules are in
[`community/voices.json`](community/voices.json) and [`community/house-rules.md`](community/house-rules.md).
The app keeps the same data in [`src/data/voices.ts`](src/data/voices.ts) and
[`src/engine/council.ts`](src/engine/council.ts).

## How Pollinations is used

Pollinations is the only backend. Hosting is static (Vercel); there is no server, database or function
of our own. The browser talks directly to three Pollinations surfaces:

| Purpose | Endpoint | Notes |
| --- | --- | --- |
| Sign in / pay | `https://enter.pollinations.ai/authorize`, `/api/oauth/token`, `/api/oauth/userinfo` | OAuth 2.0 authorization code flow with PKCE (`S256`). |
| Voices and the Keeper | `POST https://gen.pollinations.ai/v1/chat/completions` | OpenAI-compatible chat completions; the Keeper call adds `response_format: { "type": "json_object" }`. |
| Hear the table (optional) | `POST https://gen.pollinations.ai/v1/audio/speech` | `openai/tts-1`, one distinct voice per seat. |

### Models and cost per council

Prices are USD per million tokens from the live `GET https://gen.pollinations.ai/models` list, checked
**2026-12-23**.

| Job | Model | Access on that date | Price | Limits in this app |
| --- | --- | --- | --- | --- |
| Regulars and Keeper | `openai/gpt-5.4-nano` | Quest credit (`paid_only: false`) | $0.15 prompt / $0.9375 completion per million tokens | Regular: 320 output tokens, temperature 0.8, `reasoning_effort: minimal`. Keeper: 700 output tokens, temperature 0.5, JSON object. |
| Spoken answers (optional) | `openai/tts-1` | Quest credit (`paid_only: false`) | per generated audio token (see the live list) | One request per answer or Keeper block; voices `sage`, `onyx`, `nova`, `fable`, `echo`, `shimmer`. |

- One live council makes exactly **one call per voice**: the seated regulars, then the Keeper. With the
  default four regulars that is 5 calls; with all five regulars, 6 calls.
- The only retry is the Keeper's JSON shape: a malformed or incomplete note is retried once.
  Nothing else is retried behind the asker's back.
- The regulars run one after another so each card can appear as its answer arrives. This keeps the
  order and the paper-card reveal honest; it also means a council takes roughly half a minute.
- Cost arithmetic, shown in the footer: `(prompt_tokens × 0.15 + completion_tokens × 0.9375) / 1,000,000`
  USD. Example arithmetic: 2,120 prompt + 420 completion tokens = **$0.00071**.
- The footer counts text tokens only. Spoken answers are billed separately at the tts-1 audio price
  and are not included in that line.

### Sign-in and payment

- **Sign in with Pollinations** starts `https://enter.pollinations.ai/authorize` with
  `response_type=code`, `scope=profile usage`, `models=text,audio`, `budget=3`, `expiry=7`, a fresh
  per-login `state` and an `S256` PKCE challenge. The redirect URI is the current origin plus
  pathname, with no query or hash.
- A publishable App Key can be supplied at build time as `VITE_POLLINATIONS_APP_KEY=pk_…`; it is sent
  as `client_id`. Without it, sign-in still starts and the consent screen shows the site's hostname.
  **Never put a secret `sk_…` key in this frontend.**
- The callback `?code=…&state=…` is handled once in `src/main.tsx` before React mounts, so StrictMode
  cannot exchange the code twice. The code is exchanged at `/api/oauth/token` with the PKCE verifier.
  The player's name comes from `/api/oauth/userinfo`.
- The access token lives only in `sessionStorage` for the tab, is sent only to Pollinations, and
  expires with the session (there is no refresh token). No token reaches our hosting, logs or URL.
- The question is kept as a draft in `sessionStorage` while sign-in redirects away and back.
- **Every live call is billed to the player's own Pollinations balance.** The default models are
  Quest-credit models; no paid-only model is used anywhere.

### Why there is no anonymous trial

On **2026-12-23** a fresh anonymous `POST /v1/chat/completions` from the browser got **HTTP 401**
(`A valid API key is required`). A few earlier anonymous probes had returned 200 for an identical
cached prompt; any fresh prompt without a key failed. The live table therefore requires sign-in, and
the signed-out experience is the hand-written specimen council instead of a failing trial call. The
smoke test records this probe in `e2e/report.json` (`anonymousProbe`).

## Open for the community

Two things here are meant to be copied, changed and reused (MIT):

- **[`community/voices.json`](community/voices.json)** — six voice cards for any multi-voice app:
  name, role, seat, blurb, `ttsVoice`, accent colour, emblem name and the full persona prompt,
  plus the seven house rules. The idea is "one question, several lives, one fair chair" — drop the
  lighthouse for your own place and keep the rules.
- **[`community/house-rules.md`](community/house-rules.md)** — the council protocol in plain words:
  seating order, the 90-word answer contract, the Keeper JSON schema and validation, the one-retry
  rule, the cost formula, the speech voice map and the colour/type recipe.

There is also a ready-made **[specimen council](src/data/specimen.ts)** with four written answers and
a Keeper note: a worked example of the output shape that costs nothing to run.

Ways to build on it:

1. Add a seventh regular to `voices.json` and `src/data/voices.ts`.
2. Reuse the persona cards in a Discord bot, a CLI or a different front end.
3. Translate the seven house rules into another language and keep the JSON contract.
4. Share your council as a pull request that extends `community/voices.json`.

## Run locally

```bash
cd the-hearth-council
npm install
npm run dev        # http://localhost:3005
npm run typecheck  # tsc -b
npm test           # vitest run (46 tests in 3 files)
npm run build      # tsc -b && vite build
npm run preview    # serves dist on http://localhost:4176
```

Optional: `VITE_POLLINATIONS_APP_KEY=pk_... npm run build` to attribute traffic to a Pollinations App
Key (and earn developer credit, if enabled on the key).

### Browser smoke test

`e2e/smoke.mjs` drives the built app with Playwright (Chromium). It covers:

1. **Signed-in desktop (1280×900)** with a stubbed chat endpoint: full 6-voice council, answer order,
   Keeper blocks, Bearer token on every call, cost line, seat toggles and the three-regular minimum,
   a saved council restored from the shelf without extra calls, and a second live council filling the
   shelf. Zero console errors.
2. **Signed-out visitor:** specimen council loads with zero Pollinations requests and is labelled as a
   specimen; audio is gated behind sign-in with zero requests; pressing **Sign in to ask the table**
   (and the header **Sign in**) starts the OAuth code flow with PKCE and every expected parameter, and
   sends no chat request.
3. **Signed-in mobile (390×844):** the whole flow, no horizontal overflow, no tap target under 36 px,
   zero console errors.
4. **Anonymous probe:** one fresh keyless browser call, recorded for the record (401 on 2026-12-23).

Screenshots in `docs/screenshots/` are produced by the same run. In this project's cloud VM,
Chromium runs against a local library sysroot; the exact command is in the header comment of
`e2e/smoke.mjs`. On a normal machine with Playwright installed:

```bash
npm run build
node e2e/smoke.mjs
```

## Development status (23 December 2026)

What was checked here:

| Check | Result |
| --- | --- |
| `npm run typecheck` (`tsc -b --pretty false`) | Passes. |
| `npm test` (`vitest run`) | 46 tests in 3 files pass: seating/order, question and answer guards, word cap, Keeper JSON validation and truncation, one-retry rule, cost maths, speech voice map, OAuth URL and PKCE shape, saved shelf, specimen validity. |
| `npm run build` | Passes; `dist/` is a static bundle. |
| Browser smoke, signed-in desktop (stub chat) | Passes; 6 calls in order `ilse, ansel, nia, tobias, rook, keeper`; shelf restore and second council pass; 0 console errors. |
| Browser smoke, signed-out + specimen + sign-in | Passes; specimen with 0 network calls; audio gate holds; authorize URL has `code_challenge_method=S256`, length 43, `scope=profile usage`, `models=text,audio`, `budget=3`, `expiry=7`, no `sk_`; 0 chat calls. |
| Browser smoke, mobile 390×844 | Passes; 4 regulars + Keeper; no overflow; 0 console errors; smallest tap target ≥ 36 px. |
| Screenshots | `docs/screenshots/desktop.jpg` (88 KB), `desktop-council.jpg`, `desktop-council-full.jpg`, `mobile.jpg`, `mobile-form.jpg`, `mobile-council.jpg`, `mobile-council-full.jpg` — each under 250 KB. |
| Anonymous chat probe | HTTP 401 without a key (see above). |

What was **not** checked here, and why:

- **A live signed-in council against the real API.** This workspace had no Pollinations key, so the
  full council, Keeper and cost line were exercised in the browser against a stub endpoint, and the
  request shape and token handling are covered by unit tests. The first real run should be watched by
  the author with their own key.
- **Live audio playback (`openai/tts-1`).** The request builder, voice map and the sign-in gate are
  tested; no real TTS recording has been generated here, and no real audio has been heard.
- **A real payment flow.** Sign-in was verified up to the authorize redirect (intercepted); the token
  exchange and a real spend from a Pollinations balance were not run here.
- **A deployed Vercel build.** The app builds to `dist/` and is ready for static hosting.

## Project structure

```text
the-hearth-council/
├─ community/
│  ├─ voices.json          six open voice cards + house rules
│  └─ house-rules.md       council protocol, Keeper schema, cost formula
├─ docs/screenshots/       desktop + mobile evidence from e2e/smoke.mjs
├─ e2e/
│  ├─ smoke.mjs            Playwright smoke test (stubbed + signed-out + mobile + probe)
│  └─ report.json          last recorded run
├─ public/favicon.svg      the candle-and-flame mark
├─ src/
│  ├─ App.tsx              page, form, council stage, audio player, notices
│  ├─ main.tsx             handles the OAuth callback before React mounts
│  ├─ styles.css           firelit cellar theme (burgundy, ember, cream, Fraunces + Atkinson)
│  ├─ components/
│  │  ├─ Emblem.tsx        six hand-drawn SVG emblems
│  │  ├─ RoundTable.tsx    interactive round table with six seats
│  │  ├─ VoiceCard.tsx     paper answer card (pending / speaking / done)
│  │  └─ KeeperCard.tsx    the Keeper's three blocks + closing line
│  ├─ data/
│  │  ├─ voices.ts         cast, order, house rules, speech voices
│  │  ├─ examples.ts       five example questions
│  │  └─ specimen.ts       hand-written specimen council
│  └─ engine/
│     ├─ api.ts            Pollinations client (chat, JSON chat, speech, errors)
│     ├─ oauth.ts          PKCE sign-in + authorize URL builder
│     ├─ council.ts        seating, prompts, answer guard, Keeper validation, conveneCouncil
│     ├─ history.ts        localStorage shelf (newest 5)
│     └─ *.test.ts         46 vitest tests
```
