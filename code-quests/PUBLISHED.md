# Code quests: branch publication status (2026-12-23)

Fork: `GekkeTovie/pollinations-fixes`. Base: `main` (`0cfe19b`, 2026-12-15). No PRs, no comments.

| Quest | Branch on fork | Status |
| --- | --- | --- |
| #23271 | `quest/23271-header-badge-labels` | PUSHED, commit `c876f2b` (2 files: SiteHeader.tsx, SiteHeader.test.tsx). Compare: https://github.com/GekkeTovie/pollinations-fixes/compare/main...quest/23271-header-badge-labels |
| #23900 | `quest/23900-polli-completion` | Not pushed. Full patchset (8 code files incl. tests, README, package.json, lock) in this public repo: `code-quests/23900/`. |
| #23902 | `quest/23902-agent-types-runner` | Not pushed. Full patchset in `code-quests/23902/`. |
| #23901 | `quest/23901-mcp-catalog-tools` | Not pushed. Full patchset in `code-quests/23901/`. |
| #23903 | `quest/23903-media-expires-at` | Not pushed. Full patchset in `code-quests/23903/`. |
| #19174 | `quest/19174-pricing-mcp` | Not pushed. Full patchset in `code-quests/19174/`. |

Why five branches are not pushed: the only write path to the fork from this VM is the GitHub API tool,
which needs every file body inline. These five patchsets are 200-700 KB of source and tests each
(lockfiles included); the tool call limit cut the upload attempt off. The code, diffs and test evidence
are complete and public in this repo. To publish a branch, either apply `patch.diff` with a git
credential, or open the branch in a session that has push access:

```
git clone https://github.com/GekkeTovie/pollinations-fixes.git
cd pollinations-fixes
git checkout -b quest/23900-polli-completion
git apply /path/to/code-quests/23900/patch.diff
git commit -am "feat(cli): add tab completion and models --quest-credit (quest #23900)"
git push -u origin quest/23900-polli-completion
```

A probe branch `probe-actions-check` (empty now) was used to test whether GitHub Actions run on the
fork; they do not. It can be deleted.
