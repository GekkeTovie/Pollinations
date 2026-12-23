# The Rarity Room

[![Made with pollinations.ai](https://raw.githubusercontent.com/pollinations/pollinations/main/packages/ui/src/brand/badge-made-with.svg)](https://pollinations.ai/?ref=badge)

**Five open questions. The rarest right answer takes the sash.**

The Rarity Room is a browser-only nightly trivia parlour built for Pollinations quest
[#23934: Rarest right answer: a daily trivia game](https://github.com/pollinations/pollinations/issues/23934).
Every midnight, Madame Odile sets the same five open questions for everyone in the room. You answer
in plain words. A crowd panel of 24 ordinary people answers the same questions in secret, and the
fewer of them who thought of your answer, the more it is worth. Rarest answer takes the sash.

- **Play:** https://the-rarity-room.vercel.app
- **Source:** https://github.com/GekkeTovie/the-rarity-room
- **Quest:** https://github.com/pollinations/pollinations/issues/23934
- Built by [GekkeTovie](https://github.com/GekkeTovie). MIT licence.

![The Rarity Room landing page](docs/screenshots/desktop.jpg)

![A marked card with the panel of 24](docs/screenshots/desktop-verdict.jpg)

![The end-of-night ledger](docs/screenshots/desktop-final.jpg)

![Mobile landing page](docs/screenshots/mobile.jpg)

## What you can do

- **Play tonight's sitting.** Five open questions, same UTC day, same sitting for everyone. The
  sitting is chosen from the 30-night deck by the UTC date, so midnight UTC turns the page.
- **Answer in plain words.** Free text, 2–140 characters. Empty, one-letter and over-long answers
  are refused locally before any model call.
- **Get a real mark.** Madame Odile's model call returns `valid` (correct / half right / not
  valid), a kind one-sentence reason and a playful remark from her. Bad JSON is retried once.
- **See the panel of 24.** For every valid answer, a crowd panel of 24 ordinary people answers the
  same question. Your card shows 24 dots: gold for the same answer, half gold for a partial match,
  hollow for a different idea, plus what the panellists said most. Invalid answers never poll the
  panel.
- **Rarer is richer.** Points = `round(100 × (1 − share of the panel that matched))`, minimum 10
  for a valid answer, 0 for an invalid one. Tiers: Rarest ◆ (≤ 12.5 %), Rare ◇ (≤ 30 %),
  Uncommon ○ (≤ 55 %), Ordinary □ (> 55 %), Not valid ×. The full formula is in
  [`community/marking-guide.md`](community/marking-guide.md).
- **Finish with a ledger.** Total out of 500, sashes earned, a short verdict, a spoiler-free share
  card to copy, the real call count, token counts and cost, and an archive of earlier nights kept
  in this browser.
- **Resume after a reload.** Each marked card is saved in this browser straight away. The night
  resumes on the next card, and a cached panel is never paid for twice.
- **Try the specimen sitting without an account.** A complete five-card night, written in advance
  by the author, plays through the same scoring code with zero network calls. It is clearly labelled
  as a specimen, costs nothing and is never saved to the archive.

![The specimen sitting, card marked](docs/screenshots/desktop-specimen.jpg)

## The cast

| Member | Role | What they do at midnight |
| --- | --- | --- |
| **Madame Odile** | Host and keeper of the sash (61) | Sets the five questions, marks each card against her notes, rings the brass bell when an answer is rare enough. |
| **The Butterfly Collector** | Member since 1889 | Pins every answer she has never heard before in a glass case. Ordinary answers make her yawn. |
| **The Clockmaker** | Timekeeper of the room | Times every answer on a pocket watch he rebuilt from a lighthouse clock. Awards no points; tells you how long you hesitated. |
| **The Retired Pirate** | Member, self-appointed | Has seen everything, been everywhere and disagrees with most of it. |

## How Pollinations is used

Pollinations is the only backend. Hosting is static (Vercel); there is no server, database or
function of our own. The browser talks directly to three Pollinations surfaces:

| Purpose | Endpoint | Notes |
| --- | --- | --- |
| Sign in / pay | `https://enter.pollinations.ai/authorize`, `/api/oauth/token`, `/api/oauth/userinfo` | OAuth 2.0 authorization code flow with PKCE (`S256`). |
| Marking and the crowd panel | `POST https://gen.pollinations.ai/v1/chat/completions` | OpenAI-compatible chat completions with `response_format: { "type": "json_object" }`. |

### Models and cost per night

Prices are USD per million tokens from the live `GET https://gen.pollinations.ai/models` list,
checked **2026-12-23**.

| Job | Model | Access on that date | Price | Limits in this app |
| --- | --- | --- | --- | --- |
| Marker | `openai/gpt-5.4-nano` | Quest credit (`paid_only: false`) | $0.15 prompt / $0.9375 completion | 320 output tokens, temperature 0.2, JSON object. |
| Crowd panel (24 answers) | `openai/gpt-5.4-nano` | Quest credit (`paid_only: false`) | $0.15 prompt / $0.9375 completion | 900 output tokens, temperature 0.8, JSON object; cached for the rest of the night. |

- A live night makes **one marker call per card** (plus one repair retry only when the reply is not
  valid JSON), and **one panel call per valid card**. An invalid card makes one call in total.
  With no invalid cards that is 10 calls; with the cached panel reused it is never more.
- Rough cost of one valid card: about 450 prompt + 280 completion tokens ≈ **$0.00033**. A
  whole night is about **$0.0013**. These are list-price estimates, not a bill.
- The e2e smoke test's synthetic night (see below) used 1,610 prompt and 1,155 completion tokens =
  $0.001324 at list prices. Those token counts came from the stubbed replies, not from a live run.

### Sign-in and payment

- **Sign in with Pollinations** starts `https://enter.pollinations.ai/authorize` with
  `response_type=code`, `scope=profile usage`, `models=text`, `budget=3`, `expiry=7`, a per-login
  `state` and an `S256` code challenge. The redirect URI is the current origin plus pathname, with
  no query or hash.
- A publishable App Key can be supplied at build time as `VITE_POLLINATIONS_APP_KEY=pk_…`; it is
  sent as `client_id`. Without it, sign-in still works and shows the site's hostname. **Never put a
  secret `sk_…` key in this frontend.**
- The callback `?code=…&state=…` is handled once in `src/main.tsx` before React mounts, so
  StrictMode cannot exchange the code twice. The code is exchanged at `/api/oauth/token` with the
  PKCE verifier; the name comes from `/api/oauth/userinfo`.
- The access token lives only in `sessionStorage` for the tab, is sent only to Pollinations, and
  expires with the session (there is no refresh token; sign in again when it ends). No token
  reaches our hosting, logs or URL.
- A live night is billed to the player's own Pollinations balance through Pollinations Pay. The
  default model runs on Quest credit. The ledger shows the real call count and token totals after
  the night.

## Open for the community

Two things here are meant to be copied, changed and reused (MIT):

- **[`community/question-deck.json`](community/question-deck.json)** — 30 midnight sittings (150
  open questions), each with a `prompt` and `markingNotes`. The app imports this file directly, so
  the repo file is the single source of truth. The deck is CC BY 4.0: add a sitting for your own
  midnight, theme it for a club or a classroom, translate it, or swap it for your own deck.
- **[`community/marking-guide.md`](community/marking-guide.md)** — the marker and panel system
  prompts, the normalization and matching rules, the points formula, tier bands, the worked
  specimen table and the deck format with a template for new sittings.

There is also a ready-made **[specimen sitting](src/data/specimen.ts)** with five hand-written
cards and full 24-answer panels: a worked example of the whole shape that costs nothing to run.

Ways to build on it:

1. Add a sitting to `community/question-deck.json` and open a pull request (the deck test checks
   ids, counts and marking notes).
2. Run your own daily game with the same scoring code in `src/engine/game.ts` (pure functions, no
   framework, tested in `src/engine/game.test.ts`).
3. Translate the deck and the marking guide; the rules do not depend on English.
4. Reuse the prompts for a classroom or a Discord bot and tell us how it went.

## Run locally

```bash
cd the-rarity-room
npm install
npm run dev        # http://localhost:3009
npm run typecheck  # tsc -b
npm test           # vitest run (38 tests in 2 files)
npm run build      # tsc -b && vite build
npm run preview    # serve dist on http://localhost:4178
```

### Browser smoke test

`e2e/smoke.mjs` drives the built app in Chromium with Playwright:

```bash
npm run build
node e2e/smoke.mjs
```

In this cloud VM Playwright lives in `/tmp/pw` and Chromium needs the local sysroot env:

```bash
FONTCONFIG_FILE=/tmp/fonts.conf \
LD_LIBRARY_PATH=/tmp/sysroot/usr/lib/x86_64-linux-gnu:/tmp/sysroot/lib/x86_64-linux-gnu \
NODE_PATH=/tmp/pw/node_modules \
node e2e/smoke.mjs
```

What the smoke test proves (and writes to `e2e/report.json`):

1. **Signed-out desktop (1280×900):** landing renders with tonight's UTC sitting, the sign-in
   button goes to `enter.pollinations.ai/authorize` with `response_type=code`, PKCE `S256`,
   `scope=profile usage`, `models=text`, `budget=3`, `expiry=7`, a state and the exact redirect URI,
   the verifier is kept in `sessionStorage`, no secret key appears in the URL, and zero API calls
   are made before sign-in.
2. **Specimen sitting:** all five cards play to 292/500 with 1 sash, the expected tiers
   (Rarest, Rare, Uncommon, Ordinary, Not valid) and the share card `◆◇○□× 292/500`, with
   **zero network calls** and no archive write.
3. **Signed-in desktop with a stubbed chat endpoint:** a full live night runs. It plays a valid
   card (2 calls, 24 dots, +100), an invalid card (1 call, no panel, +0), a partial-mark card with
   14 exact panellist matches (+42, Ordinary), a rarest card (+100), and a card whose first marker
   reply is broken JSON and is repaired by the single retry (+50, Uncommon). It checks every call
   is authenticated, uses `openai/gpt-5.4-nano` with `json_object`, resumes at card 2 after a
   reload with no extra calls, finishes at 292/500 with 2 sashes, the share card, the copy button
   and clipboard content, the 10-call usage line, the archive entry, the cleared draft and the
   empty-room state afterwards. Zero console errors or page errors.
4. **Mobile (390×844) with the same stub:** a full night runs with no horizontal overflow, no tap
   target under 36 px and zero console errors.
5. **Anonymous probe:** a fresh anonymous call to the chat endpoint from the browser is recorded
   in the report (HTTP 401 — see below).

Screenshots in `docs/screenshots/` are produced by this script (`desktop.jpg`, `desktop-sitting.jpg`,
`desktop-verdict.jpg`, `desktop-final.jpg`, `desktop-specimen.jpg`, `desktop-specimen-ledger.jpg`,
`mobile.jpg`, `mobile-verdict.jpg`, `mobile-final.jpg`).

## Development status

Checked locally on 2026-12-23:

- `npm run typecheck` (strict TypeScript) passes.
- `npm test` passes 38 tests in 2 files (normalization and matching, scoring and tier bands,
  marker and panel parsing, prompt builders, the hand-written specimen, the deck validator, UTC
  day seeding, picks and wrap-around, panel cache, draft save/resume/clear, archive ordering and
  cap, storage failure tolerance).
- `npm run build` passes.
- `node e2e/smoke.mjs` exits 0 with zero failures and zero console/page errors on desktop and
  mobile, as described above.

**Live vs stubbed, honestly:**

- Verified live from the built app: the rendering and interactions, the OAuth authorize URL and
  PKCE parameters, the request bodies, the local refusals, the specimen scoring, the cache, the
  archive and clipboard behaviour. An anonymous `POST /v1/chat/completions` from the browser got
  **HTTP 401 "A valid API key is required"**, which is why a live night needs sign-in and why the
  signed-out path is the hand-written specimen rather than a keyless model trial.
- **Not yet tested live:** a real signed-in night against Pollinations (real marks, real panel
  answers, real latency and cost), a real token exchange and spend through Pollinations Pay, and
  browsers other than Chromium. All model replies in the browser test were stubbed through
  `page.route`; the request shapes are real.
- The live URL above is the planned Vercel address; it is not live until the repository is
  deployed.
