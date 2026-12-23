# Code quests: branch publication status (2026-12-23)

Fork: `GekkeTovie/pollinations-fixes`. Base: `main` (`0cfe19b`, 2026-12-15). No PRs, no comments, nothing submitted or posted.

All six branches exist on the fork and were checked against their patchset (`code-quests/<n>/files/`).
"Match" = same git blob SHA as the patchset file.

| Quest | Branch | Head commit | Files in patchset | Match | Not on branch | Compare |
| --- | --- | --- | --- | --- | --- | --- |
| #23271 | `quest/23271-header-badge-labels` | `c876f2b` | 2 | 2/2 | none | https://github.com/GekkeTovie/pollinations-fixes/compare/main...quest/23271-header-badge-labels |
| #23900 | `quest/23900-polli-completion` | `f6d4e2ee` | 9 | 8/9 | `packages/polli-cli/package-lock.json` (lockfile, skipped) | https://github.com/GekkeTovie/pollinations-fixes/compare/main...quest/23900-polli-completion |
| #23902 | `quest/23902-agent-types-runner` | `5d16a39f` | 17 | 10/17 | 4 lockfiles + 3 docs (`BUILD_YOUR_OWN_AGENT.md`, polli `README.md`, `SKILL.md`, sdk `README.md`, `CHANGELOG.md`; see branch `BRANCH-NOTES.md`) | https://github.com/GekkeTovie/pollinations-fixes/compare/main...quest/23902-agent-types-runner |
| #23901 | `quest/23901-mcp-catalog-tools` | `dfdf0e75` | 15 | 13/15 | `gen.pollinations.ai/test/mcp-proxy.test.ts` (61 KB), `shared/registry/mcp-tool-catalog.json` (263 KB) — too big for the API tool | https://github.com/GekkeTovie/pollinations-fixes/compare/main...quest/23901-mcp-catalog-tools |
| #23903 | `quest/23903-media-expires-at` | `d9010ad2` | 15 | 10/15 | `media.pollinations.ai/src/index.ts` (67 KB), `media-upload.ts` (30 KB), `test/integration.test.ts` (194 KB), `apps/mcp/ffmpeg/worker.test.js` (26 KB), `apps/mcp/computer/src/index.test.ts` (23 KB) — too big | https://github.com/GekkeTovie/pollinations-fixes/compare/main...quest/23903-media-expires-at |
| #19174 | `quest/19174-mcp-pricing` | `eabf4cb3` | 13 | 9/13 | `gen.pollinations.ai/test/mcp-proxy.test.ts` (61 KB), `gen.pollinations.ai/wrangler.toml` (28 KB), `apps/mcp/pricing/worker.test.js` (27 KB) — too big; `apps/mcp/pricing/package-lock.json` (lockfile, skipped) | https://github.com/GekkeTovie/pollinations-fixes/compare/main...quest/19174-mcp-pricing |

Every branch carries a `BRANCH-NOTES.md` that lists the changed files and the files that are NOT on the branch.

Why some files are not on the fork: the only write path from this VM is the GitHub API tool
(`GITHUB_COMMIT_MULTIPLE_FILES`), which needs every file body inline in one tool call. A call over
about 25-30 KB is rejected before anything is committed. Those files stay complete in this repo under
`code-quests/<n>/files/` and in `patch.diff`. To complete a branch, apply the missing files with git:

```
git clone https://github.com/GekkeTovie/pollinations-fixes.git
cd pollinations-fixes
git checkout quest/23901-mcp-catalog-tools
cp -r /path/to/Pollinations/code-quests/23901/files/. .
git add -A && git commit -m "add remaining files for quest #23901"
git push
```

The probe branch `probe-actions-check` (empty) is left as is; it can be deleted.

## Trying to complete the branches (2026-12-23)

1. Direct git push from this VM: not possible. No token, no `gh`, no SSH key, no credential helper.
   Anonymous read works; push has no credentials.
2. GitHub Actions workflow on the fork: blocked. A temporary workflow
   (`.github/workflows/quest-complete-files.yml`) was tried on all 5 branches, with
   `workflow_dispatch` and with `on: push`. All 5 dispatched runs stayed `queued` with 0 jobs
   (GitHub status showed all systems operational). The earlier successful runs in this fork
   (Dec 16 and Dec 19, `apply-patch` and `Sync Playground file`) were `push` runs. The temporary
   workflow files were removed again from the 5 branches and from `main`.
3. Fallback for a desktop session on Merlijn's PC: the work repo is public.

```
git clone --branch freebuff/a8d5c0ee74306d73dba6cb64 https://github.com/GekkeTovie/Pollinations.git pollinations-work
cd pollinations-work
# then, per quest branch:
git clone https://github.com/GekkeTovie/pollinations-fixes.git pollinations-fixes
cd pollinations-fixes
git checkout quest/23901-mcp-catalog-tools
cp -r ../pollinations-work/code-quests/23901/files/. .
git -c user.name=GekkeTovie -c user.email=GekkeTovie@users.noreply.github.com commit -am "add remaining patchset files for quest #23901"
git push
```

All 71 files under `code-quests/<n>/files/` and every `patch.diff` on that public branch were
checked against this workspace: 71/71 identical, no errors. The public branch also contains
`BRANCH-NOTES.md` on each fork branch, which lists the missing files and should be removed when the
branch is completed.

Current branch heads after the attempt (workflow removed):

| Quest | Branch head |
| --- | --- |
| #23900 | `db3be1c7` |
| #23902 | `fb72972b` |
| #23901 | `bb19170b` |
| #23903 | `a040f55a` |
| #19174 | `89548d65` |
