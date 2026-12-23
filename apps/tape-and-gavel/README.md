# Tape & Gavel

[![Made with pollinations.ai](https://raw.githubusercontent.com/pollinations/pollinations/main/packages/ui/src/brand/badge-made-with.svg)](https://pollinations.ai/?ref=badge)

**Every clip stands trial.**

Tape & Gavel is a browser-only fact checker for videos and podcasts, built for Pollinations quest
[#23942: Check the claims in a video](https://github.com/pollinations/pollinations/issues/23942).
Bring a transcript or a recording. **Clerk Wren** lists the checkable claims. **Bailiff Okafor**
pulls live evidence with web search. **Judge Marrow** rules on each count — Supported, Misleading,
Disputed, Unsupported or Not checkable — and shows the sources they leaned on.

- **Try it:** https://tape-and-gavel.vercel.app
- **Source:** https://github.com/GekkeTovie/tape-and-gavel
- **Quest:** https://github.com/pollinations/pollinations/issues/23942
- Built by [GekkeTovie](https://github.com/GekkeTovie). MIT licence.

![Tape & Gavel on desktop: the specimen on the docket](docs/screenshots/desktop.jpg)

## What you can do

- **Bring a recording three ways.** Paste a transcript (with optional `[mm:ss]` marks), upload an
  audio or video file to be transcribed, or load the built-in specimen, *The Lighthouse
  Transcript* — a short fictional radio segment with four mixed claims.
- **Open court.** Clerk Wren reads the record and puts up to six checkable factual claims on the
  docket. Each count comes with a verbatim quote, a time mark, and a note on why it matters.
- **Let the Bailiff gather evidence.** When you are signed in, Bailiff Okafor runs a live web
  search per claim (the hosted Exa MCP server) and hands the pages to the Judge. Sources shown on
  a card are **only** pages that search really returned; a URL the Judge invents is dropped.
- **Read the ruling.** Each count gets a red-pen stamp, a confidence meter (low / medium / high),
  and a plain-English paragraph. A summary opens the docket: *"The court finds 2 supported,
  1 misleading, 1 unsupported."*
- **Jump back into the record.** Every count links to its line in the transcript panel. On a
  phone the verdict, reason, quote and sources come first, in that order.
- **Trial line and desk check.** Signed-out visitors in the gallery can press *Open court
  (trial)*: the request goes out on the free text model without a key and no live sources are
  searched. Rulings in that mode are labelled **Desk check** — they come from the model's own
  knowledge, cite nothing, and confidence is capped at medium. When Pollinations requires a key
  for anonymous calls (it did on 2026-12-23, see Development status), the court says the trial
  line is closed and asks you to sign in instead; your transcript is kept.
- **Upload a recording.** On the Upload tab, MP3, M4A, WAV, WebM, MP4 or MOV up to 50 MB is sent
  to `microsoft/mai-transcribe-2.5` after you sign in. The transcript lands in the paste tab so
  you can fix names before opening court.
- **Keep your place.** Your transcript survives the sign-in redirect (`sessionStorage` draft). No
  transcript is stored on a server; there is no server of our own.

## The court

| Who | Job |
| --- | --- |
| **Judge Marrow** | Presides. Rules on each claim from the evidence and writes the reason. |
| **Clerk Wren** | Keeps the record. Turns the transcript or recording into a clean list of claims. |
| **Bailiff Okafor** | Admits the evidence. Searches the live web with Exa for every count. |

The full marking guide for Judge Marrow is in [`community/verdict-rubric.md`](community/verdict-rubric.md).
The built-in specimen with its four expected verdicts is in
[`community/specimen-lighthouse.md`](community/specimen-lighthouse.md).

## How Pollinations is used

Pollinations is the only backend. Hosting is static Vercel; there is no server, database or
function of our own. The browser talks directly to three Pollinations surfaces:

| Purpose | Endpoint | Model or tool | Access on 2026-12-23 |
| --- | --- | --- | --- |
| Sign in / pay | `https://enter.pollinations.ai/authorize`, `/api/oauth/token`, `/api/oauth/userinfo` | OAuth 2.0 code + PKCE (`S256`) | Free |
| Extract claims, rule on claims | `POST https://gen.pollinations.ai/v1/chat/completions` | `openai/gpt-5.4-nano` | Quest credit (`paid_only: false`) |
| Evidence per claim | `POST https://gen.pollinations.ai/mcp/exa` (`web_search_exa`) | Hosted Exa MCP server | Quest credit, about $0.007 per search |
| Upload transcription | `POST https://gen.pollinations.ai/v1/audio/transcriptions` | `microsoft/mai-transcribe-2.5` | Quest credit (`paid_only: false`) |

Only free Quest-credit models are used; paid-only models are not part of the default path.

### Prices and cost per sitting

From the live `GET https://gen.pollinations.ai/models` list, checked **2026-12-23**:

| Item | List price |
| --- | --- |
| `openai/gpt-5.4-nano` prompt tokens | $0.15 per million tokens |
| `openai/gpt-5.4-nano` completion tokens | $0.9375 per million tokens |
| `microsoft/mai-transcribe-2.5` | $0.0000278 per audio second (about $0.10 per hour) |
| Exa `web_search_exa` | about $0.007 per search |

Rough list-price sums (calculated, not measured against a live bill):

- **Desk check, six claims:** 1 extraction (~900 in / 250 out) + 6 rulings (~700 in / 230 out)
  ≈ **$0.0023** in text calls. No searches.
- **Evidence check, six claims:** the same text calls plus 6 searches ≈ **$0.0023 + $0.042 ≈
  $0.045**.
- **A ten-minute recording:** transcription ≈ **$0.017**, plus the sitting above.

The app makes one extraction call and then one evidence search and one ruling per claim, one
after another. There are no hidden retries and no background calls. If a search fails, the ruling
still happens and the card says the evidence search was unavailable.

### Sign-in and payment

- **Sign in with Pollinations** starts `https://enter.pollinations.ai/authorize` with
  `response_type=code`, `scope=profile usage`, `models=text,audio`, `budget=3`, `expiry=7`, a
  per-login `state`, and an `S256` code challenge. The redirect URI is the current origin plus
  pathname, with no query or hash.
- A publishable App Key can be supplied at build time as `VITE_POLLINATIONS_APP_KEY=pk_…`; it is
  sent as `client_id`. Without it, sign-in still works and shows the site's hostname. **Never put
  a secret `sk_…` key in this frontend.**
- The callback `?code=…&state=…` is handled once in `src/main.tsx` before React mounts, so
  StrictMode cannot exchange the code twice. The code is exchanged at `/api/oauth/token` with the
  PKCE verifier; the name shown next to "Signed in as" comes from `/api/oauth/userinfo`.
- The access token lives only in `sessionStorage` for the tab, is sent only to Pollinations, and
  expires with the session (there is no refresh token; sign in again when it ends). No token
  reaches our hosting, logs or URL.
- Every call is billed to the player's own Pollinations balance through Pollinations Pay. The
  header shows **Evidence mode** when signed in and **Desk check** when not.

## Open for the community

Two ready-to-reuse pieces live in [`community/`](community/):

- [`community/verdict-rubric.md`](community/verdict-rubric.md) — the five verdicts, the Judge's
  full system prompt and the "cite only admitted evidence" rule. Copy it into your own fact-check
  tool, classroom or newsroom and adapt the verdicts to your beat.
- [`community/specimen-lighthouse.md`](community/specimen-lighthouse.md) — *The Lighthouse
  Transcript* with its four expected verdicts, free to reuse or translate as a test fixture.

Ideas that would make good community add-ons (not built here):

- A deck of specimen transcripts for other beats (science, sport, elections) with expected
  verdicts, in the same format as `specimen-lighthouse.md`.
- Translations of the rubric and the UI strings.
- A "claim timeline" view that groups counts by time mark.

## Run locally

Requires Node 20 or newer.

```bash
npm install
npm run dev        # http://localhost:3002
npm run typecheck
npm test
npm run build
npm run preview    # http://localhost:4182
```

The browser smoke test runs the production preview in headless Chromium (Playwright):

```bash
NODE_PATH=/path/to/playwright/node_modules npm run e2e
```

It checks the OAuth sign-in URL, the signed-out desk-check flow, the signed-in evidence flow at
desktop (1280×900) and phone (390×844) widths, zero console and page errors, and saves the
screenshots in `docs/screenshots/`. Pollinations chat and Exa MCP are intercepted with realistic
stub replies for the signed-in flow so the test is deterministic; one real anonymous trial call
is attempted and reported, but is not required to pass.

## Tests

- `npm test` — 26 unit tests (`vitest`): timestamp parsing and normalisation, transcript
  segmentation (marked, unmarked, continuation lines, prose chunks), claim validation (drops,
  dedupe, record-only time marks, six-claim cap), verdict enum, confidence clamping, source
  whitelist, desk-check vs evidence-check behaviour, retry on bad JSON, Exa MCP parsing (plain
  JSON and SSE), error codes and docket summary.
- `npm run e2e` — 53 browser checks on the built app (see above).

## Development status

Checked on 2026-12-23 in this workspace:

- `npm run typecheck` passes (TypeScript strict, project references).
- `npm test` passes: 26 / 26 tests.
- `npm run build` passes (Vite production build).
- `npm run e2e` passes: 53 / 53 checks, zero console errors and zero page errors at desktop and
  phone widths. Screenshots: [`docs/screenshots/desktop.jpg`](docs/screenshots/desktop.jpg),
  [`docs/screenshots/mobile.jpg`](docs/screenshots/mobile.jpg).
- **Live signed-in flow was not tested** — there was no funded Pollinations key in the build
  environment. The signed-in evidence path (chat + Exa MCP + transcription) was exercised in the
  browser with intercepted network replies shaped like the real API (including an invented URL
  and an uncited decoy result to prove the source whitelist). The OAuth authorize URL was captured
  and checked, but a real consent + token exchange was not completed here.
- **Anonymous trial:** on 2026-12-23 the free text endpoint answered anonymous calls earlier in
  the day, then returned `401 {"error":{"message":"A valid API key is required…"}}` for the rest
  of the session. The app handles that gracefully: without a key the trial line reports it is
  closed and asks the visitor to sign in, keeping the transcript in the draft. If Pollinations
  opens anonymous calls again, the trial path works without any code change.
- Verdicts come from a language model and a web search. They are a starting point for your own
  reading, not a final word.
