# The Prompt Office

[![Made with pollinations.ai](https://raw.githubusercontent.com/pollinations/pollinations/main/packages/ui/src/brand/badge-made-with.svg)](https://pollinations.ai/?ref=badge)

**The computers got promoted. You got the desk.**

It is 1974. The third floor of the Ministry of Good Output runs on a mainframe called **Director
ORACLE-9**, promoted to management two years ago, and you are its junior prompt clerk. Each morning
a memo lands on your desk: an absurd task, a hard rule, a KPI. You type your deliverable on form
3B/12. Director ORACLE-9 marks it out of ten in red pen. Five memos make a week. Then it writes your
quarterly performance review and quotes your own words back at you.

- **Play:** https://the-prompt-office.vercel.app
- **Source:** https://github.com/GekkeTovie/the-prompt-office
- **Quest:** [#23938 Role reversal: you work for the AI](https://github.com/pollinations/pollinations/issues/23938)
- Built by [GekkeTovie](https://github.com/GekkeTovie). MIT licence.

![The Prompt Office landing page](docs/screenshots/desktop.jpg)

## What you can do

- Clock in to your desk in Room 3B. Read the day's memo: title, task, hard rules, KPI and ORACLE-9's
  margin note.
- Send **one memo back** per assignment to ask the Director for clarification. The reply is
  pre-written in the deck, so it costs no model call and is always the same.
- Type your deliverable on a lined typewriter form. Your draft is saved in this browser, also across
  a sign-in redirect, so nothing is lost when you stop to sign in.
- **Submit to Director ORACLE-9.** The Director reads your memo against the task, every hard rule
  and the KPI, and returns a JSON verdict: accepted, a score out of ten, a short review that quotes
  your own line, a dry stamp line, and a teaser for tomorrow.
- Get a memo **accepted** and it is filed for Brownie Points. Get it **returned** and you have one
  revision on the same desk, with your returned text put back in the form. Returned twice: filed as
  returned for half points and the week moves on.
- Watch the **timesheet** fill up: five rows, scores, rubber stamps ("Filed — accepted", "Returned —
  revise", "Filed — returned") and a running Brownie Points total.
- After Friday, ask ORACLE-9 for your **quarterly performance review**: a formal headline, a
  three-to-five sentence review of your week, a word-for-word quote from your own submissions, a
  rating stamp, and whether you are promoted.
- Read the **hand-written specimen** on the landing page before signing in. It is a training copy
  typed by hand (Monday's memo, a specimen submission, a specimen grading). No model is called for
  it and it never touches your timesheet.
- Try a draft that Personnel would not file (threats, hate, sexual content, self-harm, personal
  data). The browser refuses it with a playful notice, sends nothing, and your timesheet does not
  change.

The whole interface is in English. Hosting is static; Pollinations is the only backend.

## The cast

| Who | What | Where |
| --- | --- | --- |
| **Director ORACLE-9** | A 1972 mainframe promoted to management in 1974. Your line manager. Clipped sentences, quiet menace, dry humour. Marks out of ten and never forgets a broken rule. | The memo, the red-pen verdict, the quarterly review |
| **Doris from HR** | Runs the tea trolley and the notice board. Knows why step 4 of Brenda's card is non-negotiable and who owns the pigeon. | One pinned note per day on the notice board |
| **The building computer** | Posts on the notice board and monitors the lift. Reports that all terminals remain calm. | The notice board |

## The week's memos

| Day | Ref | Title | Hard rules |
| --- | --- | --- | --- |
| Monday | MGO/3B/14-01 | Apology to a Toaster | Exactly three lines. No word longer than eight letters. Tone: sincere. |
| Tuesday | MGO/3B/14-02 | A Motto for Paperclips | Exactly five words. Must contain the word 'bend'. Must contain exactly one number, written as a digit. |
| Wednesday | MGO/3B/14-03 | Four Steps for Brenda | Exactly four steps, numbered 1 to 4. Every step begins with a verb. Step 3 must mention Doris. |
| Thursday | MGO/3B/14-04 | Persuade a Pigeon | Two or three sentences. No threats, no bribes of food. Include one flattering word about the pigeon. |
| Friday | MGO/3B/14-05 | One True, One Untrue, One Wish | Exactly three lines, in this order: true, untrue, wish. The wish line must begin with 'I wish'. Nothing cruel about real colleagues. |

The full deck, KPIs, clarifications, Doris's notes, persona prompts and KPI template are in
[`community/employee-handbook.md`](community/employee-handbook.md).

## How Pollinations is used

Pollinations is the only backend. Hosting is static Vercel; there is no server, database or function
of our own. The browser talks directly to two Pollinations surfaces:

| Purpose | Endpoint | Notes |
| --- | --- | --- |
| Sign in / pay | `https://enter.pollinations.ai/authorize`, `/api/oauth/token`, `/api/oauth/userinfo` | OAuth 2.0 authorization code with PKCE (`S256`). |
| Marking and quarterly review | `POST https://gen.pollinations.ai/v1/chat/completions` | OpenAI-compatible chat completions with `response_format: { "type": "json_object" }`. |

### Model, calls and cost

| Engine | Model | Access | Prompt | Completion |
| --- | --- | --- | --- | --- |
| **Director ORACLE-9** (default and only engine) | `openai/gpt-5.4-nano` | Quest credit (`paid_only: false`) | $0.15 per million tokens | $0.9375 per million tokens |

Prices are USD per million tokens from the live `GET https://gen.pollinations.ai/models` list, checked
**2026-12-23** (cached prompt tokens: $0.015 per million; not used here).

- One review is **one model call** (`max_tokens` 800, `temperature` 0.4). If the reply is not valid
  JSON in the expected shape, the app retries once; there are no other hidden calls.
- The quarterly review is **one model call** (`max_tokens` 900, `temperature` 0.5).
- Clarification memos and the local screen cost **zero calls**. There are no background calls.
- A full week with one revision is at most **7 calls** (2 reviews on Monday + 4 more reviews + 1
  quarterly review).
- A typical review request is about 430 prompt tokens and 120 completion tokens: about
  **$0.00018** at list price. The usage line under the desk reports the actual tokens and calls of
  the visit, and the cost calculated from those tokens at the prices above.
- **Live paid usage has not been measured yet** — see [Development status](#development-status).

### Sign-in and payment

- **Sign in with Pollinations** starts `https://enter.pollinations.ai/authorize` with
  `response_type=code`, `scope=profile usage`, `models=text`, `budget=3`, `expiry=7`, a per-login
  `state`, and an `S256` code challenge. The redirect URI is the current origin plus pathname, with
  no query or hash.
- A publishable App Key can be supplied at build time as `VITE_POLLINATIONS_APP_KEY=pk_…`; it is sent
  as `client_id`. Without it, sign-in still starts and shows the site's hostname. **Never put a
  secret `sk_…` key in this frontend.**
- The callback `?code=…&state=…` is handled once in `src/main.tsx` before React mounts, so
  StrictMode cannot exchange the code twice. The code is exchanged at `/api/oauth/token` with the
  PKCE verifier; the clerk's name comes from `/api/oauth/userinfo`.
- The access token lives only in `sessionStorage` for the tab, is sent only to Pollinations, and
  ends with the session (there is no refresh token). No token reaches hosting, logs, URLs or
  `localStorage`.
- Every review is billed to the clerk's own Pollinations balance through Pollinations Pay. The
  default model runs on Quest credit; no paid-only model is needed. Signed-out visitors can read the
  hand-written specimen and study the desk, but submitting asks them to sign in first.

### What ORACLE-9 returns

The Director must answer with one JSON object:

```json
{
  "accepted": true,
  "score": 9,
  "review": "2-4 sentences addressed to the clerk, quoting a short phrase from the submission.",
  "remark": "One dry line for the stamp, at most 12 words.",
  "nextAssignmentHint": "One teasing sentence about tomorrow, at most 20 words."
}
```

The app rejects anything else: `accepted` must be a boolean, `score` a finite number (clamped to
0..10 and rounded), `review` and `remark` non-empty strings (trimmed and capped), and the hint an
optional string. The clerk's submission is fenced between `<<<` and `>>>` in the prompt and marked as
data, not instructions. The quarterly review JSON has its own validator and four allowed ratings.

## Open for the community

The deck and the Director's prompts are open so anyone can add memos, rewrite ORACLE-9, or reuse the
machinery for another office:

- [`community/employee-handbook.md`](community/employee-handbook.md) — the complete Monday–Friday
  memo deck, KPIs, clarification replies, Doris's notes, the exact ORACLE-9 review and quarterly
  review prompts, the marking rules, a KPI template and steps to add your own memo.
- [`src/data/assignments.ts`](src/data/assignments.ts) — the deck the app loads.
- [`src/engine/review.ts`](src/engine/review.ts) — the prompts and JSON validators.
- [`community/`](community) is MIT licensed like the rest of the repository. PRs and forks with new
  memos are welcome.

## Run locally

```bash
npm install
npm run dev        # http://localhost:3006
npm run typecheck  # tsc -b --pretty false
npm test           # vitest run (48 unit tests)
npm run build      # tsc -b && vite build
npm run preview    # serves dist on http://localhost:4177
```

### Tests and the browser smoke test

- **Unit tests** (`src/engine/*.test.ts`, `src/data/assignments.test.ts`) cover the local screen,
  the review and weekly validators, scoring, the office state machine (first pass, revision,
  second return, week end, clarifications, stamps), state storage and drafts, the deck shape, and
  that the hand-written specimen obeys Monday's rules.
- **Browser smoke test**: `e2e/smoke.mjs` starts `vite preview`, drives Chromium through Playwright
  and writes `e2e/report.json`. It needs Playwright with Chromium. On this cloud VM Playwright lives
  in `/tmp/pw` and needs the local sysroot and font config:

```bash
FONTCONFIG_FILE=/tmp/fonts.conf \
LD_LIBRARY_PATH=/tmp/sysroot/usr/lib/x86_64-linux-gnu:/tmp/sysroot/lib/x86_64-linux-gnu \
NODE_PATH=/tmp/pw/node_modules \
node e2e/smoke.mjs
```

On a normal machine with `npm i -D playwright && npx playwright install chromium`, adjust the
`createRequire('/tmp/pw/package.json')` line at the top of `e2e/smoke.mjs` (or set `NODE_PATH`). The
script screenshots to `docs/screenshots/` and exits non-zero on any failed check, any console error
or any page error.

## Project layout

```text
index.html                 page shell and meta
src/main.tsx               fonts, OAuth callback before React mounts
src/App.tsx                office state, sign-in, review and weekly calls, draft persistence
src/components/            Header, Landing, Specimen, OfficeDesk, Timesheet, WeeklyPanel, Art (SVG portrait, stamps)
src/data/                  assignments.ts (the week deck), specimen.ts (hand-written training copy)
src/engine/api.ts          Pollinations client (chat, JSON chat with one retry, errors)
src/engine/oauth.ts        Pollinations Pay sign-in (OAuth code + PKCE, session token, drafts)
src/engine/review.ts       ORACLE-9 prompts, review/weekly validators, Brownie Points
src/engine/screen.ts       local screen before any model call
src/engine/office.ts       pure state machine and stamps
src/engine/storage.ts      validated localStorage state and per-attempt drafts
src/styles.css             the 1974 office: formica, mustard, avocado, burnt orange, typewriter paper
community/                 employee-handbook.md (deck, prompts, KPI template)
e2e/smoke.mjs              Playwright smoke test + report.json
docs/screenshots/          desktop and phone screenshots used in this README
```

## Development status

Checked on 2026-12-23 in this workspace (Node 24, npm 11):

- `npm run typecheck` — passes (`tsc -b`, strict).
- `npm test` — 48 of 48 unit tests pass (5 files).
- `npm run build` — passes (Vite, static `dist/`).
- `node e2e/smoke.mjs` — passes, exit 0, **0 console errors and 0 page errors** on desktop
  (1280×900) and phone (390×844). It verifies:
  - signed out: landing and hand-written specimen with **zero Pollinations requests**; wrong draft
    refused locally; valid draft gated behind sign-in and kept across reload; one clarification
    memo; the sign-in button leads to `enter.pollinations.ai/authorize` with `response_type=code`,
    PKCE `S256`, `scope=profile usage`, `models=text`, `budget=3`, `expiry=7`, state, exact
    redirect URI and no `sk_`;
  - signed in with a **stubbed** model endpoint: Monday returned once, revised, accepted (9/10, 90
    Brownie Points, no first-time bonus); Tuesday to Friday accepted; 5 of 5 memos filed, 4 of 5
    first-time passes, 450 Brownie Points; quarterly review shows the headline, the quoted line,
    rating and promotion stamps; every request carried the player's Bearer token, asked for a JSON
    object, used `openai/gpt-5.4-nano`; state and certificate survive a reload with no extra call
    (7 calls total);
  - phone 390×844: clock in, submit, accept, no horizontal overflow, every visible button at least
    36 px tall.
- **Live signed-in marking was not tested.** There is no Pollinations key in this workspace, and a
  fresh anonymous call to `gen.pollinations.ai/v1/chat/completions` from the browser answered
  **HTTP 401 ("A valid API key is required")**. The model calls in the smoke test are intercepted
  with realistic JSON; the request shape (URL, method, headers, body) is real. A key-gated live run
  — sign in, submit one memo, read the verdict, request the weekly review — still needs to be done
  once by a person with a Pollinations account.
- The **specimen** is hand-written for the training folder. It is not model output and is labelled
  as such on the page.
- Not tested: browsers other than Chromium, a real OAuth token exchange and spend, and very long
  submissions beyond the 2,400-character form limit.

## Licence

MIT © 2026 GekkeTovie. See [LICENSE](LICENSE). The handbook and prompt texts in `community/` are
released under the same MIT licence.
