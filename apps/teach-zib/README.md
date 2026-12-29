# Teach Zib

[![Made with pollinations.ai](https://raw.githubusercontent.com/pollinations/pollinations/main/packages/ui/src/brand/badge-made-with.svg)](https://pollinations.ai/?ref=badge)

**Teach a curious visitor from Fennel-9 one thing you know — then watch it try.**

Teach Zib is a browser-only app built for Pollinations quest
[#24039: Teach the AI](https://github.com/pollinations/pollinations/issues/24039). Zib has just landed at Mussel
Bay with one afternoon on earth and knows nothing about earth things. You pick something you know — a knot, a
card game, a word from your dialect, a bit of science — explain it in your own words, answer up to two curious
questions, watch Zib try, give one tip if it needs help, and get a postcard lesson card at the end.

- **Watch:** https://teach-zib.vercel.app (deployment planned; see [Development status](#development-status))
- **Source:** https://github.com/GekkeTovie/teach-zib (to be created on submission)
- **Quest:** https://github.com/pollinations/pollinations/issues/24039
- Built by [GekkeTovie](https://tovie.it.com). MIT licence.

![Teach Zib on desktop](docs/screenshots/desktop.jpg)

## What you can do

- **Pick what to teach.** Four lesson kinds (a skill or how-to, a word or phrase, a game or its rules, a fact or an
  idea), six starter ideas to fill in the title and kind, and a hand-written sample lesson (bowline knot) so you
  can see the whole loop before spending a reply.
- **Explain it your own way.** A short title and one explanation of at least 15 characters. That explanation is
  the only thing Zib knows about the topic.
- **Answer Zib's questions.** Zib asks at most two short, curious questions about the thing being taught. Answer
  in your own words or skip; a skipped question is named as skipped in the transcript Zib sees.
- **Watch Zib try.** Zib has a go using only your words — tying the knot step by step, playing a turn, using the
  word in a sentence, or explaining the idea back — and names the rule it will remember.
- **Mark it and give one tip.** Say *Nailed it*, *Nearly* or *Not yet*. If Zib needs help, write one optional tip
  and Zib gets one more attempt that uses the tip. Zib never marks itself, and the second attempt is not marked
  either (there is no third try to earn), so the card stays honest about what happened.
- **Keep the lesson card.** A postcard with Zib's final try, the rule it will remember, your tip that helped and
  a stamp ("Nailed it on the first try" when you marked the first try, or "Second try, with your tip"). Copy it to
  your clipboard, or start another lesson.
- **Try before signing in.** Two replies are free in trial mode. After that you sign in with Pollinations Pay and
  each reply is paid from your own Pollen balance.

## The cast

| Who | Role |
| --- | --- |
| **Zib** | A curious, friendly visitor from planet Fennel-9, one afternoon on earth, four hands and one big eye. Honest, eager, a little literal. Knows nothing about the topic until you teach it. |
| **You** | The teacher. You write the explanation, answer Zib's questions, mark each attempt and give one tip. |

## Kind to young players

Children may play too, so the app is built around a few simple rules:

- **Never ask for personal details.** Zib is told never to ask for names, ages, school, address, email, family,
  photos, voice or any other personal detail, and the desk has no fields for them.
- **A guard on every question.** Before a question from Zib appears, `asksPersonalDetail` checks it. A question
  that asks for a personal detail (for example "What's your name?" or "How old are you?") is replaced by *"Can you
  give me one small example or a tip that makes it easier?"* — and the original never reaches the screen.
- **Nothing recorded.** The app asks for no photo, voice clip, camera or microphone. No image, audio, embedding
  or transcription model is ever called.
- **Nothing kept on a server.** There is no database and no analytics. The lesson draft lives in this tab's
  `sessionStorage` only (so a reload or the sign-in round trip does not lose it) and is gone when the tab closes.
- **The only identity shown** is the display name or username that Pollinations returns after sign-in, kept in
  the tab's `sessionStorage` and sent only to Pollinations.

Details and the full prompts: [`community/zib-persona.md`](community/zib-persona.md).

## How Pollinations is used

Pollinations is the only backend. Hosting is static Vercel; there is no server, database or function of our own.
The browser talks directly to two Pollinations surfaces:

| Purpose | Endpoint | Notes |
| --- | --- | --- |
| Sign in / pay | `https://enter.pollinations.ai/authorize`, `/api/oauth/token`, `/api/oauth/userinfo` | OAuth 2.0 authorization code with PKCE (`S256`). |
| Zib's questions and tries | `POST https://gen.pollinations.ai/v1/chat/completions` | JSON-mode chat completion. One call per reply, no hidden retries except one re-ask when a reply is unreadable. |

Model: **`openai/gpt-5.4-nano`** — the default Quest-credit text model (`paid_only: false`). No image, audio or
embedding model is ever called, so the complete default experience runs on Quest credit; there are no paid-only
features.

A whole lesson is at most **four short replies**: two questions and two attempts.

| Call | When | Request limits | Expected JSON |
| --- | --- | --- | --- |
| Teach | After you hand over the lesson, and after your first answer | `max_tokens: 320`, `temperature: 0.65`, `reasoning_effort: "minimal"`, `response_format: json_object` | `{"reaction": "…", "question": "…" \| null}` |
| Try | When you press *Watch Zib try*, and again after your tip | `max_tokens: 460`, `temperature: 0.7`, `reasoning_effort: "minimal"`, `response_format: json_object` | `{"attempt": "…", "remember": "…"}` |

Reactions are capped at 32 words, questions at 28 words with one question mark, attempts at 110 words and the
remembered rule at 20 words. An unreadable reply is retried once; after that Zib shows an honest error, never a
made-up reply.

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
- **Trial mode:** two replies work without signing in, labelled "Trial mode: N of 2 free replies left". When they
  are used up (or when the free trial line answers HTTP 401), the sign-in gate opens and explains Pollinations
  Pay. The lesson stays intact.
- The lesson draft survives the OAuth redirect and reloads in `sessionStorage` (`tz_lesson_v1`); nothing else is
  stored.

## Open for the community

Everything that makes Zib is plain text in this repo:

- [`community/zib-persona.md`](community/zib-persona.md) — Zib's voice, the exact prompts, reply caps, the
  personal-detail guard, flow helpers and trial/sign-in behaviour.
- [`community/lesson-starters.md`](community/lesson-starters.md) — the six starter ideas and the full hand-written
  sample lesson, ready to edit, extend or translate. The app's `src/data/ideas.ts` and
  `src/data/sampleLesson.ts` must stay in step with it; unit tests check the structure.
- [`src/components/Zib.tsx`](src/components/Zib.tsx) — Zib drawn as a hand-coded SVG with five moods (curious,
  thinking, eager, hopeful, proud). Remix it, or give Zib a new earth thing to learn.
- [`src/engine/lesson.ts`](src/engine/lesson.ts) — prompt builders, JSON validators, the guard and the two
  Pollinations calls.

If you find a safer guard pattern, a better starter idea or a clearer prompt, open a PR or fork the format.

## Run locally

Needs Node 20 or newer.

```bash
npm install
npm run dev        # http://localhost:3011
npm run typecheck  # tsc -b --pretty false
npm test           # vitest run
npm run build      # tsc -b && vite build  -> dist/
npm run preview    # serves dist/ on http://localhost:4195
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

`npm test` runs 47 unit tests in three files:

- `src/engine/lesson.test.ts` (37) — lesson kinds and validation, text helpers, the personal-detail guard (true
  positives such as names, ages, school, address, photos, and innocent questions about the topic that must pass),
  parsing and capping of Zib's teaching and try replies (including code fences, markdown, multiple question marks,
  unreadable shapes), prompts and transcript building (skipped questions, tips, second attempt), the request
  shapes of `askZib` and `tryZib` (free model, token optional, JSON mode, `max_tokens`, `temperature`,
  `reasoning_effort`, one re-ask on bad output, no retry on HTTP errors), flow helpers (steps, trial limit, reply
  count, stamps) and error copy.
- `src/engine/storage.test.ts` (6) — the tab-only lesson snapshot: sanitising bad shapes, restoring a saved
  lesson, round trip, clearing, and staying safe when storage is blocked.
- `src/data/ideas.test.ts` (4) — starter ideas (six or more, unique ids, valid kinds, topic length) and the sample
  lesson (two questions, two attempts, second try after a tip, stamps and tips).

The browser smoke test (`e2e/smoke.mjs`, 147 checks) covers:

1. **Signed-out desktop:** headline, starter ideas and kinds, trial label; the sample lesson opens (focus moves
   into the dialog, the stamp says "Second try, with your tip") and closes (focus returns to its button) with no
   call; empty setup and short explanation are caught before any call; a starter fills the topic and kind; the
   first trial reply goes out with no Authorization header, JSON mode, the free model and the child-safety prompt;
   Zib's personal question ("What is your real name and how old are you?") is replaced by the safe fallback and
   never reaches the screen; an empty answer is caught locally; the second reply carries the first answer; after
   the second answer no third reply is requested; the draft lives in `sessionStorage` only and survives a reload
   without spending a reply; the try button opens the gate with `data-reason="trial"` and no call (focus moves
   into the dialog; Escape closes it and returns focus to the button that opened it, keeping the lesson ready);
   the gate explains Pollinations Pay, scope, $3 for 7 days and the four-reply cap; the OAuth URL carries code +
   PKCE S256, `scope=profile usage`, `models=text`, `budget=3`, `expiry=7`, state, the right `redirect_uri`, and no
   secret; zero console errors.
2. **A ready Zib:** when Zib has no question there is no answer box, Zib says it is ready, the mood is eager and
   the try costs one more trial reply; marking *Nailed it* opens the card with the first-try stamp and no tip
   block; a new lesson resets the desk and keeps an honest trial count; zero console errors.
3. **Signed-in (stubbed endpoint):** the chip shows the session user; the token lives in `sessionStorage` only;
   teach and try calls carry the Bearer token, JSON mode, the free Quest-credit model, the kind, the explanation
   and the child-safety prompt; two questions, the first try, *Nearly* with a tip, the second try with the first
   attempt, the verdict and the tip in its prompt; the lesson card shows the topic, the "Second try, with your
   tip" stamp (the second attempt is not marked), final try, remembered rule and tip; copy puts the card text on
   the clipboard; `localStorage` stays empty and
   `sessionStorage` holds only the token and the draft (never the token inside the draft); a new lesson clears
   the desk; the GekkeTovie credit links to `https://tovie.it.com`; zero console errors.
4. **Honest 401:** when the keyless endpoint answers 401, the gate opens with "the free trial line is closed right
   now", exactly one call is made, no page errors, and no console line except the browser's own network line.
5. **Mobile 390×844 (signed in):** the whole loop fits with no horizontal overflow at the hero/setup, teach, try
   and card steps; every visible button is at least 32 px high at each step; the sample modal fits the phone
   width and closes; the lesson completes in four replies; zero console errors.
6. **Anonymous probe:** a fresh keyless chat call from Node records HTTP 401 today.

Screenshots in `docs/screenshots/`: `desktop.jpg`, `desktop-sample.jpg`, `desktop-teach.jpg`, `desktop-gate.jpg`,
`desktop-try.jpg`, `desktop-card.jpg`, `mobile.jpg`, `mobile-setup.jpg`, `mobile-card.jpg`.

## Development status

Checked in this workspace on 2026-12-28:

- `npm run typecheck`, `npm test` (47/47), `npm run build` and the browser smoke test (147/147) pass.
- The complete lesson loop, the guard, the sample modal, the trial/sign-in gate, copy-to-clipboard and the reset
  were exercised in real Chromium on desktop and a 390×844 mobile viewport with zero console errors.
- **Anonymous live model calls do not work from this workspace.** A fresh keyless request to
  `gen.pollinations.ai/v1/chat/completions` returns HTTP 401 (`A valid API key is required`); the probe in
  `e2e/report.json` records this. That is why the trial path is labelled and why the 401 path opens the sign-in
  gate.
- **Not verified:** real model replies from Zib (answer quality, latency, how well the model sticks to the JSON
  shapes), a real signed-in lesson against the live model, a real OAuth token exchange and payment, and a live
  deployment. Those paths were tested against a stubbed endpoint and with unit tests only.
- Not tested in Firefox or Safari; the app uses standard CSS, SVG and `AbortSignal.any`.

## Project structure

```text
src/
  App.tsx                     lesson desk state, phases, Zib log, sign-in gate, lesson card
  components/Zib.tsx          Zib as a hand-coded SVG with five moods
  components/StageRibbon.tsx  four stamped steps (Teach, Zib asks, Zib tries, Lesson card)
  components/LessonCard.tsx   the postcard: final try, remembered rule, tip, copy and reset
  components/SampleModal.tsx  the hand-written sample lesson (no network)
  engine/api.ts               Pollinations text-chat client (text replies only)
  engine/oauth.ts             Pollinations Pay OAuth code + PKCE, session storage
  engine/lesson.ts            prompts, JSON parsing, personal-detail guard, askZib and tryZib, flow helpers
  engine/storage.ts           tab-only lesson snapshot (sessionStorage)
  data/ideas.ts               six starter ideas
  data/sampleLesson.ts        the hand-written bowline sample lesson
community/                    open persona/safety guide and lesson starters
e2e/smoke.mjs                 Playwright browser smoke test (+ report.json)
docs/screenshots/             JPEG screenshots from the smoke test
```
