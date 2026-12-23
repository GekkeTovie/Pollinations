# Pollinations quest briefs (2026-12-23)

English product briefs for the 15 open quests. Sources: the live issues on
`pollinations/pollinations` (read 2026-12-23) and the quest list in
`prompts/pollinations-quests-upgrade-20261223.md`.

Rules for every entry:

- Full English UI. Own world, name, cast and look. Warm and handmade, not a template.
- Pollinations is the only backend. Hosting is static (Vercel). No server, database or function of our own.
- Sign in with Pollinations Pay (OAuth code + PKCE, scope `profile usage`). The player pays from their own
  balance. The default path uses Quest-credit models only (`paid_only: false`).
- No token in `localStorage`, a URL, logs or analytics. Token lives in `sessionStorage` for the tab.
- Shared client: `kit/api.ts` and `kit/oauth.ts` in the workspace. Copy them into `src/engine/` and adapt
  `beginSignIn` scopes/models to what the app needs.
- Each app repo has: `README.md` (with a section **Open for the community**), `docs/screenshots/`, a
  `community/` folder with the open prompt, schema, card set, deck or template, unit tests (`vitest`),
  and typecheck + build green.
- Free text model: `openai/gpt-5.4-nano` (verified: answers without a key in trial mode).
- Key-gated free models: image edit `microsoft/mai-image-2.7-flash` (`/v1/images/edits`, `image` +
  `prompt`), embeddings `openai/text-embedding-3-small` (`/v1/embeddings`), speech
  `openai/tts-1` (`/v1/audio/speech`), transcription `microsoft/mai-transcribe-2.5`
  (`/v1/audio/transcriptions`), web search through the hosted Exa MCP
  (`POST https://gen.pollinations.ai/mcp/exa`, tool `web_search_exa`, about $0.007 per search, works
  with Quest credit; see `searchWeb` in `kit/api.ts`).
- Trial mode: text-only apps may let a visitor try one or two real answers without signing in, clearly
  labelled "Trial mode". Key-gated features always ask for sign-in.
- Commits as GekkeTovie, no AI attribution in commits, README or UI.

## Competition read (open PRs on 2026-12-23)

| Quest | Open PRs | Our angle |
| --- | --- | --- |
| #23943–#23934 (9 app quests) | none found (app submissions, not PRs) | Be first with a finished, tested, public entry. |
| #23903 | 2 PRs + 1 docs PR (#23929, #23907, #24034) | Same field name `expiresAt` everywhere, extend hint, tests for all three surfaces. |
| #23902 | 1 PR (#23908) | Types tested against the runtime's real limits; runner enforces 16/8/64 and reports usage. |
| #23901 | 1 PR (#23910) | Tool list generated from the servers' own definitions, catalog stays cacheable, docs mention it. |
| #23900 | 2 PRs (#23909, #23927) | Completions for bash/zsh/fish with live model names; `--quest-credit` composes with `--type` and `--json`. |
| #23271 | 22 PRs (3 are ours: #23649–#23651) | One focused design gap not covered by the open PRs; before/after screenshots desktop + phone, light + dark. |
| #19174 | 7 PRs (add tools to existing servers) | A new angle that is not in the catalog yet; own server with tests and a price. |

---

## App quests

### 1. #23943 Try it on before you buy — "Mira's Fitting Room"

- Repo `miras-fitting-room`, live `https://miras-fitting-room.vercel.app`.
- World: a tiny haberdashery that lives in your browser toolbar. Mira, the shop's fitter, gives honest,
  kind verdicts on how a garment sits on *your* photo. The shop cat, Buttons, keeps a tally of fittings.
- Form: Chrome Manifest V3 extension in `extension/` (content script adds a "Try it on with Mira" button
  under product photos on shopping pages; click opens a side panel with the fitting room) plus the same
  fitting room as a web demo at the live URL so reviewers can test without installing anything.
- Demo flow: drop or pick a product photo and a photo of yourself (both stay in the browser); choose
  the garment type and fit (slim / true / loose); press "Step into the fitting room". Calls
  `/v1/images/edits` with `microsoft/mai-image-2.7-flash`, prompt combines your prompt template + fit
  words; shows before/after with a curtain-wipe slider; Mira writes a 2-sentence verdict + fit tip
  (text model, JSON). History of fittings stays in `localStorage` as thumbnails (small, compressed).
- Look: haberdashery: cream paper, houndstooth, tomato-red buttons, measuring-tape yellow, Fraunces
  display + Atkinson Hyperlegible Next. Hand-drawn tailor's chalk marks.
- Cast: Mira (fitter, warm, direct), Buttons (cat, silent judge shown as a small illustrated seal).
- Open for the community: `community/tryon-prompts.md` (garment prompts and fit words) and
  `extension/README.md` (load unpacked in 3 steps).
- Tests: prompt builder, fit-word mapping, image validation (type/size), history trimming; browser smoke
  desktop + phone with zero console errors.

### 2. #23942 Check the claims in a video — "Tape & Gavel"

- Repo `tape-and-gavel`, live `https://tape-and-gavel.vercel.app`.
- World: a small newsroom courtroom where every clip stands trial. Judge Marrow presides; Clerk Wren
  keeps the transcript; Bailiff Okafor admits the evidence. Each factual claim is a count on the docket.
- Flow: bring a recording in three ways: (a) paste a transcript (with optional `[mm:ss]` marks),
  (b) upload an audio or video file (transcribed with `microsoft/mai-transcribe-2.5`, shown as a
  transcript first), (c) try the built-in specimen "The Lighthouse Transcript". Press "Open court":
  the text model extracts up to 6 checkable factual claims as JSON (claim, quote, timestamp if known,
  why it matters). For each claim, Bailiff runs `web_search_exa` (through `searchWeb`) when signed in,
  then the model gives a verdict: `Supported`, `Misleading`, `Disputed`, `Unsupported` or `Not checkable`
  with a one-paragraph reason and a confidence (low/medium/high), citing only URLs that came back from
  search. Without sign-in, verdicts fall back to "desk check" mode and say clearly that no live sources
  were searched. Sources appear as evidence tags with links.
- Look: newsprint cream + ink blue + red pencil, stamped verdicts, docket typography (Fraunces +
  IBM Plex Mono). Mobile-first reading order: verdict, reason, quote, sources.
- Open for the community: `community/verdict-rubric.md` (what each verdict means) and
  `community/specimen-lighthouse.md` (the built-in transcript, a public-domain-style piece with 4
  mixed-true/false claims).
- Tests: transcript segmentation + timestamp parsing, claim validation, verdict enum, source
  whitelist (only returned URLs), URL-to-timestamp links; browser smoke with the built-in specimen in
  trial/desk-check mode.

### 3. #23941 A tutor that only asks questions — "The Question Garden"

- Repo `the-question-garden`, live `https://the-question-garden.vercel.app`.
- World: a walled greenhouse at dusk where an old gardener, Quill, teaches by asking. Every answer you
  reach is a seed; the garden grows as you think.
- Flow: pick a seed (e.g. "Why do we get seasons?", "Fractions without fear", "What makes a poem a poem?"),
  write your own topic, or bring homework text. Quill asks exactly one question per turn, never explains,
  never states facts as answers (system rule + output validation; on failure, retry once; if still bad,
  fall back to a safe Socratic template). Buttons: "I'm stuck" (Quill asks a smaller question), "Give me
  a nudge" (a hint in question form), "Harvest" (after >= 4 turns: the model summarizes in questions only
  what you worked out, and the learner writes the takeaway in their own words). The garden panel draws a
  stem with one leaf per turn and a bloom per "aha" the learner marks.
- Look: botanical dusk: deep leaf green, terracotta, pressed-flower borders, cream cards, Fraunces
  italic headings + Atkinson body. No chat bubbles: each question is a seed packet card laid on a wooden
  bench; learner replies on paper slips.
- Cast: Quill (gardener-tutor, patient, plain words).
- Open for the community: `community/quill-persona.md` (the full system prompt) and
  `community/question-ladder.md` (seed topics and starter questions).
- Tests: question-only guard (rejects statements, requires "?"), one-question-per-turn guard, retry
  and fallback, topic seeds, turn counter; browser smoke with a real trial-mode turn if reachable
  (allow 1 trial turn) plus offline guard tests.

### 4. #23940 A council of voices answers your question — "The Hearth Council"

- Repo `the-hearth-council`, live `https://the-hearth-council.vercel.app`.
- World: a round stone table by the fire in the lighthouse inn at the end of the mole. Six regulars have
  answered the same kind of question for thirty years from six different lives.
- Cast (fixed, each with a voice card in `community/voices.json`):
  Ilse the Ferrywoman (practical, 52, reads currents and people), Brother Ansel (philosopher, 61,
  gentle and exact), Nia the Bowler (stand-up comic, 29, blunt and funny), Old Tobias (harbour
  watchman, 74, cautious history), Rook the Messenger (bike courier, 22, hopeful, fast), and
  The Keeper (chair, 45, sums up without taking sides).
- Flow: ask one real-life question (with a few example chips: "Should I move back home?",
  "My friend owes me money", "I got a job offer I don't feel ready for"). Pick 3 to 6 voices.
  Each answers in turn (text model, own system card, 2-4 sentences, no lists). The Keeper then draws
  the table together in three short blocks: "The common thread", "Where the table splits", and
  "One thing to try this week". Optional: "Hear the table" plays each answer aloud with `openai/tts-1`
  (different voices) after sign-in; show cost notice.
- Look: firelit cellar: burgundy, ember orange, warm cream, carved wood; each voice has a paper card
  with a small emblem; the reading order follows the circle. Fraunces + Atkinson. Mobile: stacked cards
  with progress dots, not a three-column grid.
- Open for the community: `community/voices.json` (persona cards that anyone can reuse or extend) and
  `community/house-rules.md` (how a council answers).
- Tests: council assembly (which voices, order, Keeper last), response validation (non-empty, <= 90
  words), TTS voice mapping, sign-in scopes; browser smoke of the landing + a trial question if the
  trial path is offered (label it), else stubbed council render.

### 5. #23939 A game the AI judges: words or doodles — "Bramble's Parlour"

- Repo `brambles-parlour`, live `https://brambles-parlour.vercel.app`.
- World: the parlour of Mrs. Bramble's boarding house, where Headmaster Bramble sets silly, precise
  parlour trials after supper and marks them out of ten with a red pen. Five permanent guests play
  against you: the Widow Pemberton, the Colonel, the Twins, the Poet, and the Dog (the Dog always
  scores 2).
- Modes: "One Line" (type the best line for a trial, e.g. "Apologise to the chair you just broke",
  "Sell sand to a sailor") and "Doodle" (draw on a canvas with three chalk colours, brush sizes and an
  eraser; the canvas becomes a PNG data URL sent to the vision text model). The judge returns JSON
  `{ score: 0..10, verdict, why, oneTip }`. Show the red-marked card with a stamp ("Bramble approves",
  "Needs mustard", "See me after supper"). Five trials per sitting; scoreboard with the guests; daily
  sitting seeded by date plus free play. Reject empty or hateful entries with a playful local refusal.
- Look: Victorian boarding-house: wallpaper green, gaslight amber, cream cards, ink, red marking pen,
  Fraunces + Atkinson; the dog's scorecard is a running joke.
- Open for the community: `community/trials.json` (40 trials: text and doodle prompts) and
  `community/marking-rubric.md` (what 1–10 means, and the judge's system prompt).
- Tests: trial seeding, scoreboard math, judge JSON validation + clamping, canvas-to-PNG export, local
  refusal; browser smoke with a real One Line trial in trial mode if reachable, else stub, and a Doodle
  draw + stub judge.

### 6. #23938 Role reversal: you work for the AI — "The Prompt Office"

- Repo `the-prompt-office`, live `https://the-prompt-office.vercel.app`.
- World: 1974, the third floor of the Ministry of Good Output. The computers were promoted to
  management. You are a junior prompt clerk; your line manager is Director ORACLE-9. Doris from HR
  runs the tea trolley and sends memos.
- Flow: clock in. ORACLE-9 assigns a task on a memo card with an absurd, precise constraint and a KPI
  (e.g. "Write an apology to a toaster in exactly three lines. Tone: sincere. No word longer than
  eight letters."). You type your deliverable; you may ask for clarification once ("Send a memo", one
  short reply). Press "Submit to Director ORACLE-9": the model reviews it in character against the KPI
  and returns JSON `{ accepted, score 0..10, review, remark, nextAssignmentHint }`. Accepted work earns
  Brownie Points and a stamp; rejected work gets one revision chance. Five assignments make a week, then
  a quarterly performance review that looks back at all five (funny, specific, quotes your own lines).
  A timesheet panel shows assignments, scores and stamps.
- Look: 1974 office: mustard, avocado, burnt orange, formica cream, dot-matrix / typewriter feel,
  punch-card borders, portrait of a mainframe. Courier Prime / IBM Plex Mono + Fraunces for headings.
  Memo slips and rubber stamps. Mobile: one form card at a time.
- Cast: Director ORACLE-9, Doris from HR, the building computer.
- Open for the community: `community/employee-handbook.md` (task deck, boss persona prompt, KPI
  template) so others can add tasks.
- Tests: assignment progression, acceptance/rejection + revision rule, score clamping, weekly review
  assembly, local refusal of harmful submissions; browser smoke with a real assignment + submission in
  trial mode if reachable, else stub.

### 7. #23937 Watch an AI paint by hand — "Slow Brush"

- Repo `slow-brush`, live `https://slow-brush.vercel.app`.
- World: a late-night attic studio where three resident painters take turns at the easel. You watch
  every brushstroke appear, one at a time.
- Idea: the text model does not generate a picture; it writes a *drawing script* — a JSON list of brush
  commands (line, curve, polygon, ellipse, hatch, wash, dot, seal) with a small fixed palette
  (paper, ink, 3 painter colours). The app validates the script (bounds 0..100, max 160 strokes, known
  colours) and renders it on a canvas stroke by stroke with a visible brush tip, eased timing and a
  paper grain overlay.
- Painters: **Vera Vellum** (ink & wash, monochrome + red seal), **Pip Poster** (bold flat gouache
  shapes), **Moss** (botanical watercolour: many soft wet dabs). Each has a system prompt that shapes
  its script. Flow: type a prompt or pick from the studio's prompt cards ("a lighthouse in fog",
  "sleeping cat on a radiator", "the last tram"). Pick a painter; press "Paint". Controls: speed
  (0.5x / 1x / 2x / 4x), pause/resume, scrub the stroke timeline, repaint with a new seed, save PNG,
  copy share text. Show a "how the model drew this" panel with stroke counts by kind. Keep a
  studio wall of the last 6 paintings in `localStorage` (small PNGs or scripts).
- Look: dark studio: charcoal walls, warm lamp halo, easel wood, paint-splattered UI; Fraunces +
  Atkinson. Mobile: canvas full-width, controls as a bottom tray.
- Open for the community: `community/drawing-script.md` (the JSON schema + the three painter prompts)
  and `community/prompt-cards.json`.
- Tests: script validation (clamps, rejects bad kinds/colours, caps strokes), deterministic renderer
  (same script + seed → same canvas hash via a small pure sequence builder), easing/timing math,
  prompt-card deck; browser smoke: generate a real painting from a prompt in trial mode (text model is
  free), check strokes drew and no console errors.

### 8. #23936 A game played with embeddings — "Between Two Words"

- Repo `between-two-words`, live `https://between-two-words.vercel.app`.
- World: a map room where meanings are places. The Cartographer hands you a daily map with three
  bridges and one buried treasure word.
- Game (daily, same for everyone, seeded by UTC date from the deck in `community/puzzle-deck.json`):
  1. **Bridge** (3 rounds): two anchor words are placed on the map (e.g. `ferry` and `moon`). Find a
     word that sits near the midpoint of their meaning. Score by cosine similarity between your word's
     vector and the normalized midpoint vector (0–100), with a pass mark (e.g. 72). Five tries per
     bridge; warm/hot feedback with the best score so far; rejected duplicates are free.
  2. **Buried word** (1 round): a secret word is hidden; each guess returns its cosine rank and
     temperature ("glacial" to "blazing"). Seven guesses.
  Embeddings via `POST /v1/embeddings` (`openai/text-embedding-3-small`). Cache vectors in
  `localStorage` (keyed by word + model), batch guesses that are uncached into one call. Sign-in is
  required (embeddings need a key); before sign-in, show the map, the rules and an illustrated sample
  round.
  Result: a shareable emoji grid + total score, local stats and streak.
- Look: cartography: parchment, sepia ink, contour lines, compass rose, sea-blue + rust highlights,
  Fraunces + Atkinson. The map shows anchors, your best guess and a dotted line to the midpoint.
- Open for the community: `community/puzzle-deck.json` (60+ anchor pairs and buried words, by date,
  with `difficulty` tags) and `community/scoring.md` (formula and pass marks).
- Tests: cosine + midpoint math (norm/zero vectors), scoring curve, daily seeding/picking, guess
  history rules (duplicates, max tries), temperature buckets, cache round-trip, result grid; browser
  smoke: landing + rules + a stubbed-embedding play-through (intercept fetch to return fixed vectors),
  zero console errors.

### 9. #23934 Rarest right answer: a daily trivia game — "The Rarity Room"

- Repo `the-rarity-room`, live `https://the-rarity-room.vercel.app`.
- World: a Victorian society of eccentrics who meet at midnight. Madame Odile asks five open questions;
  the more ordinary your correct answer, the fewer points you earn. Rarest right answer takes the sash.
- Flow: one sitting per day (UTC date seeds the five questions from `community/question-deck.json`;
  same for everyone). Answers are free text. For each answer:
  1. Validity: the text model returns `{ valid: true|false|"partial", reason }` against the question's
     marking notes; invalid answers score 0 and get a kind explanation + one retry is not allowed
     (daily rules) but the reason is shown.
  2. Rarity: a "crowd panel" — the model generates 24 short answers from 24 ordinary panellists for that
     question (cached per question per day in `localStorage`). Your answer's rarity = share of
     panellists who gave the same answer (normalized match: lowercase, strip punctuation/articles;
     "partial" matches count half). Points = `round(100 * (1 - matchShare))`, minimum 10 for a valid
     answer. Show "Your answer, the panel": a row of 24 dots (matched dots highlighted) — this makes
     the score transparent and fun. Then the society's verdict card: sash/ribbon for rarest, Madame
     Odile's one-line remark.
  At the end: total out of 500, share grid, archive of past sittings saved locally; the deck covers
  many days so tomorrow works. No backend.
- Look: midnight parlour: deep plum, candle gold, ivory cards, wax-seal stamps, ornamental frame,
  Fraunces + Atkinson. Mobile: one question per card with progress ribbon.
- Open for the community: `community/question-deck.json` (at least 30 days × 5 questions with marking
  notes) and `community/marking-guide.md`.
- Tests: daily seeding, panel prompt, normalized matching + partial matches, points formula, answer
  validation gate, deck coverage (>= 30 days, 5 per day), share grid; browser smoke: one full day
  played in trial mode with real model calls if reachable (text model is free), else stub, zero console
  errors.

---

## Code quests (branches on `GekkeTovie/pollinations-fixes`, no PR until Merlijn says go)

Base: `main` of `GekkeTovie/pollinations-fixes` (fork of `pollinations/pollinations`). Work on a
branch, commit as GekkeTovie, no AI attribution. Produce: diff, tests run and their output, and a
comparison link `https://github.com/GekkeTovie/pollinations-fixes/compare/main...<branch>`.

### 10. #23903 Show when a media link expires
Branch `quest/23903-media-expires-at`. Add `expiresAt` (ISO 8601, same field as `/media/mine` and the
extend route) to: the upload response in `media.pollinations.ai`, ffmpeg MCP outputs (`apps/mcp/ffmpeg`),
and `computer`'s published assets (`apps/mcp/computer/src/assets.ts`). Add a short hint to the Extend
route/dashboard wording where the code has a natural place. Mention `expiresAt` in the API docs
source (not the generated `APIDOCS.md`). Tests for each changed surface; biome clean.

### 11. #23902 Types and a local runner for code agents
Branch `quest/23902-agent-types-runner`. Publish the agent contract types (`model`, `respond`, `mcp`,
`mcp.tools`, `mcp.listTools`, `pollinations`, `request`, `Response`) from an existing package, checked
against `enter.pollinations.ai/src/services/code-agent-runtime.js` (test that reads the runtime source
constants). Add a local runner (`polli agents run ./agent.ts "prompt"`) that uses the author's own key
and enforces the production limits (16 `mcp.tools` calls, 8 steps default, 64 outgoing requests).
Example agent type-checks; docs in `BUILD_YOUR_OWN_AGENT.md`; version bumps where packages change.

### 12. #23901 Show each MCP server's tools without a key
Branch `quest/23901-mcp-catalog-tools`. `GET /mcp` in `gen.pollinations.ai/src/routes/mcp.ts` includes
each public server's tools (name, description, input schema) built from the servers' own definitions
in `packages/mcp`/`apps/mcp` so they cannot drift. Keep `/mcp/<id>` auth and billing unchanged, keep
the response cacheable. Tests; biome clean. Docs / `polli` hint where to read them.

### 13. #23900 polli CLI: tab completion and a quest-credit model filter
Branch `quest/23900-polli-completion`. `polli completion bash|zsh|fish` prints a completion script for
commands, options and live model names (matching the chosen modality); `--help` shows a one-line install
for each shell. `polli models --quest-credit` lists only models without `paid_only`, works with `--type`
and `--json`. Tests in `packages/polli-cli`, patch version bump, biome clean.

### 14. #23271 Improve the design of our dashboard and homepage
Branch `quest/23271-<short-slug>`. Pick one focused design problem that none of the 22 open PRs covers
(check them first). Before/after screenshots at desktop and phone widths, light and dark where the page
has both. Built from the shared design tokens in `@pollinations/ui`. Small and incremental.

### 15. #19174 Extend our MCP servers or add a new one
Branch `quest/19174-<server-slug>`. Add something new that is not in the live catalog or the 7 open
PRs. Preferred angle: a new MCP server that helps builders choose and budget Pollinations models
(read-only on the public catalog: find models by modality/price/quest-credit, estimate cost per call),
registered in `shared/registry/mcp.ts` with a price, tests like the existing servers.
