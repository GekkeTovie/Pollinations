# Bramble's Parlour

[![Made with pollinations.ai](https://raw.githubusercontent.com/pollinations/pollinations/main/packages/ui/src/brand/badge-made-with.svg)](https://pollinations.ai/?ref=badge)

**Five silly trials. One red pen. No appeal.**

Bramble's Parlour is a browser-only parlour game built for Pollinations quest [#23939: A game the AI judges: words or doodles](https://github.com/pollinations/pollinations/issues/23939). Headmaster Bramble sets five ridiculous trials after supper. You answer each one with a **One Line** or a **Doodle** on a chalk slate. He marks it out of ten and tells you exactly why — while five permanent guests of Mrs. Bramble's boarding house try to beat you. The Dog always scores two.

- **Play:** https://brambles-parlour.vercel.app
- **Source:** https://github.com/GekkeTovie/brambles-parlour
- **Quest:** https://github.com/pollinations/pollinations/issues/23939
- Built by [GekkeTovie](https://github.com/GekkeTovie). MIT licence.

![Bramble's Parlour landing page](docs/screenshots/desktop.jpg)

![A marked doodle on paper with red pen marks](docs/screenshots/desktop-marked-full.jpg)

## What you can do

- **Take today's sitting.** Every UTC day draws the same five trials for everyone: three One Line and two Doodle, in a fixed rhythm (`line, doodle, line, line, doodle`). The first line of the day is already written as a seed for you; the slate is ready.
- **One Line.** Write one line for a ridiculous task — apologise to the chair you just broke, sell sand to a sailor, convince a cat to give back your seat. 280 characters max.
- **Doodle.** Draw on a 720 × 720 slate with three chalk colours (white chalk, gaslight amber, sealing red), three chalk thicknesses, an eraser, undo and wipe. Add an optional caption (80 characters). The drawing is exported as a PNG data URL and sent to the vision model.
- **Get marked out of ten.** Bramble returns a score (halves allowed), a stamped verdict (`Bramble approves`, `Needs mustard`, `See me after supper`), a warm specific paragraph on why, and one tip for next time. The marked paper shows your entry, the score ring, the stamp, the guests' scores for that round, and the token count and list-price cost of the call.
- **Beat the table.** The Widow Pemberton, the Colonel, the Twins, the Poet and the Dog score each trial themselves. The scoreboard updates after every round; after five trials you get a final place, a shareable result and a line from Bramble.
- **Free play.** Finished today's sitting (or want a different one)? Start a free sitting: five fresh trials, a fresh red pen, same guests.
- **Reload safely.** Today's sitting (scores, verdicts, current draft) is saved in `localStorage`, so a reload or a sign-in round trip keeps the board. The visitors' book keeps your last eight finished sittings on this device.
- **See a marked specimen without signing in.** Two hand-written cards from the house album (Miss Ada Quill) show exactly what a marked line and a marked doodle look like. The specimen makes zero network calls and is clearly labelled as written by the house, not by a model.
- **Fair play locally.** Empty lines, a blank slate, over-long entries and hateful or explicit entries are refused with a playful line and **no model call**.

The whole interface is in English.

## The cast

| Who | Role | How they score |
| --- | --- | --- |
| The New Guest | That's you | Marked by Headmaster Bramble, 0–10 per trial |
| Headmaster Bramble | Host, marker, keeper of the red pen | Judges every entry (the only model call) |
| The Widow Pemberton | Retired tragedy actress | 4–9 — generous when a line has drama |
| The Colonel | Retired from somewhere official | 3–8 — likes brevity and a well-aimed verb |
| The Twins | Two for the price of one | 5–9 — they confer; it counts as one guest |
| The Poet | Between commissions | 3–9 — marks an image highly, even when it makes no sense |
| The Dog | Belongs to nobody | 2. Every time. Bramble has given up asking. |

Guest scores are fixed by character: for a sitting seed and a trial id they are the same for every visitor on earth. The full data is in `src/engine/trials.ts`.

## How Pollinations is used

Pollinations is the only backend. Hosting is static Vercel; there is no server, database or function of our own. The browser talks directly to two Pollinations surfaces:

| Purpose | Endpoint | Notes |
| --- | --- | --- |
| Sign in / pay | `https://enter.pollinations.ai/authorize`, `/api/oauth/token`, `/api/oauth/userinfo` | OAuth 2.0 authorization code with PKCE (`S256`). |
| Marking (text and vision) | `POST https://gen.pollinations.ai/v1/chat/completions` | OpenAI-compatible chat completions with `response_format: { "type": "json_object" }`. One Line sends text; Doodle sends text plus one `image_url` part holding a PNG data URL. |

### Sign-in and payment

- **Sign in with Pollinations** starts `https://enter.pollinations.ai/authorize` with `response_type=code`, `scope=profile usage`, `models=text`, `budget=3`, `expiry=7`, a per-login `state` and an `S256` code challenge. The redirect URI is the current origin plus pathname, with no query or hash.
- A publishable App Key can be supplied at build time as `VITE_POLLINATIONS_APP_KEY=pk_…`; it is sent as `client_id`. Without it, sign-in still starts and shows the site's hostname. **Never put a secret `sk_…` key in this frontend.**
- The callback `?code=…&state=…` is handled once in `src/main.tsx` before React mounts, so StrictMode cannot exchange the code twice. The player's name comes from `/api/oauth/userinfo`.
- The access token lives only in `sessionStorage` for the tab, is sent only to Pollinations, and expires with the session. No token reaches our hosting, logs, `localStorage` or a URL.
- Every marked trial is billed to the player's own Pollinations balance through Pollinations Pay. **Only the free (Quest-credit) text model is used**, so the whole game runs on Quest balance. The consent link asks for `models=text`; vision arrives as chat content, so no separate image model or budget is needed.

### Model, limits and cost

Default and only model: **`openai/gpt-5.4-nano`** (vision-capable free text model, `paid_only: false`). Prices in USD per million tokens from the live `GET https://gen.pollinations.ai/models` list, checked **2026-12-23**:

| | Prompt | Completion |
| --- | --- | --- |
| `openai/gpt-5.4-nano` | $0.15 | $0.9375 |

- **At most one call per marked trial.** The JSON parser accepts one repair retry only when the model returns something that is not a usable mark; there are no other retries or background calls.
- **Zero calls** for: loading the page, the specimen sitting, browsing the cast, local refusals, the sign-in gate, and a reload of a saved board.
- Typical call: about 250–450 prompt tokens and 60–120 completion tokens, roughly **$0.0001–$0.0002** per mark at list prices. The marked card shows the real token count returned by Pollinations and the calculated list cost.
- **No live signed-in mark has been measured yet** — see [Development status](#development-status).

### Marking contract

`src/engine/prompts.ts` holds the system prompt, the JSON schema, strict parsing, clamping and the local screen. `community/marking-rubric.md` holds the same rubric and prompt in readable form for anyone who wants to reuse or tune the judge. Request bodies and validation are covered by unit tests.

## Open for the community

Two files are meant to be copied, forked and extended:

- **[`community/trials.json`](community/trials.json)** — the complete trial deck: 40 trials (24 One Line, 16 Doodle). Shape:

  ```json
  { "id": "line-01", "mode": "line", "title": "Apologise to the chair you just broke", "brief": "The chair was Mrs. Bramble's favourite. Write the apology, in one line. No grovelling." }
  ```

  Add trials with a unique id (`line-NN` or `doodle-NN`), keep at least three One Line and two Doodle trials, and the daily rotation (`drawSitting` in `src/engine/trials.ts`) will start using them automatically. The deck is validated on load and in tests.
- **[`community/marking-rubric.md`](community/marking-rubric.md)** — the 1–10 scale, the stamp buckets, the exact judge system prompt, what gets sent for a line and for a doodle, the local refusal rules and the guests' scoring ranges. Run your own parlour, or propose a better rubric in an issue.

Ideas welcome: more trials, a third mode (a haiku? a two-panel doodle?), better chalk tools, a weekly league table.

## Run locally

Needs Node 20 or newer.

```bash
npm install
npm run dev        # http://localhost:3006
npm run typecheck  # tsc -b --pretty false
npm test           # vitest run (55 tests in 4 files)
npm run build      # tsc -b && vite build
npm run preview    # serves dist on http://localhost:4177
```

Optional: `VITE_POLLINATIONS_APP_KEY=pk_…` at build time.

### Browser smoke test

`e2e/smoke.mjs` starts the built app, drives it with Playwright Chromium and writes `e2e/report.json` plus JPEG screenshots in `docs/screenshots/`. It needs Playwright and its Chromium in `/tmp/pw` in this workspace; on a normal machine install `playwright` and point `createRequire` at it.

```bash
npm run build
node e2e/smoke.mjs
```

On the cloud VM (Ubuntu, no root) run it with the local sysroot env:

```bash
FONTCONFIG_FILE=/tmp/fonts.conf \
LD_LIBRARY_PATH=/tmp/sysroot/usr/lib/x86_64-linux-gnu:/tmp/sysroot/lib/x86_64-linux-gnu \
node e2e/smoke.mjs
```

## Tests

`npm test` runs 55 unit tests in four files:

- `src/engine/trials.test.ts` (17) — deck validation (40 trials, 24 line / 16 doodle, bad decks rejected), same five trials for the same UTC day, the 3+2 rhythm, free-play seeds, the Dog always scoring 2, guest ranges, scoreboard totals/ties/ranks, share text.
- `src/engine/prompts.test.ts` (18) — stamps, score rounding and clamping, local refusal (blank, long, blank slate, hateful, ordinary cheek allowed), `parseVerdict` (numeric strings, missing fields, clamping, trimming, rejection), prompt building for One Line and Doodle (image part, caption, player name), `judgeTrial` (one call, bearer token, model, JSON mode, retry-once on a malformed mark, recovery on the second answer), cost calculation.
- `src/engine/doodle.test.ts` (8) — three chalk colours + slate eraser, brush snapping, `hasDoodleContent` on a clean slate, stray pixels, a real mark, transparent pixels and custom thresholds, PNG data URL validation.
- `src/engine/storage.test.ts` (12) — daily progress round-trip, ignoring another day, repairing corrupted data, log cap and malformed rows, drafts, the authorize URL (code + PKCE S256, `profile usage`, `models=text`, budget 3, 7 days, no secret).

The browser smoke test (`e2e/report.json`, all green, **zero console errors and zero page errors** at both widths) proves:

| Area | What was checked |
| --- | --- |
| Signed-in desktop 1280 × 900, stubbed model replies | Landing, 5 ribbon steps, 6–row scoreboard, Dog = 2 per round / 10 total, specimen labelled and zero calls on load; empty line and hateful line refused with zero calls; **five full trials** — three One Line and two Doodle — each sending one authenticated call to `openai/gpt-5.4-nano` in JSON mode; the doodle drawn with real mouse strokes on the slate and sent as a `data:image/png;base64,` image part; marked sheets with score, stamp, why, tip, guest scores; total 36/50 with share text `36/50 (8.5-7-6-9-5.5)`; visitors' book entry; reload keeps the board and makes no new calls; Free play resets; going back restores today's sitting. |
| Signed-out visitor | Specimen cards visible with zero API calls; handing in a line opens the sign-in gate, makes zero API calls and saves the draft in `sessionStorage`; Sign in navigates to `enter.pollinations.ai/authorize` with `response_type=code`, `code_challenge_method=S256` (43-char challenge), `state`, `scope=profile usage`, `models=text`, `budget=3`, `expiry=7`, `redirect_uri` = app URL and no `sk_` secret. |
| Mobile 390 × 844 | Signed out: landing and specimen render without horizontal overflow, main controls are at least 36 px tall, the gate appears after handing in a line. Signed in (stubbed): a One Line and a Doodle are marked and render without overflow. |
| Anonymous probe | A fresh anonymous chat call from the browser answers **HTTP 401** (“A valid API key is required”), which is why live marking requires Pollinations Pay sign-in. |

Screenshots in `docs/screenshots/`: `desktop.jpg`, `desktop-hero.jpg`, `desktop-marked.jpg`, `desktop-marked-full.jpg`, `desktop-final.jpg`, `mobile.jpg`, `mobile-specimen.jpg`, `mobile-gate.jpg`, `mobile-marked.jpg`, `mobile-doodle-marked.jpg`.

## Development status

Checked and green on 2026-12-23 in this workspace:

- `npm run typecheck` clean; `npm test` 55/55; `npm run build` succeeds; `e2e/smoke.mjs` exits 0 with zero console or page errors.
- All browser checks above were run against **intercepted model replies** shaped like real Pollinations responses. The drawing → PNG → request body path is real; the marking replies are stubs.

Not verified yet (stated plainly):

- **A live signed-in mark was not tested.** No Pollinations key exists in the build VM, and a fresh anonymous call returned HTTP 401. The OAuth authorize URL produced by the app was captured at the network layer, but a real token exchange on `enter.pollinations.ai` and a paid call were not completed here.
- **Vision quality, latency and real cost** of `openai/gpt-5.4-nano` on a chalk doodle were not measured. The request shape follows the documented Chat Completions `image_url` content part (data URL); if the model rejects a drawing, the player sees the error card and can retry.
- Real people, touch drawing on physical phones, Safari/Firefox, screen readers with a real user, and the Vercel deployment itself.
- The 401/402/429/5xx paths are handled in code and unit-tested where pure, but the live error wording of the API may differ.

If you find a mark that looks wrong, open an issue with the trial, your entry and the marked card text. Bramble keeps no records; you keep the receipts.

## Licence

MIT © 2026 GekkeTovie. The Cast, prompts and trial deck are original to this project. Pollinations is the only backend and is used under its own terms.
