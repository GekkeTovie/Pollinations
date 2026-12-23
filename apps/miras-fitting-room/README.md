# Mira's Fitting Room

[![Made with pollinations.ai](https://raw.githubusercontent.com/pollinations/pollinations/main/packages/ui/src/brand/badge-made-with.svg)](https://pollinations.ai/?ref=badge)

**Try it on before you buy. Mira drapes the garment onto your photo, then tells you the truth, kindly.**

Mira's Fitting Room is a browser fitting room and a Chrome extension built for Pollinations quest
[#23943: Try it on before you buy](https://github.com/pollinations/pollinations/issues/23943). You bring a product photo and a
photo of yourself. Pollinations edits the pair so you wear the piece, then Mira the fitter writes two sentences, a fit score
and one practical tip. No sign-up wall, no server of ours, no photos stored anywhere except your own browser.

- **Play:** https://miras-fitting-room.vercel.app
- **Source:** https://github.com/GekkeTovie/miras-fitting-room
- **Quest:** https://github.com/pollinations/pollinations/issues/23943
- **Chrome extension:** [`extension/`](extension/README.md) (Manifest V3, load unpacked)
- Built by [GekkeTovie](https://github.com/GekkeTovie). MIT licence.

![Mira's Fitting Room landing page](docs/screenshots/desktop-hero.jpg)

![A try-on in the fitting room, with the curtain comparison and Mira's verdict](docs/screenshots/desktop.jpg)

| Phone: the counter | Phone: the mirror |
| --- | --- |
| ![Phone view of the hero and photo cards](docs/screenshots/mobile-hero.jpg) | ![Phone view of the curtain comparison and verdict](docs/screenshots/mobile.jpg) |

## What you can do

- **Bring two photos.** Drop or pick a product photo and a photo of yourself. Both are checked (JPG, PNG or WebP, up to
  8 MB), scaled to 1024 px and kept in this browser. Nothing leaves the tab until you press the big button.
- **Pick the garment and the fit.** Eight garment types (dress, shirt, blouse, jacket, coat, knitwear, trousers, skirt) and
  three fits: **Slim**, **True** and **Loose**, each with a plain-English blurb. Add an optional note for Mira
  ("Keep my glasses. Sleeves to the wrist.").
- **Step into the fitting room.** Sign in with Pollinations Pay, then Mira edits the two photos into a try-on picture. Drag
  the velvet curtain (or use the range control) to compare *Before* and *After*.
- **Read Mira's verdict.** A short headline, two honest sentences, a fit score out of ten shown as tailor's pins, and one
  practical tip. The verdict is validated and clamped; if the model trips twice, a hand-written fallback keeps the fitting
  useful.
- **Keep a rail of six fittings.** The last six try-ons hang on the rail as thumbnails in `localStorage`. Open one to see
  its picture and verdict again, or empty the rail in one click.
- **Read a free trial note without signing in.** Mira's local shop notebook gives a general note about the garment and fit
  you picked. It says plainly that it has not seen you, makes no AI call and makes no picture.
- **Take Mira shopping.** The Chrome extension adds a **"Try it on with Mira"** button under large product photos. The
  fitting room slides open in the side panel with the product already on the hanger.

The interface is fully in English.

## The cast

| Who | Role | In the app |
| --- | --- | --- |
| **Mira** | Fitter and shopkeeper | Warm, direct, never flatters and never insults. Writes the verdict, the score and the tip. |
| **Buttons** | The shop cat | Sits in the header as a yellow seal and counts the fittings on your rail. |

The shop itself is a small haberdashery: cream paper, houndstooth, tomato-red buttons, a measuring-tape top edge and tailor's
chalk notes. Look for the green chalkboard ("Measure twice. Try once.") and the mirror above the counter.

## How Pollinations is used

Pollinations is the only backend. Hosting is static Vercel; there is no server, database or function of our own. The browser
talks directly to two Pollinations surfaces:

| Purpose | Endpoint | Model / notes |
| --- | --- | --- |
| Sign in and pay | `https://enter.pollinations.ai/authorize`, `/api/oauth/token`, `/api/oauth/userinfo` | OAuth 2.0 authorization code with PKCE (`S256`). |
| Try-on picture | `POST https://gen.pollinations.ai/v1/images/edits` | `microsoft/mai-image-2.7-flash` (Quest credit, `paid_only: false`). JSON body with two image data URLs, `size: "1024x1024"`, `response_format: "b64_json"`. |
| Mira's verdict | `POST https://gen.pollinations.ai/v1/chat/completions` | `openai/gpt-5.4-nano` (Quest credit, `paid_only: false`), `response_format: { "type": "json_object" }`. |

The extension uses the same two generation models; for sign-in it uses the Pollinations **device flow**
(`POST https://enter.pollinations.ai/api/device/code`, then `POST /api/device/token`), which is meant for extensions and CLIs.

### Sign-in and payment

- **Sign in with Pollinations** starts `https://enter.pollinations.ai/authorize` with `response_type=code`, `scope=profile usage`,
  `models=text,image`, `budget=3`, `expiry=7`, a fresh `state` and an `S256` code challenge. The redirect URI is the current
  origin plus pathname, with no query or hash.
- A publishable App Key can be supplied at build time as `VITE_POLLINATIONS_APP_KEY=pk_…` and is sent as `client_id`. Without
  it, sign-in still works and the consent screen shows this site's hostname. **Never put a secret `sk_…` key in this
  frontend.**
- The callback `?code=…&state=…` is handled once in `src/main.tsx` before React mounts, so StrictMode cannot exchange the
  code twice. The player's name comes from `/api/oauth/userinfo`.
- The access token lives only in `sessionStorage` for the tab, is sent only to Pollinations, and expires with the session.
  No token reaches our hosting, logs or URL.
- Every try-on is billed to the player's own Pollinations balance through Pollinations Pay. The default path uses Quest
  credit models only; no paid-only model is called anywhere in the app.

### Cost per fitting

List prices from the live `GET https://gen.pollinations.ai/models` on **2026-12-23** (USD per token as returned, shown here
per million tokens for reading):

| Model | Prompt text | Prompt image | Completion text | Completion image |
| --- | --- | --- | --- | --- |
| `openai/gpt-5.4-nano` (verdict) | $0.15 / M | — | $0.94 / M | — |
| `microsoft/mai-image-2.7-flash` (try-on) | $3.75 / M | $6.00 / M | — | $25.50 / M |

One try-on makes **two calls**: one image edit and one text completion (at most 420 output tokens; the app retries the text
call once only if the reply is not valid JSON). A trial note makes zero calls. **The real cost of a signed-in try-on has not
been measured yet** — see [Development status](#development-status).

## Open for the community

Everything a builder needs to reuse or improve Mira is in the repository and under the MIT licence:

- **[`community/tryon-prompts.md`](community/tryon-prompts.md)** — the image prompt, the three fit phrases, the garment
  table, Mira's system prompt, the verdict JSON shape and the safety notes. Use it in your own shop tool, translate it, add a
  garment we missed or tune the wording for a fabric that keeps coming out wrong.
- **[`extension/`](extension/README.md)** — the Manifest V3 extension: content script, side panel, service worker, device-flow
  sign-in and a 3-step load-unpacked guide. Fork it for other shops or other models.
- **[`src/engine/`](src/engine)** — the Pollinations client, PKCE sign-in, prompt builder, image helpers and history rail,
  with unit tests next to them.

Pull requests and issues with a before/after picture are welcome.

## Run it locally

```bash
npm install
npm run dev        # http://localhost:3005
npm run build      # typecheck + production build
npm run preview    # http://localhost:4181
npm test           # vitest: 32 unit tests
npm run typecheck  # tsc -b
```

The extension has no build step: open `chrome://extensions`, turn on Developer mode, choose **Load unpacked** and pick the
`extension/` folder. See [`extension/README.md`](extension/README.md).

### Browser smoke test

`e2e/smoke.mjs` starts the preview server, drives Chromium at desktop (1280×900) and phone (390×844) sizes, fails on any
console or page error, saves the screenshots in `docs/screenshots/` and covers the sign-in redirect, both try-on flows, the
trial note, the rail and the guard rails: **43 checks, all passing, 0 console errors**.

```bash
npm i -D playwright && npx playwright install chromium
node e2e/smoke.mjs
```

Key-gated calls (`/v1/images/edits` and the signed-in verdict call) are stubbed with `page.route` in the smoke test because a
real Pollinations key is not kept in the repository. The test asserts the exact request shape sent to Pollinations (model,
prompt, image order, auth header, prompt/response handling) and renders a stub image and stub verdict end to end. The trial
note is local, so it needs no stub. `e2e/last-run.json` holds the last result.

## Development status

Checked on 2026-12-23 in this repository:

- `npm run typecheck` — clean.
- `npm test` — 32 unit tests pass (prompt builder, fit words, note screening, verdict validation and clamping, counter note,
  image validation and scaling math, history trimming and parsing).
- `npm run build` — production build succeeds.
- `node e2e/smoke.mjs` — 43 checks pass, 0 console errors or page errors, desktop and phone. Screenshots saved.
- Sign-in redirect: verified that the button navigates to `enter.pollinations.ai/authorize` with `response_type=code`,
  `code_challenge_method=S256`, `scope=profile usage`, `models=text,image`, the app's redirect URI and a random `state`.
- Extension: `manifest.json` parses, `background.js`, `content.js` and `panel.js` pass `node --check`, the required
  permissions and hosts are listed, icons exist at 16/48/128 px.

Not yet verified, and worth a look before submitting:

- **A real signed-in try-on against the live image endpoint.** The request shape is tested against a stub; no real
  Pollinations key was used in this environment, so image quality, latency and real cost of `microsoft/mai-image-2.7-flash`
  are unmeasured. Anonymous browser calls to the text model are refused by Pollinations (browser requests need a key), which is
  why the trial note is local and makes no AI call.
- **A manual click-through of the unpacked extension in a real Chrome profile on real shop pages.** Background photo copying
  may fail on shops that serve images from hosts with strict CORS or hotlink protection; the panel then says so and you can
  pick the photo by hand. The extension is not in the Chrome Web Store.
- **A real try-on with real people and garments.** The fixtures in the smoke test are small coloured PNGs. Photos of real
  people on a real phone were not tested; only the 390×844 Chromium viewport was.
- **Mobile Safari and Firefox.** Tested in Chromium only. The app uses standard `fetch`, `crypto.subtle`, canvas and
  `AbortSignal.any` (widely available since 2024).
