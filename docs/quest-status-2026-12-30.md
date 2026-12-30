# Quest status check, 2026-12-30

Read-only GitHub check on 2026-12-30 08:20-08:40 UTC (`pollinations/pollinations`).
Nothing was opened, closed, commented on or merged in this check.
Open PRs of GekkeTovie: 5 (#24532, #23651, #23650, #23649, #23285) = the limit.

## Quest list (17 quests, in the order of the list)

| # | Quest | Reward | Quest state | Submission or PR | Review | Who is next | Next step |
| --- | --- | --- | --- | --- | --- | --- | --- |
| #24040 | Take it apart | $3 | open | none yet; app The Brass Bench built locally | not submitted | Merlijn (review), then GekkeTovie (deploy + submit) | Preview, then public repo + live URL, then app submission with quest #24040 |
| #24039 | Teach the AI | $3 | open | none yet; app Teach Zib built locally | not submitted | Merlijn (review), then GekkeTovie (deploy + submit) | Preview, then public repo + live URL, then app submission with quest #24039 |
| #24033 | Your rule, their town | $3 | open | #24048 Sikkel aan de Vaart | APP-REVIEW; voodoohop asked 12-28 10:53 for the friend-link fix; no reply yet | GekkeTovie, after Merlijn's go | Fix `loadInitialTown`/saves, reply on #24048 |
| #23979 | Manage your media from polli | $3 | open | PR #24532 (Fixes #23979, head 91ceadee) | no review yet (bot comment only) | maintainer | Wait for review |
| #23943 | Try it on before you buy | $3 | open | #24394 Button Up | APP-NEEDS-INFO; voodoohop asked 3 fixes 12-29 12:27; GekkeTovie answered 17:27 (fixes live, commit 6172ab2) | maintainer (re-review) | Ask maintainer to look again; edit issue so the pre-review reruns and APP-NEEDS-INFO clears |
| #23942 | Check the claims in a video | $3 | open | #24399 Tape & Gavel | APP-REVIEW; voodoohop asked fixes 12-29 12:27; GekkeTovie answered 17:27 (fixes live) | maintainer (re-review) | Wait for re-review |
| #23941 | A tutor that only asks questions | $0.50 | open | #24396 The Question Garden | APP-APPROVED 12-29 17:48, issue closed | Merlijn / GekkeTovie | Claim reward at enter.pollinations.ai/quests |
| #23940 | A council of voices answers your question | $3 | open | #24398 The Hearth Council | APP-REVIEW, no maintainer comment yet | maintainer | Wait |
| #23939 | A game the AI judges: words or doodles | $3 | open | #24397 Bramble's Parlour | APP-APPROVED 12-29 17:06, issue closed | Merlijn / GekkeTovie | Claim reward at enter.pollinations.ai/quests |
| #23938 | Role reversal: you work for the AI | $3 | open | #24393 The Prompt Office | APP-APPROVED 12-29 16:50, issue closed | Merlijn / GekkeTovie | Claim reward at enter.pollinations.ai/quests |
| #23937 | Watch an AI paint by hand | $3 | open | #24392 Slow Brush | APP-APPROVED 12-29 16:39, issue closed | Merlijn / GekkeTovie | Claim reward at enter.pollinations.ai/quests |
| #23936 | A game played with embeddings | $3 | open | #24395 Between Two Words | APP-APPROVED 12-29 16:58, issue closed | Merlijn / GekkeTovie | Claim reward at enter.pollinations.ai/quests |
| #23934 | Rarest right answer: a daily trivia game | $3 | open | #24400 The Rarity Room | APP-APPROVED 12-29 17:15, issue closed | Merlijn / GekkeTovie | Claim reward at enter.pollinations.ai/quests |
| #23902 | Types and a local runner for code agents | $3 | open | branch `quest/23902-agent-types-runner`, no PR | rebase blocked (6 conflicts incl. lockfiles); 2 competing PRs (#23908, #24485) | Merlijn (free a PR slot), GekkeTovie (rebase + PR) | Free one open PR slot, then rebase and open PR |
| #23901 | Show each MCP server's tools without a key | $3 | open | branch `quest/23901-mcp-catalog-tools`, rebased 12-28, no PR | catalog drift: 263 KB snapshot must be regenerated and pushed; 2 competing PRs (#23910, #24489) | Merlijn (free a PR slot), GekkeTovie (regen catalog + PR) | Free one open PR slot, push regenerated catalog, open PR |
| #23271 | Improve the design of our dashboard and homepage | $0.50 | open | drafts #23649, #23650, #23651; 4th branch `quest/23271-header-badge-labels` | voodoohop reviewed all 3 drafts 12-26/27; answers pushed; waiting | maintainer | Wait; the quest 3-PR cap and the 5-PR limit block the 4th branch |
| #19174 | Extend our MCP servers or add a new one (round two) | $5 | open | branch `quest/19174-mcp-pricing`, rebased 12-28 (tree 1307d912, tests green), no PR | no PR (PR limit); many competing PRs | Merlijn (free a PR slot), GekkeTovie (open PR) | Free one open PR slot, then open PR |

## App submissions #24392-#24400 and #24048

- Approved and closed on 12-29: #24392 Slow Brush, #24393 The Prompt Office, #24395 Between Two Words,
  #24396 The Question Garden, #24397 Bramble's Parlour, #24400 The Rarity Room. Six rewards to claim:
  $15.50 in total (5 x $3 + $0.50).
- Open, changes pushed and waiting for a maintainer: #24394 Button Up (APP-NEEDS-INFO), #24399 Tape & Gavel (APP-REVIEW).
- Open, no maintainer comment yet: #24398 The Hearth Council (APP-REVIEW).
- #24048 Sikkel aan de Vaart (#24033): APP-REVIEW; voodoohop asked on 12-28 10:53 to ask before a friend
  link replaces the saved town. No reply yet.

## Open PRs and the limit of 5

| PR | Quest or issue | State |
| --- | --- | --- |
| #24532 | #23979 | open, no review yet |
| #23651 | #23271 | draft, maintainer reviewed, answer pushed |
| #23650 | #23271 | draft, maintainer reviewed, answer pushed |
| #23649 | #23271 | draft, maintainer reviewed, answer pushed |
| #23285 | #18149 | open, label REVIEW, no maintainer comment since 12-16 |

A new PR can open only when one of these five is merged or closed. Ready branches that wait for a slot:
#19174, #23901, #23271 (4th branch). #23902 also needs a rebase first.

## The two running apps (#24040 and #24039)

| Quest | App | Evidence on the work branch (HEAD f48d751) | Testable live version |
| --- | --- | --- | --- |
| #24040 | The Brass Bench (`apps/the-brass-bench`) | typecheck clean; 44/44 unit tests; build green; e2e 100/100 checks, 0 errors, 7 screenshots; `e2e/report.json` ok=true; keyless API probe returns 401 as expected | No public URL yet. Local preview at port 3003, `/brass/` (rebuilt 12-30, HTTP 200) |
| #24039 | Teach Zib (`apps/teach-zib`) | typecheck clean; 47/47 unit tests; build green; e2e 147/147 checks, 0 errors, 9 screenshots; `e2e/report.json` ok=true; keyless API probe returns 401 as expected | No public URL yet. Local preview at port 3003, `/teach/` (rebuilt 12-30, HTTP 200) |

The browser e2e runs were done on f48d751 on 12-28. On 12-30 the previews were rebuilt and checked over
HTTP (200 for the landing page, both apps and their JS bundles); the browser flow was not rerun in this check.
Missing for a submission: a public repo and a live URL per app, plus a real signed-in Pollinations Pay run.
