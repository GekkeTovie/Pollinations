# The Question Garden

**A tutor that only asks.**

The Question Garden is a browser-only Socratic tutor built for Pollinations quest
[#23941: A tutor that only asks questions](https://github.com/pollinations/pollinations/issues/23941).
You pick a seed topic (or bring your own topic or homework text). **Quill**, an old gardener in a walled
greenhouse at dusk, never explains and never gives the answer. He asks exactly one question per turn, and
your own thinking does the rest. A garden grows beside the potting bench: one leaf for every question,
one bloom for every "aha" you mark. After four questions you can *harvest*: Quill asks three questions
that help you notice what you worked out, and you write the takeaway in your own words.

- **Play:** https://the-question-garden.vercel.app
- **Source:** https://github.com/GekkeTovie/the-question-garden
- **Quest:** https://github.com/pollinations/pollinations/issues/23941
- Built by [GekkeTovie](https://github.com/GekkeTovie). MIT licence.

![The Question Garden landing page](docs/screenshots/desktop.jpg)

More screenshots: the bench after a harvest in [docs/screenshots/desktop-bench.jpg](docs/screenshots/desktop-bench.jpg),
the pressing book in [docs/screenshots/desktop-harvest.jpg](docs/screenshots/desktop-harvest.jpg), and the phone view in
[docs/screenshots/mobile.jpg](docs/screenshots/mobile.jpg).

## What you can do

- **Pick a seed packet.** Six topics open with a hand-written first question from Quill, so a lesson starts
  with zero model calls: seasons, fractions, poetry, photosynthesis, electricity and inequalities.
- **Plant your own topic** or **bring your homework.** Paste a topic, or paste an assignment or passage
  (up to 2,400 characters). Quill asks about the text; he never summarises it or writes the homework for you.
- **Write on a slip.** Your reply is added as a paper slip. Quill answers with one question, checked by a
  strict output guard before it reaches the bench.
- **I'm stuck** asks for a smaller question. **Give me a nudge** asks for a clue, still in the form of a
  question. Neither button ever produces an explanation.
- **Mark an aha** on any Quill question that unlocked something. A bloom opens on the garden stem.
- **Harvest** (after four Quill questions). Quill returns three harvest questions and never an answer.
  Write your takeaway in your own words and press it into the pressing book. Pressings stay in this browser.
- **Resume.** The garden, slips, marks and trial counter are saved in `localStorage`, so the lesson
  survives a reload and the sign-in redirect. "Start a new seed" clears the bench.
- **Share the room.** No account is needed to start: a visitor gets **two free trial turns** in the browser.
  After that the app invites sign-in with Pollinations Pay so replies run on the learner's own balance.

The whole interface is in English. Nothing is stored on a server of ours; there is no server of ours.

## The cast

| Who | Role | Notes |
| --- | --- | --- |
| **Quill** | Gardener-tutor, keeper of the glasshouse | Patient, plain-spoken, uses short everyday words. Has never given an answer in his life. His full system prompt is public in [`community/quill-persona.md`](community/quill-persona.md). |

The world is the walled greenhouse at dusk: a wooden potting bench, seed packets as question cards, paper
slips with tape for your replies, pressed flowers, a potted plant that grows with the conversation, and a
lantern swaying over the bench. Deep leaf green, terracotta, cream paper and a little candle gold;
Fraunces (italic headings and questions) with Atkinson Hyperlegible Next (interface and slips).

## How a question stays a question

A prompt alone drifts: language models like to be helpful and will slip into explaining. The app enforces
the rule after the model answers.

`guardQuestion` in [`src/engine/quill.ts`](src/engine/quill.ts) accepts a reply only when it is one plain
question. It rejects:

- an empty, too-short or too-long reply (under two words before `?`, or over 280 characters);
- no `?` at all (a statement);
- more than one `?` (several questions);
- text after the last `?` (a statement tacked on after the question);
- an explanation of more than four words before the question;
- a list or multiple lines;
- answer-sounding phrases such as "the answer is…", "it is because…", "simply put…".

If a reply fails, the app sends **one repair request** with the rejected text and the plain reason.
If the second reply also fails, Quill sends a safe, hand-written question that always passes the guard,
and the card says so in small print. The same guard checks each harvest question; at least two must
survive, or the three safe harvest questions are used. `src/engine/quill.test.ts` covers all of this:
statement, multiple questions, trailing statement, long lead-in, list, answer-like phrasing, empty,
too short, too long, the repair path, the fallback path and the harvest validation.

## How Pollinations is used

Pollinations is the only backend. Hosting is static Vercel; there is no server, database or function of
our own. The browser talks directly to three Pollinations surfaces:

| Purpose | Endpoint | Notes |
| --- | --- | --- |
| Sign in / pay | `https://enter.pollinations.ai/authorize`, `/api/oauth/token`, `/api/oauth/userinfo` | OAuth 2.0 authorization code with PKCE (`S256`). |
| Quill's questions, harvest | `POST https://gen.pollinations.ai/v1/chat/completions` | OpenAI-compatible chat completions. |

### Model, access and price

| Model | Access on 23 Dec 2026 | Model ID | Prompt | Completion |
| --- | --- | --- | --- | --- |
| GPT-5.4 Nano | Quest credit (`paid_only: false`, healthy) | `openai/gpt-5.4-nano` | $0.15 per million tokens | $0.9375 per million tokens |

Prices are read from the live `GET https://gen.pollinations.ai/models` list on **2026-12-23**.
There is no paid-only model in the interface; the complete default experience runs on Quest credit.

One reply is small: the system prompt, topic, up to 14 cards of conversation and the task instruction are
sent with `max_tokens: 140`. A typical turn is a few hundred prompt tokens plus 20 to 40 completion tokens,
which is a fraction of a cent (roughly $0.0001 to $0.0003 at list prices). A harvest call asks for three
questions in one JSON reply. There are no hidden retries and no background calls; only a failed guard adds
one repair call. The header shows the token counts returned by the last model reply.

### Sign-in and payment

- **Sign in with Pollinations** starts `https://enter.pollinations.ai/authorize` with `response_type=code`,
  `scope=profile usage`, `models=text`, `budget=2`, `expiry=7`, a per-login `state`, and an `S256` code
  challenge. The redirect URI is the current origin plus pathname, with no query or hash.
- A publishable App Key can be supplied at build time as `VITE_POLLINATIONS_APP_KEY=pk_…`; it is sent as
  `client_id`. Without it, sign-in still starts and the consent screen shows the site's hostname.
  **Never put a secret `sk_…` key in this frontend.**
- The callback `?code=…&state=…` is handled once in `src/main.tsx` before React mounts, so StrictMode
  cannot exchange the code twice. The code is exchanged at `/api/oauth/token` with the PKCE verifier; the
  learner's name comes from `/api/oauth/userinfo`.
- The access token lives only in `sessionStorage` for the tab, is sent only to Pollinations, and expires
  with the session (there is no refresh token; sign in again when it ends). No token reaches our hosting,
  logs, `localStorage` or a URL.
- **Trial mode:** without signing in, a visitor gets two real model calls on the free anonymous lane,
  labelled "Trial mode". After that the composer shows a sign-in notice with a button; the garden is kept.
- Signed-in replies are billed to the learner's own Pollinations balance through Pollinations Pay. The
  app asks for `models=text` and a $2 budget for 7 days; the learner can change both on the consent screen.

## Open for the community

Everything Quill is, is in the repo and free to reuse under the MIT licence:

- [`community/quill-persona.md`](community/quill-persona.md) — the full persona prompt, the context and
  task instructions, the repair message, the output guard rules, and why a prompt plus a guard is better
  than a prompt alone.
- [`community/question-ladder.md`](community/question-ladder.md) — six seed topics with starter questions
  and follow-up ladders, starter ideas for new topics, the safe stuck/nudge and harvest questions, and how
  to add a seed to `src/engine/seeds.ts`.
- [`community/quill-persona.md`](community/quill-persona.md) is also the place to propose new rules or
  better fallback questions: open an issue or send a pull request with a reason.

The seed topics live in [`src/engine/seeds.ts`](src/engine/seeds.ts); the garden geometry lives in
[`src/engine/garden.ts`](src/engine/garden.ts) and is covered by 12 unit tests, so the plant can be drawn
without a canvas or a browser.

## Run locally

```bash
npm install
npm run dev       # http://localhost:4183
npm run build     # typecheck + production build to dist/
npm run preview   # serve the production build on port 4183
```

Node 20 or newer. Optional: `VITE_POLLINATIONS_APP_KEY=pk_...` in `.env.local` for an App Key.

## Tests and checks

- `npm run typecheck` — `tsc -b`, strict.
- `npm test` — 48 unit tests (vitest): 25 for the question guard, retry/fallback, harvest validation and
  prompt building; 11 for seeds, sessions, the harvest gate, pressings and the trial lane; 12 for the
  garden geometry (stem, one leaf per question, one bloom per aha).
- `npm run build` — production build.
- `npm run e2e` — Playwright smoke test (`e2e/smoke.mjs`) that starts `vite preview` itself on a free
  port and drives Chromium. It needs Playwright with Chromium available; it loads Playwright from
  `/tmp/pw` by default (set `PLAYWRIGHT_DIR` to your own install). In a bare container without system
  fonts or glib, prefix it with `FONTCONFIG_FILE` and `LD_LIBRARY_PATH`. It writes screenshots to
  `docs/screenshots/` and a JSON report to `e2e/report.json`.

What the browser smoke test checks, at desktop 1280×900 and phone 390×844:

- the landing hero and six seed packets;
- sign-in builds a correct PKCE authorize URL (origin, path, `response_type=code`, exact redirect URI,
  scope, state, `S256` challenge, `models=text`, `budget=2`, `expiry=7`, no secret in the URL) and stores
  the verifier and state in tab storage;
- the trial gate blocks the third anonymous model call and the follow-up buttons when the two free turns
  are spent, makes no network call, and offers sign-in;
- with the chat endpoint stubbed: seed opener is hand-written, Quill replies with one question, the slip
  appears on the bench, the trial counter drops, an aha marks a bloom and updates the count, "I'm stuck"
  sends a smaller question labelled as such, the fourth question opens Harvest, harvest returns three
  questions with no answers, the takeaway is pressed, the harvest bloom appears, pressings persist, the
  token never touches `localStorage`, saved gardens resume after reload;
- a full mobile lesson has no horizontal overflow at 390 px;
- zero console errors and zero page errors in the browser passes;
- every screenshot is under 250 KB.

### Honest status (23 December 2026)

- **Unit tests, typecheck, build:** pass (48 tests).
- **Browser smoke (stubbed model, real app):** all 38 checks pass, desktop and phone, zero console errors
  and zero page errors.
- **Live anonymous trial turn:** at test time the free anonymous lane answered `401 A key is required`
  from this machine's shared IP (the anonymous lane is rate-limited quickly). The app showed the friendly
  "The free trial lane is closed for now. Sign in with Pollinations to keep growing; your garden is still
  here." notice and the sign-in button, with no page error. Earlier direct `curl` calls to
  `openai/gpt-5.4-nano` and `openai/gpt-6-luna` without a key did return valid text from the same machine,
  so the lane works but is not dependable for a public visitor. Treat trial mode as a bonus and sign-in as
  the main path.
- **Live signed-in generation and payment:** **not tested.** The test used an intercepted OAuth redirect
  and a local fake tab token to exercise the signed-in path; no real Pollinations key, consent or Pollinations
  Pay charge was made in this environment. The real OAuth exchange and a real model reply with a signed-in
  key still need one manual check with a real account once the app is live.
- **App Key (`pk_…`):** not set yet. Sign-in works without it; add a key (redirect URI
  `https://the-question-garden.vercel.app/`) to show the app name on the consent screen and attribute
  traffic.

## Privacy

Your topic, homework text, slips, aha marks, takeaway and pressings stay in this browser (`localStorage`),
except the parts sent to Pollinations to generate the next question. Sign-in tokens stay in
`sessionStorage` for the tab. No analytics, no cookies of our own, no third-party requests other than
Pollinations and the two font files bundled in the build.
