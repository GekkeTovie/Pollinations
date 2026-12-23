# Slow Brush

[![Made with pollinations.ai](https://raw.githubusercontent.com/pollinations/pollinations/main/packages/ui/src/brand/badge-made-with.svg)](https://pollinations.ai/?ref=badge)

**Three painters. One easel. Every brushstroke in view.**

Slow Brush is a browser-only attic studio built for Pollinations quest
[#23937: Watch an AI paint by hand](https://github.com/pollinations/pollinations/issues/23937).
You give a resident painter a subject. The text model writes a **drawing script** — a short list of
brush commands — and the studio paints it on a real canvas one stroke at a time: washes, ink lines,
curves, hatching, dots and a red seal. You can pause, scrub the timeline, slow it down, speed it up,
repaint with a new seed and save the picture.

- **Watch:** https://slow-brush.vercel.app
- **Source:** https://github.com/GekkeTovie/slow-brush
- **Quest:** https://github.com/pollinations/pollinations/issues/23937
- Built by [GekkeTovie](https://github.com/GekkeTovie). MIT licence.

![Slow Brush on desktop](docs/screenshots/desktop.jpg)

## What you can do

- **Watch a free specimen right away.** Three hand-written drawing scripts (one per painter) paint
  themselves on the easel. They make zero network calls and need no sign-in.
- **Give a painter a subject.** Type your own or pick one of the studio's prompt cards. Choose Vera
  Vellum, Pip Poster or Moss and press **Paint**. One text-model call returns the script.
- **Watch it paint by hand.** Every stroke is drawn in order with eased timing, a visible brush tip,
  a paper grain, a lamp glow and a vignette. Pause, scrub the timeline, switch speed (0.5×, 1×, 2×,
  4×), repaint with a new seed, save a PNG or copy a share line.
- **See how the model drew this.** A panel counts the validated script by stroke kind (lines, curves,
  washes, dabs, the seal) and reports any strokes the studio dropped or clamped.
- **Keep a studio wall.** Your last six live paintings hang as thumbnails, stored in `localStorage` as
  their drawing scripts so the studio can paint them again when you click one.
- **Read the rules of the studio.** Unknown commands and colours outside a painter's palette are
  dropped; coordinates are clamped to the sheet; the script is capped at 160 strokes.

## The cast

| Painter | Style | Colours | Temperament |
| --- | --- | --- | --- |
| **Vera Vellum** | Ink & wash | `ink`, `vermilion` | Confident pen lines, smoky washes, one red accent and a `VV` seal. Buildings, weather, lighthouses. |
| **Pip Poster** | Flat gouache | `ink`, `tomato`, `teal`, `mustard`, `navy` | Bold flat shapes and poster colours. Night streets, trams, big moons, a `PP` seal. |
| **Moss** | Botanical watercolour | `ink`, `sage`, `clay`, `sky`, `plum` | Slow layered washes, wet dabs, stems and dew. Gardens, fruit, windowsills, an `M` seal. |

Each painter's full system prompt and the complete script format live in
[`community/drawing-script.md`](community/drawing-script.md).

## How Pollinations is used

Pollinations is the only backend. Hosting is static Vercel; there is no server, database or function of
our own. The browser talks directly to three Pollinations surfaces:

| Purpose | Endpoint | Notes |
| --- | --- | --- |
| Sign in / pay | `https://enter.pollinations.ai/authorize`, `/api/oauth/token`, `/api/oauth/userinfo` | OAuth 2.0 authorization code with PKCE (`S256`). |
| Drawing scripts | `POST https://gen.pollinations.ai/v1/chat/completions` | OpenAI-compatible chat completions with `response_format: { "type": "json_object" }`. |

Model: **`openai/gpt-5.4-nano`** — the default Quest-credit text model (`paid_only: false` on the live
list, checked 2026-12-23). It is text-and-image in, text out; every sitting uses one call with
`max_tokens: 4200` and `reasoning_effort: "minimal"`. A bad reply (not JSON, or fewer than three usable
strokes) is retried once; after that the sitting fails with a calm message.

List prices from `GET https://gen.pollinations.ai/models` on **2026-12-23**:

| | Price per 1M tokens | Price per token |
| --- | --- | --- |
| Prompt (text) | $0.15 | $0.00000015 |
| Cached prompt | $0.015 | $0.000000015 |
| Completion | $0.9375 | $0.0000009375 |

A typical script is roughly 500 prompt tokens (system prompt, schema guide and the prompt) and about
1,000–2,000 completion tokens of JSON, so **one sitting costs about $0.001–$0.002** at list prices.
No image model is called. **A live signed-in sitting and a live payment have not been measured yet** —
see [Development status](#development-status).

### Sign-in and payment

- **Sign in with Pollinations** starts `https://enter.pollinations.ai/authorize` with
  `response_type=code`, `scope=profile usage`, `models=text`, `budget=3`, `expiry=7`, a per-login
  `state`, and an `S256` code challenge. The redirect URI is the current origin plus pathname, with no
  query or hash.
- A publishable App Key can be supplied at build time as `VITE_POLLINATIONS_APP_KEY=pk_…`; it is sent
  as `client_id`. Without it, sign-in still starts and shows the site's hostname. **Never put a secret
  `sk_…` key in this frontend.**
- The callback `?code=…&state=…` is handled once in `src/main.tsx` before React mounts, so StrictMode
  cannot exchange the code twice. The code is exchanged at `/api/oauth/token` with the PKCE verifier;
  the name comes from `/api/oauth/userinfo`.
- The access token lives only in `sessionStorage` for the tab, is sent only to Pollinations, and ends
  with the session (there is no refresh token). No token reaches our hosting, logs, URLs or
  `localStorage`.
- The sitting is paid from the player's own Pollinations balance through Pollinations Pay. Scope
  `profile usage` is requested so the consent screen can show who is signing in; the app does not call
  the account API.

## Open for the community

Everything that makes a painter is plain text in this repo:

- [`community/drawing-script.md`](community/drawing-script.md) — the full JSON drawing-script schema,
  what the validator clamps and drops, timing weights, the fixed palette, **all three painter system
  prompts** and a four-step guide to adding your own painter.
- [`community/prompt-cards.json`](community/prompt-cards.json) — the studio's 12 prompt cards
  (`id`, `text`, `mood`). The app's deck (`src/data/promptCards.ts`) must stay identical; a unit test
  checks this.
- [`src/data/specimens.ts`](src/data/specimens.ts) — three hand-written specimen scripts that are
  open to remix and make no network calls.

If you add a painter, a prompt card or a specimen, open a PR or fork the format for your own canvas.

## Run locally

Needs Node 20 or newer.

```bash
npm install
npm run dev        # http://localhost:3007
npm run typecheck  # tsc -b --pretty false
npm test           # vitest run
npm run build      # tsc -b && vite build  -> dist/
npm run preview    # serves dist/ on http://localhost:4191
```

### Browser smoke test

`e2e/smoke.mjs` starts the preview server, drives Chromium with Playwright at 1280×900 and 390×844,
fails on any console error or page error, and writes JPEG screenshots to `docs/screenshots/`.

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

`npm test` runs 48 unit tests in four files:

- `src/engine/script.test.ts` — stroke validation: clamps, unknown kinds, palette and painter colour
  rules, point caps, seal labels, 3-stroke minimum, 160-stroke cap, fenced JSON parsing; timeline
  determinism (same script + seed → same fingerprint), ordering, `progressAt`, easing, stroke counts.
- `src/engine/render.test.ts` — coordinate mapping, Catmull-Rom curve sampling, length-based polyline
  truncation, hatch line spacing and rotation, brush tip travel for every stroke kind.
- `src/engine/gallery.test.ts` — studio wall round-trip, newest first, six-entry cap, de-duplication,
  corrupt storage and blocked storage handling.
- `src/data/specimens.test.ts` — painter prompts, prompt cards matching the open JSON, specimen
  validity and one specimen per painter; `requestPainting` request shape, retry once then clean
  failure, error copy.

The browser smoke test (`e2e/smoke.mjs`, 43 checks) covers:

1. Signed-out desktop: the Vera specimen paints itself to the end, the canvas holds real paint
   (1024×1024, many colour buckets, ink and warm samples), the stroke panel lists 24 strokes by kind,
   the wall is empty, zero console errors.
2. Sign-in gate and OAuth URL: pressing Paint signed-out opens the gate with the Pollinations Pay
   explanation and makes no request; the sign-in button lands on `enter.pollinations.ai/authorize`
   with code + PKCE S256, `scope=profile usage`, `models=text`, `budget=3`, `expiry=7`, a state token,
   the right `redirect_uri`, and no secret or fragment.
3. Signed-in (stubbed chat endpoint): the request carries the tab token as a Bearer header, uses
   `openai/gpt-5.4-nano`, JSON object mode, Pip Poster's system prompt and the prompt text; the stub
   script is validated, painted, titled, counted (6 strokes), shown as a live sitting and hung on the
   wall; scrubbing the timeline pauses, resuming finishes without duplicating the wall entry; zero
   console errors.
4. Mobile 390×844: the Moss specimen paints 41 strokes to the end, no horizontal overflow, every
   button is at least 32 px high, the canvas holds real paint, zero console errors.
5. An anonymous probe records today's answer from the free endpoint.

Screenshots in `docs/screenshots/`: `desktop.jpg`, `desktop-live.jpg` (stubbed live sitting),
`mobile.jpg`, `mobile-studio.jpg`.

## Development status

Checked in this workspace on 2026-12-23:

- `npm run typecheck`, `npm test` (48/48), `npm run build` and the browser smoke test (43/43) pass.
- The renderer, validator, timeline, studio wall, prompt cards and OAuth URL were exercised in real
  Chromium desktop and mobile viewports with zero console errors.
- **Anonymous live model calls do not work from this workspace.** A fresh request with no key to
  `gen.pollinations.ai/v1/chat/completions` returns HTTP 401 (`A valid API key is required`); the probe
  in `e2e/report.json` records this. That is why the free path is the hand-written studio specimens
  and live sittings require Pollinations Pay sign-in.
- **Not verified:** a real signed-in sitting against the live model (script quality, latency, actual
  token use and cost), a real OAuth token exchange and payment, and live rendering of a model-written
  script. Those paths were tested against a stubbed endpoint and with unit tests only.
- Not tested in Firefox or Safari; the app uses standard Canvas 2D, `roundRect` and `AbortSignal.any`.

## Project structure

```text
src/
  App.tsx                  studio state, playback loop, sign-in gate, wall
  components/Easel.tsx     the canvas
  components/StrokePanel.tsx  "How the model drew this"
  components/Wall.tsx      studio wall thumbnails (re-drawn from scripts)
  engine/api.ts            Pollinations client (chat, JSON retry, errors)
  engine/oauth.ts          Pollinations Pay OAuth code + PKCE
  engine/paint.ts          requestPainting: messages -> chatJson -> validated script
  engine/script.ts         schema, validator, timing, deterministic sequence
  engine/render.ts         palette, curves, hatching, brush tip, canvas renderer
  engine/gallery.ts        studio wall storage
  data/painters.ts         schema guide and the three painter prompts
  data/specimens.ts        three hand-written specimen scripts
  data/promptCards.ts      prompt cards (mirrors community/prompt-cards.json)
community/                 open drawing-script guide and prompt-card deck
e2e/smoke.mjs              Playwright browser smoke test (+ report.json)
docs/screenshots/          JPEG screenshots from the smoke test
```
