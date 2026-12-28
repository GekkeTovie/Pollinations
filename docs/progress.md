# Pollinations quests progress (2026-12-23; app submissions prepared 2026-12-27; status check 2026-12-28)

All work is on branch `freebuff/a8d5c0ee74306d73dba6cb64` of `GekkeTovie/Pollinations` (public).
As of 2026-12-23: no PRs were opened and `#24048` and `#23979` were not touched.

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
