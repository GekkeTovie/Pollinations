# Quest status check, 2026-12-28

Read-only GitHub check on 2026-12-28 22:35-22:55 UTC (`pollinations/pollinations`, fork
`GekkeTovie/pollinations-fixes`). Nothing was opened, closed, commented on or merged in this check.

## Table (17 quests, in the order of the list)

| # | Quest | Reward | Quest state | Submission | Status | Latest maintainer reaction | What is needed |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | #24040 Take it apart | $3 | open (QUEST, reward-solid) | none from GekkeTovie | not submitted | none (other builders posted prototypes/submissions) | no app exists yet; build it or skip |
| 2 | #24039 Teach the AI | $3 | open (QUEST, reward-solid) | none from GekkeTovie | not submitted | none (other builders posted prototypes/submissions) | no app exists yet; build it or skip |
| 3 | #24033 Your rule, their town | $3 | open (QUEST, reward-solid) | app submission #24048 (Sikkel aan de Vaart) | submitted, changes requested | voodoohop 2026-12-28 10:53: friend link replaces the saved town; ask first or show the shared town without saving (`loadInitialTown` in `src/engine/history.ts` and later automatic saves) | fix `GekkeTovie/sikkel-aan-de-vaart`, reply on #24048 |
| 4 | #23979 Manage your media from polli | $3 | open (QUEST, reward-solid; one-winner PR quest) | branch `quest/23979-media-cli`, no PR | blocked (PR limit); branch needs rebase | none for us; 4 competing PRs | rebase + bump 0.1.141, then PR when PR slots are free |
| 5 | #23943 Try it on before you buy | $3 | open (QUEST, reward-solid) | #24394 Button Up | submitted, pre-review ready for human review | none yet | wait for APP-APPROVED |
| 6 | #23942 Check the claims in a video | $3 | open (QUEST, reward-solid) | #24399 Tape & Gavel | submitted, pre-review ready for human review | none yet | wait for APP-APPROVED |
| 7 | #23941 A tutor that only asks questions | $0.50 | open (QUEST, reward-helpful) | #24396 The Question Garden | submitted, pre-review ready for human review | none yet | wait for APP-APPROVED |
| 8 | #23940 A council of voices answers your question | $3 | open (QUEST, reward-solid) | #24398 The Hearth Council | submitted, pre-review ready for human review | none yet | wait for APP-APPROVED |
| 9 | #23939 A game the AI judges: words or doodles | $3 | open (QUEST, reward-solid) | #24397 Bramble's Parlour | submitted, pre-review ready for human review | none yet | wait for APP-APPROVED |
| 10 | #23938 Role reversal: you work for the AI | $3 | open (QUEST, reward-solid) | #24393 The Prompt Office | submitted, pre-review ready for human review | none yet | wait for APP-APPROVED |
| 11 | #23937 Watch an AI paint by hand | $3 | open (QUEST, reward-solid) | #24392 Slow Brush | submitted, pre-review ready for human review | none yet | wait for APP-APPROVED |
| 12 | #23936 A game played with embeddings | $3 | open (QUEST, reward-solid) | #24395 Between Two Words | submitted, pre-review ready for human review | none yet | wait for APP-APPROVED |
| 13 | #23934 Rarest right answer: a daily trivia game | $3 | open (QUEST, reward-solid) | #24400 The Rarity Room | submitted, pre-review ready for human review | none yet | wait for APP-APPROVED |
| 14 | #23902 Types and a local runner for code agents | $3 | open (QUEST, reward-solid; one-winner PR quest) | branch `quest/23902-agent-types-runner`, no PR | blocked (PR limit) | none for us; 2 competing open PRs (#23908, #24485) | free PR slots, rebase on current main, open PR |
| 15 | #23901 Show each MCP server's tools without a key | $3 | open (QUEST, reward-solid; one-winner PR quest) | branch `quest/23901-mcp-catalog-tools`, no PR | blocked (PR limit) | none for us; 2 competing open PRs (#23910, #24489) | free PR slots, rebase on current main, open PR |
| 16 | #23271 Improve the design of our dashboard and homepage | $0.50 | open (QUEST, reward-helpful) | PRs #23649, #23650, #23651 (drafts) + branch `quest/23271-header-badge-labels` | submitted (3 draft PRs) and 4th branch blocked | voodoohop reviewed #23649 and #23651 on 12-26 (asked before/after screenshots) and #23650 on 12-27 (asked `wrap-anywhere` and a minimum height); GekkeTovie answered #23649/#23651 on 12-26 and pushed the #23650 fix (b96bb182) on 12-27; all three wait for maintainer follow-up | wait for maintainer; 3-PR cap for this quest is full, so the header-badge branch waits |
| 17 | #19174 Extend our MCP servers or add a new one (round two) | $5 | open (QUEST, reward-helpful; new server earns reward-substantial) | branch `quest/19174-mcp-pricing`, no PR | blocked (PR limit) | none for us; many competing PRs | free PR slots, rebase on current main, open PR |

## What was checked

- All 17 quest issues: state, labels, comments. All 17 are open.
- App submissions: #24392-#24400 and #24048. All 10 are open with labels `APP-SUBMISSION` + `APP-REVIEW`.
  The nine from 12-27 have the bot pre-review "ready for human review" and no human comment yet.
  #24392, #24394, #24395 and #24397 also got the Actions "one open item at a time, waits" comment.
  CONTRIBUTING.md exempts quest work from that queue, and voodoohop is reviewing app submissions
  (#24048 got two reviews), so this is not a blocker for the nine. They wait for `APP-APPROVED`.
- #24048 (Sikkel aan de Vaart, quest #24033): voodoohop asked to shorten the description (12-26, done)
  and on 12-28 10:53 asked one more fix: opening a friend's link replaces the visitor's own saved town
  right away. Not touched here (#24048 was off-limits in this chat).
- #24040 and #24039: no GekkeTovie app or submission. Other builders have open `[App Submission]` issues
  and prototype comments (I-nstan, 12-25) on both quests.
- GekkeTovie's open PRs in `pollinations/pollinations`: 14. Only #23285 carries the `REVIEW` label.
- Fork branches: tree compared with the local tested patchsets (`code-quests/<n>/files/`, git blob SHA):
  - `quest/19174-mcp-pricing` (1c3f11de): 13/13 files match
  - `quest/23271-header-badge-labels` (c876f2bd): 2/2 files match
  - `quest/23901-mcp-catalog-tools` (3070bb0d): 15/15 files match
  - `quest/23902-agent-types-runner` (12da732b): 17/17 files match
  - No `BRANCH-NOTES.md` and no temporary workflow file left on these branches. The 12-23 14:33
    "Complete quest #XXX: add remaining patchset files" commits removed the notes and added the
    missing large files, so each branch now holds exactly the files that were tested on 12-23
    (see `code-quests/<n>/report.md`).
- `quest/23979-media-cli` (f5b7125f, on upstream main of 12-27): fresh test run in `/tmp/q23979-verify`
  on 12-28: `tsc --noEmit` clean; focused `media.test.ts` + `confirm.test.ts` 22 passed; full
  `packages/polli-cli` suite 58 files, 746 passed, 1 skipped; `npm run build` OK; Biome clean on the
  6 changed TS files; `polli media --help` lists `list`, `extend`, `delete` and global `--json`;
  README and SKILL.md updated. It is 25 commits behind current upstream main and upstream is already
  at version 0.1.140 (the branch bumps to 0.1.140), so it needs a rebase and a bump to 0.1.141 before
  a PR. Competing open PRs for #23979: #23986 (maintainer asked changes 12-27; author fixed),
  #24182, #24384, #24469.

## PR limit and the queue

CONTRIBUTING.md (upstream main, read 12-28):

- "We review one open issue or PR per person at a time, oldest first." Quest work is exempt.
- "You can have at most 5 open PRs here at a time, drafts included. GitHub blocks a sixth until one is
  merged or closed."
- An item that has waited more than 30 days is closed.

GekkeTovie has 14 open PRs, so a new PR cannot be opened (no PR was opened; nothing was closed):

| Group | PRs | State |
| --- | --- | --- |
| #23271 drafts | #23649, #23650, #23651 | active review: voodoohop commented 12-26 (#23649, #23651) and 12-27 (#23650); answers pushed; keep |
| old PRs from 12-16 | #23285 (REVIEW), #23286, #23287, #23289, #23291, #23303, #23304, #23307, #23309, #23310, #23311 | no maintainer comment since the bot post on 12-16; candidates to close to free slots |

To open one new PR, GekkeTovie must be at 4 open PRs or fewer: close at least 10 of the 14. Closing the
11 old PRs from 12-16 would leave the 3 active #23271 drafts and leave room for 2 new PRs.
For #23271 itself the quest allows 3 open PRs at a time, so the header-badge branch cannot get a PR
until one of #23649-#23651 is merged or closed.

## Not done / open points

- No PR was opened: the 5-open-PR limit is exceeded and nothing may be closed without Merlijn's go.
- #23979 needs a rebase on current upstream main and a version bump to 0.1.141.
- #23902, #23901, #19174 and the #23271 branch sit on the fork `main` of 12-15; rebase on current
  upstream main before a PR (their 12-23 reports note the drift; upstream moved further since then).
- #24040 and #24039 have no GekkeTovie entry yet.
- #24033 waits for the friend-link fix and a reply on #24048.
- The nine apps still have no real signed-in Pollinations Pay run.
- `pollinations-23979-pr-body.md` was not found in the workspace; a prepared PR body is now in
  `code-quests/23979/PR-BODY.md`.
