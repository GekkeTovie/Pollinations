# Fork branch push state (working notes)

Pushing the 5 remaining code-quest branches to `GekkeTovie/pollinations-fixes` with
`GITHUB_COMMIT_MULTIPLE_FILES` (branch-scoped, small batches). One branch per quest, in this order:
#23900, #23902, #23901, #23903, #19174.

Verify a branch (anonymous read works, no token needed):

    /tmp/verify-branch.sh <quest> <branch>

It compares the GitHub tree blob SHAs against `code-quests/<quest>/files/`.
`/tmp/verify-branch.sh` has no auth header. Do not rely on `$GH` (not set).

## Hard limit found
A single `run_integration_tools` call whose content is larger than about 25-30 KB fails with
"expected the tool arguments to be an object, but received a string ... Unexpected EOF".
The call is rejected, nothing is committed. So any file over ~25 KB CANNOT be pushed this way and
stays only in `code-quests/<n>/files/` (public workspace repo) and in `patch.diff`.

Affected files (cannot push):
- #23901: `gen.pollinations.ai/test/mcp-proxy.test.ts` (61 KB), `shared/registry/mcp-tool-catalog.json` (263 KB).
- #23903: `media.pollinations.ai/test/integration.test.ts` (194 KB), `media.pollinations.ai/src/index.ts` (67 KB),
  `media.pollinations.ai/src/media-upload.ts` (30 KB), `apps/mcp/ffmpeg/worker.test.js` (26 KB).
- #19174: `gen.pollinations.ai/test/mcp-proxy.test.ts` (61 KB), `gen.pollinations.ai/wrangler.toml` (28 KB),
  `apps/mcp/pricing/worker.test.js` (27 KB).

Method notes:
- `read_files` clips lines over 2000 chars. Files with such lines:
  - 23901 `apps/mcp/composio/router-tools.js` (2 lines) - DONE, matched. Method: python prints the long
    line in 900-char chunks; join chunks without newlines.
  - 23903 `media.pollinations.ai/src/index.ts` (1 line) - cannot push anyway (67 KB).
- Lockfiles are skipped on purpose (documented in BRANCH-NOTES.md on each branch).
- Keep each commit under ~20 KB of content.

## Status

| Quest | Branch | State |
| --- | --- | --- |
| #23900 | `quest/23900-polli-completion` | PUSHED. Head `f6d4e2ee`. 8/9 match. README anchor fixed. `package-lock.json` skipped. |
| #23902 | `quest/23902-agent-types-runner` | PUSHED. Head `5d16a39f`. All 10 code/test/config files match. Skipped: 4 lockfiles + 6 doc files (BUILD_YOUR_OWN_AGENT.md, polli README SKILL, sdk README CHANGELOG, root? see verify). |
| #23901 | `quest/23901-mcp-catalog-tools` | PUSHED all pushable files. Head `dfdf0e75`. 13/15 match. Missing (too big): mcp-proxy.test.ts, mcp-tool-catalog.json (listed in BRANCH-NOTES). |
| #23903 | `quest/23903-media-expires-at` | PUSHED. Head `d9010ad2`. 10/15 match. Not pushable: media index.ts, media-upload.ts, integration.test.ts, ffmpeg worker.test.js, computer index.test.ts (listed in BRANCH-NOTES). |
| #19174 | `quest/19174-mcp-pricing` | PUSHED. Head `eabf4cb3`. 9/13 match. Not pushable: proxy.test 61K, wrangler.toml 28K, pricing worker.test 27K; lockfile skipped (listed in BRANCH-NOTES). |

## Second attempt (2026-12-23)
- No git push credentials in the VM (no token, no `gh`, no `.git-credentials`, no SSH key).
- Tried a fork workflow (`.github/workflows/quest-complete-files.yml`) that curls the files from
  the public work branch and pushes them. Runs stayed `queued` with 0 jobs for 15+ min; no push
  run was created. Workflow files removed again from the 5 branches and `main`.
- Public work repo for a desktop session:
  `https://github.com/GekkeTovie/Pollinations.git`, branch `freebuff/a8d5c0ee74306d73dba6cb64`.
  71/71 patchset files and all `patch.diff` verified identical there.
- Heads after cleanup: 23900 `db3be1c7`, 23902 `fb72972b`, 23901 `bb19170b`, 23903 `a040f55a`,
  19174 `89548d65`.

## Open items
- 5 `quest-complete-files` workflow runs are still `queued` on the fork (no cancel tool); they will
  fail harmlessly when they start because the workflow file is gone.
- Probe branch `probe-actions-check` on the fork: leave as-is, mention as open point.
- Do NOT open PRs, submit, or post anything.
- Each pushed branch gets a `BRANCH-NOTES.md` that lists the files that are NOT on the branch.
- After all branches: update `code-quests/PUBLISHED.md` + `docs/progress.md`, commit locally, and push the
  workspace branch with `cloud_git` (operation push, branch `freebuff/a8d5c0ee74306d73dba6cb64`).
