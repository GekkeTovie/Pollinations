# Pollinations quests progress (2026-12-23; app submissions prepared 2026-12-27; status check 2026-12-28)

All work is on branch `freebuff/a8d5c0ee74306d73dba6cb64` of `GekkeTovie/Pollinations` (public).
As of 2026-12-23: no PRs were opened and `#24048` and `#23979` were not touched.

## Two more quest apps built, not submitted (2026-12-28 22:45-23:55 UTC, after Merlijn's go)

Built the two quest apps that had no GekkeTovie entry, in `apps/` next to the other nine, English UI,
GekkeTovie credit linking to https://tovie.it.com. **Nothing was posted to Pollinations; #24048 was not
touched.** Merlijn wants the proof first.

| Quest | App folder | What it does | Evidence in the workspace | Gaps before submission |
| --- | --- | --- | --- | --- |
| #24040 Take it apart | `apps/the-brass-bench` | "The Brass Bench": take a five-pin brass padlock apart in 4 bench steps, meet 12 parts with checked fact cards (4 written sources), turn the right key (opens) or a wrong key (blocked on stack 4), ask locksmith Nell Tumbler (local picking guard, 2 free trial questions per tab kept in `sessionStorage`, then Pollinations Pay). Hand-coded SVG, no AI images. | typecheck clean; vitest 44/44; build ok; Playwright smoke 100/100, 0 console errors, 7 screenshots, 401 probe; `apps/the-brass-bench/e2e/report.json`. | Live keyless model calls return 401 from this VM, so the model answers and the signed-in Bearer call were tested against a stubbed endpoint only; no real OAuth/payment run; no live deployment (see below). |
| #24039 Teach the AI | `apps/teach-zib` | "Teach Zib": teach a visitor from Fennel-9 a skill, word, game or idea; Zib asks at most 2 curious questions (a personal-detail guard replaces any name/age/... question), tries using only the learner's words, the learner marks it and gives one tip, Zib tries once more, then a lesson card. Max 4 short replies per lesson on `openai/gpt-5.4-nano`; trial 2 replies then Pollinations Pay; lesson draft in `sessionStorage` only, no recordings. Sample lesson and 6 starter ideas. | typecheck clean; vitest 47/47; build ok; Playwright smoke 147/147, 0 console errors, 9 screenshots, 401 probe; `apps/teach-zib/e2e/report.json`. | Same: stubbed model replies, no real OAuth/payment run, no live deployment. |

- **Local URLs to test:** `npm run preview` in each app folder (ports 4194 and 4195); dev servers on 3010
  and 3011. Both previews were started for Merlijn.
- **Why no live URL yet:** this VM has no GitHub or Vercel token. The connected GitHub/Vercel tools reject
  calls over about 25-30 KB, so a new repo cannot receive `package-lock.json` (54 KB), the screenshots or the
  built bundle. `GekkeTovie/Pollinations` is not linked to a Vercel project (`VERCEL_GET_PROJECTS` with
  `repoUrl` returns none). The nine live apps each live in their own `GekkeTovie/<slug>` repo with a Vercel
  project. To deploy these two the same way: create `GekkeTovie/the-brass-bench` and `GekkeTovie/teach-zib`
  from the self-contained app folders, import each in Vercel (Vite, `npm run build`, output `dist`,
  `vercel.json` included), then set the "Watch" line in each README to the live URL.
- Both apps have a `README.md` with badge, "Open for the community", run/test instructions, dev status and
  the GekkeTovie credit link; `community/` holds the open docs (`lock-bench-fact-pack.md`, `nell-guide.md`;
  `zib-persona.md`, `lesson-starters.md`).
- Not submitted: no `[App Submission]` issue was opened; the nine existing submissions are unchanged.
- One audit pass on both apps found two real defects in The Brass Bench, both fixed: the trial count reset on
  reload (now in `sessionStorage` with unit tests and a reload check in e2e) and the picking guard refused
  honest questions such as "Why won't the plug turn without the key?" (the pattern now needs an opening verb;
  true and false positives are unit tested and the e2e asks one). Smaller fixes: the sign-in gate and the sample
  dialog take focus, close on Escape and return focus; Teach Zib's second-try stamp now says "Second try, with
  your tip" because the second attempt is not marked; unused media and draft helpers were removed from Teach
  Zib's client. Not done: splitting the large `App.tsx` files into smaller components.

## Quest status check (2026-12-28)

All 17 quests are still open. Full table, evidence and open points: `docs/quest-status-2026-12-28.md`.
In short: the nine app submissions (#24392-#24400) wait for human review (labels `APP-SUBMISSION` +
`APP-REVIEW`, no maintainer comment yet); #24033 is submitted as #24048 and has one open change request
from voodoohop (friend link must not overwrite the saved town); #24040 and #24039 have no GekkeTovie
entry; the #23271 PRs #23649-#23651 are still in review; the fork branches for #23901, #23902 and
#19174 now hold all tested patchset files (15/15, 17/17, 13/13); #23979 (`quest/23979-media-cli`) is
green but needs a rebase on current main and a bump to 0.1.141. No new PR was opened: GekkeTovie has
14 open PRs and the repo allows 5 (drafts included). Nothing was closed.

## PR cleanup and #24532 (2026-12-28 22:55-23:10 UTC, after Merlijn's go)

- Closed 10 old PRs from 12-16 as GekkeTovie (#23286, #23287, #23289, #23291, #23303, #23304,
  #23307, #23309, #23310, #23311). Kept #23285 (REVIEW) and #23649-#23651. Nothing merged or
  commented; #24048 not touched.
- Opened PR #24532 (Fixes #23979) from `quest/23979-media-cli` at head `91ceadee` (main `a9e4a9d`
  merged in, version 0.1.141). Tests: tsc, 22 focused, 747 passed / 1 skipped, build, biome, help.
- Open PRs: 5 (#24532, #23651, #23650, #23649, #23285) = the limit.
- `quest/19174-mcp-pricing` merged with main (`7ed0b872`; wrangler.toml conflict resolved, pricing
  15/15, gen proxy 100/100, shared 926/926). `quest/23901-mcp-catalog-tools` merged with main
  (`35b1156e`; package.json conflict resolved, composio 18/18, gen typecheck clean, but the tool
  catalog snapshot drifted and needs a regen + push). `quest/23902-agent-types-runner` rebase blocked
  by lockfile conflicts. #23271 4th branch left as is. Details: `docs/quest-status-2026-12-28.md`.

## App submissions posted (2026-12-27 15:29 UTC, after Merlijn's go)

Nine app-submission issues created as GekkeTovie on `pollinations/pollinations`; all got labels
`APP-SUBMISSION` + `APP-REVIEW` from the pre-review bot and the comment "App pre-review: ready for human
review": Button Up #24394, Tape & Gavel #24399, The Question Garden #24396, The Hearth Council #24398,
Bramble's Parlour #24397, The Prompt Office #24393, Slow Brush #24392, Between Two Words #24395,
The Rarity Room #24400. The Question Garden README badge was added first (`d1609016`). Next step: a
maintainer adds `APP-APPROVED` to publish each app in the catalog.

## App submissions prepared (2026-12-27)

Nine ready app-submission issues for the app quests are in `submissions/<app>.md` (overview and gaps:
`submissions/README.md`). Each has form fields, the exact issue body, and proof from a clean-browser
live check on 2026-12-27 UTC (screenshots and logs in `submissions/live/`). All nine bodies pass the real
pre-review parser and validator (`submission.js`): description 152-169 characters, screenshot raw URL,
valid category/platform/language/quest. Live check: all 9 pages HTTP 200 in a clean Chromium context.
Not posted: waits for Merlijn's go. Open gaps: no real signed-in Pollinations Pay run; anonymous chat
returns 401 in the browser so free trial turns end with a clear sign-in notice; The Question Garden README
misses the Made with pollinations.ai badge; two repo desktop.jpg images are tall full pages (the submission
uses fresh 16:9 live captures).

## App quests (9) — live on Vercel, public repos, English UI

Each repo has: README with "Open for the community", community file(s), unit tests (vitest), typecheck,
production build, Playwright smoke test (`e2e/smoke.mjs`) at desktop 1280×900 and phone 390×844 with
zero console/page errors, and screenshots in `docs/screenshots/`.

Live check after deploy (2026-12-23, clean browser, desktop + phone): HTTP 200, zero console errors,
zero page errors, no horizontal overflow. Screenshots: `docs/live/<slug>-desktop.jpg` and `-mobile.jpg`.

| Quest | App | Repo | Live | Live check | What was proven live vs stubbed |
| --- | --- | --- | --- | --- | --- |
| #23943 | Button Up (was Mira's Fitting Room) | https://github.com/GekkeTovie/button-up | https://buttonup-app.vercel.app | 200, 0 errors, 0 overflow (both) | Live: UI, image validation, drag/drop, OAuth redirect (PKCE), exact `/v1/images/edits` request body, localStorage rail, MV3 extension files pass `node --check`. Stubbed: image edit + verdict responses (no Pollinations key here). Not tested: real signed-in try-on, extension on real shop pages. |
| #23942 | Tape & Gavel | https://github.com/GekkeTovie/tape-and-gavel | https://tape-and-gavel.vercel.app | 200, 0 errors, 0 overflow (both) | Live: specimen transcript, desk-check flow, OAuth redirect (models text,audio), request shapes, source whitelist. Stubbed: chat + Exa MCP replies. Not tested: real key/Exa search/transcription. |
| #23941 | The Question Garden | https://github.com/GekkeTovie/the-question-garden | https://the-question-garden.vercel.app | 200, 0 errors, 0 overflow (both) | Live: seed packets, guard logic (48 unit tests), specimen, OAuth redirect. Stubbed: chat replies. Not tested: real signed-in lesson. |
| #23940 | The Hearth Council | https://github.com/GekkeTovie/the-hearth-council | https://the-hearth-council.vercel.app | 200, 0 errors, 0 overflow (both) | Live: specimen council, seat picker, OAuth redirect, request order. Stubbed: chat + TTS. Not tested: real signed-in council and audio playback. |
| #23939 | Bramble's Parlour | https://github.com/GekkeTovie/brambles-parlour | https://brambles-parlour.vercel.app | 200, 0 errors, 0 overflow (both) | Live: specimen sitting, canvas doodle + PNG export, scoreboard, OAuth redirect. Stubbed: judge replies. Not tested: real signed-in vision judging. |
| #23938 | The Prompt Office | https://github.com/GekkeTovie/the-prompt-office | https://the-prompt-office.vercel.app | 200, 0 errors, 0 overflow (both) | Live: specimen memo, local refusal, draft persistence, OAuth redirect, stubbed full week flow. Stubbed: chat replies. Not tested: real signed-in marking. |
| #23937 | Slow Brush | https://github.com/GekkeTovie/slow-brush | https://slow-brush.vercel.app | 200, 0 errors, 0 overflow (both) | Live: specimen paints stroke by stroke on canvas (non-blank pixels), timeline scrub, studio wall, OAuth redirect. Stubbed: model-written scripts. Not tested: real signed-in sitting. |
| #23936 | Between Two Words | https://github.com/GekkeTovie/between-two-words | https://between-two-words.vercel.app | 200, 0 errors, 0 overflow (both) | Live: landing rules/example, deck (32 days), OAuth redirect (models text,embedding), stubbed full day with deterministic vectors. Not tested: real embeddings scoring/calibration. |
| #23934 | The Rarity Room | https://github.com/GekkeTovie/the-rarity-room | https://the-rarity-room.vercel.app | 200, 0 errors, 0 overflow (both) | Live: specimen sitting (292/500), local archive, share card, OAuth redirect, stubbed signed-in night (validity + 24-answer panel). Not tested: real signed-in night. |

Important finding: anonymous `gen.pollinations.ai` calls (chat, images, embeddings, audio) return HTTP 401
from this VM, and fresh text prompts did too. So no keyless live model trial exists here. Every app gives
signed-out visitors a clearly labelled hand-written specimen/local note (zero network) and gates live
model calls behind Pollinations Pay sign-in. All real model calls in browser tests were stubbed with
intercepted responses shaped like the API. A real signed-in run on any app still needs one live check
with Merlijn's account.

## Code quests (6) — fork GekkeTovie/pollinations-fixes

Base of fork `main`: 2026-12-15 (`0cfe19b`). Upstream `main` is 2026-12-23 (`59874c1`). Each report notes
upstream drift and whether the patch applies cleanly there.

Branch status (2026-12-23): all six branches are on the fork (`quest/23271-header-badge-labels` `c876f2b`,
`quest/23900-polli-completion` `f6d4e2ee`, `quest/23902-agent-types-runner` `5d16a39f`,
`quest/23901-mcp-catalog-tools` `dfdf0e75`, `quest/23903-media-expires-at` `d9010ad2`,
`quest/19174-mcp-pricing` `eabf4cb3`). At that time the files over ~25 KB were not yet on the branches;
they stayed complete in this repo under `code-quests/<n>/` (files/, patch.diff, report.md).
**Update 2026-12-28:** the 12-23 14:33 "Complete quest #XXX: add remaining patchset files" commits
added those files and removed `BRANCH-NOTES.md`. Checked on 12-28 against the local patchsets by git blob
SHA: `quest/19174-mcp-pricing` (1c3f11de) 13/13, `quest/23271-header-badge-labels` (c876f2bd) 2/2,
`quest/23901-mcp-catalog-tools` (3070bb0d) 15/15, `quest/23902-agent-types-runner` (12da732b) 17/17,
no temp workflow left. So these branches now hold exactly the tested files. No PR was opened (PR limit);
see `docs/quest-status-2026-12-28.md` for the current state and the earlier per-file counts.

Branch table (state on 2026-12-23; the 2026-12-28 update above supersedes the "Open" column for
#19174, #23271, #23901 and #23902):

| Quest | Branch | Our angle vs open PRs | Evidence | Open |
| --- | --- | --- | --- | --- |
| #23900 | PUSHED: quest/23900-polli-completion (f6d4e2ee); 8/9 match, lockfile skipped | Completion engine walks the live command tree + live model names by modality; `--quest-credit` composes with `--type`, `--json`, search, voices, stats. Tested in real bash and fish; zsh syntax + function stub. | tsc clean; vitest 683 passed, 1 skipped; build ok; biome clean; bash/fish/zsh checks in report. | Fork base; upstream CLI is 0.1.133 — `patch-upstream.diff` (rebased, tests pass) is in code-quests/23900. Lockfile refresh after rebase. |
| #23902 | PUSHED: quest/23902-agent-types-runner (5d16a39f); 10/17 match, locks + docs skipped | Types in `@pollinations/sdk/agent`; runner executes `agent.ts` in Node, enforces 16/8/64 limits, origin guard, tests read runtime constants so they cannot drift. | SDK: 380 pass, tsc, tsup build clean. CLI: 671 pass, 1 skipped, tsc, build clean. 20 new tests. Biome clean. | Fork base; SDK/CLI versions moved upstream; lockfiles omitted on branch. |
| #23901 | PUSHED: quest/23901-mcp-catalog-tools (dfdf0e75); 13/15 match, 2 big files not on branch | Generated, checked-in tool snapshot from the servers' own registrations (148 tools, 15 servers, incl. Composio + Computer); drift-guarded; catalog cacheable. | generator --check ok; shared 858 pass; gen catalog 3, proxy 92, composio 18 pass; typecheck + biome clean. | Fork base; upstream `/mcp` block byte-identical. |
| #23903 | PUSHED: quest/23903-media-expires-at (d9010ad2); 10/15 match, 5 big files not on branch | Same `expiresAt` field on upload, MediaUpload RPC, ffmpeg + visuals MCP, computer assets publish; expiry from stored R2 clock; extend hint in docs. | media 151 pass, ffmpeg 23, visuals 10, computer 34; biome clean; 14/15 hunks apply cleanly on upstream. | Fork base; one description hunk needs a one-line rebase upstream. |
| #23271 | PUSHED: quest/23271-header-badge-labels (c876f2b) | Header Discord/GitHub badges: compact count shown ("5.3K") now also in the accessible name (WCAG 2.5.3); only axe violation on home + /apps gone. No open PR touches SiteHeader. | vitest 284 pass; tsc + build ok; biome clean; axe live 1 violation -> 0 local (desktop/phone, light/dark); 10 before/after screenshots. | Fork base; not tested on a Cloudflare preview. |
| #19174 | PUSHED: quest/19174-mcp-pricing (eabf4cb3); 9/13 match, 3 big files + lock not on branch | New free MCP server `pricing` (estimate_call_cost, compare_model_costs, plan_budget) on the public model catalog; nothing like it in the catalog or the 7 open PRs. | pricing 15 pass, gen proxy 95, shared 855, site 7 pass; gen tsc clean; biome clean; live catalog sanity numbers in report. | Fork base; all insertion anchors exist upstream; not deployed. |

No AI attribution in commits, READMEs or UI. Commits as GekkeTovie.

## 2026-12-30 — rewards prepared, two apps live, #23285 closed, #19174 PR opened

- Quest status check written to `docs/quest-status-2026-12-30.md` (commit `ba70363`, pushed).
  Six apps were approved on 12-29: #24392 Slow Brush, #24393 The Prompt Office, #24395 Between Two
  Words, #24396 The Question Garden, #24397 Bramble's Parlour, #24400 The Rarity Room.
- Reward claims prepared in `docs/reward-claims-2026-12-30.md`: claim at
  https://enter.pollinations.ai/quests with Merlijn's own login; 6 quests, $15.50 in total
  (5 x $3 + $0.50). Nothing was claimed from the VM.
- Public repos and Vercel projects made for the two new apps:
  - #24040 The Brass Bench: https://github.com/GekkeTovie/the-brass-bench ->
    https://the-brass-bench.vercel.app (deployment `dpl_DRC3KFHGHiDgKDEYM2wRVy6LjGZh`, READY)
  - #24039 Teach Zib: https://github.com/GekkeTovie/teach-zib ->
    https://teach-zib.vercel.app (deployment `dpl_3DvKQ1P2u3CZADYeecszqUQSUSFn`, READY)
  Both repos were filled from the work branch with a one-time Actions import workflow that was
  removed right after; README badges and `docs/screenshots/` are in both repos. Vercel project
  settings: framework vite, build `npm run build`, output `dist`, Git main.
- Live check in a fresh browser (cloud browser, no cookies/storage), evidence in
  `docs/live-2026-12-30/` (`report.json`, 4 PNG screenshots): both apps load with Fraunces,
  desktop 1280x720 and mobile 390x844, no horizontal overflow. Brass Bench: cutaway + shackle
  selected -> fact card for part 01 / 12, 0 console errors. Teach Zib: sample lesson opens,
  lesson desk opens, signed-out start shows the sign-in gate; one 401 network response from the
  refused free-trial call, no JS/page errors. Signed-in model calls were not tested (no account).
- PRs: closed #23285 (oldest open PR) with a friendly comment. Opened #24635 for #19174
  (`quest/19174-mcp-pricing`, head `7ed0b872`, fixes #19174). Open PRs again at the limit of 5:
  #24532, #23651, #23650, #23649, #24635.
- #23901: merged tree with current main (`4fe4f0b`) and regenerated snapshot tested green
  (generator check, shared 3/3, composio 18/18, gen typecheck, gen mcp-catalog 3/3, gen mcp-proxy
  97/97); see `code-quests/23901/report.md`. Pushing the 276 KB snapshot to the fork is blocked
  because the fork's GitHub Actions runs stay queued; a PR also waits for a free PR slot.

## 2026-12-30, later — Merlijn's go: submissions, Sikkel fix, Button Up re-review, #23901/#23902

- **#24040 The Brass Bench and #24039 Teach Zib submitted** with Merlijn's go.
  - Brass Bench: https://github.com/pollinations/pollinations/issues/24657 (pre-review: ready for human review; README badge ok; default model exists).
  - Teach Zib: https://github.com/pollinations/pollinations/issues/24656 (pre-review: ready for human review; README badge ok; default model ok).
  - Both live URLs and screenshot raw URLs returned HTTP 200 before posting. Both live apps were tested in a clean browser on 2026-12-30 (`docs/live-2026-12-30/`).
- **#24048 Sikkel aan de Vaart friend-link fix** (repo https://github.com/GekkeTovie/sikkel-aan-de-vaart, commit `341bb81` on `main`, one-time workflow removed again):
  - `loadInitialTown` no longer saves a shared link; it returns `pendingShare` plus the saved town. The app shows a choice card ("Open the shared town" / "Keep my saved town" or "Start a fresh town of my own") and the autosave effect does nothing while a shared town is pending.
  - Checks: typecheck clean, vitest 28/28, build green. Live on https://sikkel-aan-de-vaart.vercel.app in a clean Chromium context: three scenarios passed (nothing saved before choosing; keeping the saved day 5 town leaves it unchanged; opening the shared day 4 town saves it), phone 390 no overflow, zero console/page errors. Screenshots: `docs/live-2026-12-30/sikkel-desktop.png`, `sikkel-mobile.png`.
  - Reply posted on #24048: comment 8225223132.
- **#24394 Button Up re-review**: issue body edited (same form fields + an update listing the live fixes, commit 6172ab2); the pre-review bot ran again and posted "ready for human review" (14:53 UTC). `APP-NEEDS-INFO` label still present (no label rights upstream).
- **#23901 MCP catalog tools**: 15 tested files now in `code-quests/23901/files/` (byte-identical to the green `/tmp/q23901/up` tree, snapshot 276,496 bytes sha256 `06b146bb…`). Fork `main` workflow `refresh-23901-catalog.yml` rewritten to reset the branch to upstream `main` and copy the 15 files; dispatched, run 52778221270 stays `queued` (fork Actions are not enabled; cannot be enabled through the API connector).
- **#23902 Types + local runner**: rebased onto upstream `main` `200ea64` (6 conflicts resolved: sdk package.json/CHANGELOG, cli package.json, agents.ts `--visibility unlisted`, BUILD_YOUR_OWN_AGENT.md, both lockfiles regenerated). Green: sdk typecheck clean, 7/7 agent tests, 402/402 tests, build ok; cli typecheck clean, 13/13, 738 passed / 1 skipped, build ok, `polli agents run --help` ok; biome clean. 17 files in `code-quests/23902/files/`. Fork `main` workflow `refresh-23902-branch.yml` dispatched, run 52778221493 stays `queued`.
- **Open PRs: still 5** (#24532, #23651, #23650, #23649, #24635); no maintainer comments on #24532/#24635, no new comments on #23649-#23651, #24399, #24398. So no PR can be opened for #23901 or #23902 yet — both wait for a free slot and for fork Actions to be enabled.
- **Rewards $15.50**: still to claim by Merlijn at https://enter.pollinations.ai/quests.

## 2027-01-02 — Teach Zib (#24656) and The Brass Bench (#24657) review fixes

- **Teach Zib** (https://teach-zib.vercel.app, app repo `GekkeTovie/teach-zib`):
  - First live reply now opens the sign-in gate (`data-reason="general"`); all free-trial texts, the trial counter and the trial gate are gone. The scripted sample lesson stays open without sign-in.
  - `src/engine/oauth.ts` asks for `scope=usage` only, no longer calls `/api/oauth/userinfo`, and stores only `token` + `expiresAt`; the page says "Signed in" with no name or picture.
  - Checks: typecheck clean, vitest 47/47, build green. Live smoke test in a fresh Chromium context on desktop 1280×900 and mobile 390×844: 120/120 checks, 0 console errors, 9 screenshots; the OAuth redirect and callback were tested end to end with a stubbed token endpoint (no userinfo call), model replies with a stubbed chat endpoint.
  - App repo final commit `d2f9ae8cd4f48343d2b5ef2b72d865d9282a0db7`; Vercel deployment `dpl_482HcP88vSzjSCUfoqvwfEFXh4RH` READY.
  - Live evidence: `docs/live-2027-01-02/teach-zib/report.json` + 9 screenshots, `apps/teach-zib/e2e/report.json`, `apps/teach-zib/docs/screenshots/`.
  - Comment on #24656: https://github.com/pollinations/pollinations/issues/24656#issuecomment-8303805046
- **The Brass Bench** (https://the-brass-bench.vercel.app, app repo `GekkeTovie/the-brass-bench`):
  - First question to Nell opens the sign-in gate; free-trial texts and counter are gone (`src/engine/trial.ts` and its test deleted). The teardown, key turn and local picking refusal stay open without sign-in.
  - Keyway card in `src/data/lockParts.ts` + `community/lock-bench-fact-pack.md`: "The shaped slot that lets in keys with a matching profile." and notes that wrong-cut keys enter but do not turn.
  - Checks: typecheck clean, vitest 40/40, build green. Live smoke test in a fresh Chromium context on desktop 1280×900 and mobile 390×844: 82/82 checks, 0 console errors, 8 screenshots; model reply with a stubbed chat endpoint.
  - App repo final commit `bcc62f862d3778fafab947fff5329ccbd23ac080`; Vercel deployment `dpl_7pEr9z6X6tZ3AoFRjyhsQ2hLZPcq` READY.
  - Live evidence: `docs/live-2027-01-02/the-brass-bench/report.json` + 8 screenshots, `apps/the-brass-bench/e2e/report.json`, `apps/the-brass-bench/docs/screenshots/`.
  - Comment on #24657: https://github.com/pollinations/pollinations/issues/24657#issuecomment-8303805041
- Workspace commit on the work branch: `177747f` (pushed as `GekkeTovie/Pollinations` branch `freebuff/a8d5c0ee74306d73dba6cb64`). App repo trees match the workspace app folders byte for byte (teach-zib 41 files, the-brass-bench 38 files; no workflow files left).
- **Still open:** a real signed-in model reply and payment were not tested from here (no Pollinations account in this VM); maintainer re-review on #24656/#24657; 5 open PRs unchanged (#24635, #24532, #23651, #23650, #23649); rewards $15.50 still to claim by Merlijn.
