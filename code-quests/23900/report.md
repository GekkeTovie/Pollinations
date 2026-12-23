# Quest #23900 — polli CLI: tab completion and a quest-credit model filter

Branch: `quest/23900-polli-completion` (local commit `13e1ba8` on top of
`GekkeTovie/pollinations-fixes` `main` `0cfe19b`). Not pushed; no PR opened.
Files ready for the pollinations-fixes branch are in `files/`, the diff in
`patch.diff`. A version rebased onto upstream `main` (2026-12-23) is in
`files-upstream/` and `patch-upstream.diff`.

## Goal (live issue, read 2026-12-23)

1. `polli completion bash|zsh|fish` prints a completion script for commands,
   options and live model names; short install line per shell in
   `polli completion --help`.
2. `polli models --quest-credit` lists only models quest credit can pay for
   (models without `paid_only`), and works with `--type` and `--json`.

## Our angle vs the open PRs (#23909, #23927)

Both open PRs do roughly the same two features. This branch differs in scope
and verification:

- **One dynamic engine, three tiny scripts.** Each shell script forwards the
  typed words to a hidden `polli __complete <cword> -- <words...>` command.
  All logic lives in `src/lib/completion.ts` and walks the live Commander
  command tree, so commands, options, fixed values and model names stay right
  after every upgrade without reinstalling the script.
- **Completion covers the whole tree:** commands and aliases, long options
  (command + global `--json`/`--key`), boolean switches already typed are
  dropped while repeatable value options stay, fixed option values from
  `.choices()` (`--type`, `--source`, the `completion` shell argument),
  `--option=value` inline form, and `--model` values by the `gen` subcommand's
  modality (`text`, `chat`→text, `image`, `audio`, `video`, `3d`,
  `embeddings`→embedding, `decide`→decision, audio commands, and `transcribe`
  which prefers models advertising `/v1/audio/transcriptions`).
- Model names match the full id or the name after the publisher slash
  (`--model=gpt-6` suggests `--model=openai/gpt-6-...`). A failed or offline
  catalog fetch returns no suggestions instead of an error, so the shell
  falls back to file names.
- `--quest-credit` composes with `--type`, a search query, `--json`, `--voices`
  and `--stats` (stats are narrowed to quest-credit models too).
- Hidden `__complete` is left out of `polli --help`, and the update notice is
  skipped for `__complete` and `completion` so completion output is clean.
- **Tested in real shells** (bash 5.2, fish 3.7.0, zsh 5.9), not only in unit
  tests. See "Verification".

## Files changed (9)

| File | Change |
| --- | --- |
| `src/lib/completion.ts` | New: completion engine, protocol formatting, install lines, three shell scripts. |
| `src/commands/completion.ts` | New: `polli completion [bash\|zsh\|fish]` and hidden `polli __complete`. |
| `src/commands/models.ts` | `--quest-credit` option; filter `!m.paid_only`; included in the stats category lookup trigger. |
| `src/index.ts` | Registers both commands; skips update notice for `__complete`/`completion`. |
| `src/lib/completion.test.ts` | New: 21 tests (engine, scripts, protocol wiring, live model names). |
| `src/commands/models.test.ts` | 4 new tests for `--quest-credit` (`--type`/`--json`, `--voices`, `--stats`, `--help`). |
| `README.md` | Discover lines + "Tab completion" section with install lines. |
| `package.json` | Patch bump by `npm version patch --no-git-tag-version --workspaces=false`: 0.1.117 → 0.1.118. |
| `package-lock.json` | Version bump only (2 lines). |

## Verification (fork base, `quest/23900-polli-completion`)

| Check | Command | Result |
| --- | --- | --- |
| Typecheck | `npx tsc --noEmit -p .` in `packages/polli-cli` | pass |
| Unit tests | `npx vitest run` | **54 files passed, 683 passed, 1 skipped** |
| New tests only | `npx vitest run src/lib/completion.test.ts src/commands/models.test.ts` | 28 passed (21 + 7) |
| Build | `npm run build` | ESM + DTS success |
| Biome | `npx @biomejs/biome@2.5.15 check …` on the 6 changed source files and `package.json` | clean, no fixes applied |

### Real shell checks (built `bin/polli.js` on `PATH`)

- **bash 5.2**: sourced `polli completion bash`, set `COMP_WORDS`/`COMP_CWORD`
  and called `_polli_completion`:
  - `polli <TAB>` → all 19 top-level commands (no `__complete`)
  - `polli gen <TAB>` → 14 gen subcommands; `polli gen im<TAB>` → `image`
  - `polli models --q<TAB>` → `--quest-credit`
  - `polli models --type <TAB>` → 9 choices; `polli models --type=im<TAB>` → `--type=image`
  - `polli gen image --model fl<TAB>` → live flux models from `GET /models`
  - `polli gen text --model=gpt-6<TAB>` → live `--model=openai/gpt-6-*`
  - `polli completion <TAB>` → `bash fish zsh`; `complete -p polli` registered.
- **fish 3.7.0**: `source`d `polli completion fish`, then `complete -C "…"`:
  root commands, gen subcommands, `gen im` → `image`, `models --q` →
  `--quest-credit`, `--type` choices, `gen image --model fl` → live flux
  models, `completion z` → `zsh`, empty result for an unknown choice.
- **zsh 5.9**: `zsh -n` syntax check passes. The completion function was run
  with a `compadd` stub and real `polli __complete` calls: `gen im` → `image`,
  `models --q` → `--quest-credit`, `--type im` → `image`, `gen image --model fl`
  → live flux models, `completion z` → `zsh`, root → commands.
  **Limit:** a real interactive zsh Tab press could not be run here: the zsh
  package was extracted with `dpkg-deb` (no root), so zsh cannot load
  `zle.so` from its compiled-in module path. The function logic, array
  handling and `compdef` guard were exercised, not ZLE itself.

### Live CLI checks against the Pollinations API (2026-12-23)

- `polli models --type image --json` → 96 models, 82 with `paid_only`.
- `polli models --type image --quest-credit --json` → 14 models, none with
  `paid_only` (first: `tongyi-mai/z-image-turbo`, `openmoss/moss-image`,
  `microsoft/mai-image-2.7`, `microsoft/mai-image-2.7-flash`, …).
- `polli models --quest-credit` human table and
  `polli models --type audio --quest-credit --voices` both work.
- `polli completion powershell` → exit 1 with the allowed choices message.
- `polli completion` (no shell) → help with install lines.
- `polli --help` contains no `__complete`.
- `polli __complete 4 -- polli gen image --model fl` answered in ~0.34 s.

## Upstream drift (upstream `main` `59874c18`, 2026-12-23 vs fork `main` 2026-12-15)

`packages/polli-cli` moved from 0.1.117 to 0.1.133. Compared with fork `main`:

- `src/commands/models.ts`: upstream added `"safety"` to `--type` choices and
  tests for it. A direct patch onto fork `main` does not include that line;
  on upstream the same edits apply with that choice kept. The completion
  tests derive the expected `--type` choices from the command tree, so they
  pass on both bases.
- `README.md`: upstream added a Windows `cmd.exe` note above Discover.
- `package.json` / `package-lock.json`: version 0.1.133 (ours bumps to
  0.1.134 on that base).
- New upstream CLI files: `src/commands/gen/transcribe.test.ts`,
  `src/harnesses/crumb.ts`, `src/harnesses/crumb.test.ts`.
- `src/index.ts` is identical between the two bases.

### Upstream-based verification (`files-upstream/`, upstream `main` + these changes)

| Check | Result |
| --- | --- |
| `npx tsc --noEmit -p .` | pass |
| Biome on the 6 changed/new source files | clean, no fixes applied |
| `npx vitest run` | **720 passed, 1 skipped, 1 failed**; plus 1 test file failed to load |
| `npx vitest run src/lib/completion.test.ts src/commands/models.test.ts` | 28 passed (both new suites green on the safety category too) |
| `npm run build` | ESM + DTS success |

The two non-passing upstream items are environmental and unrelated to this
change: `src/commands/sites-workflow.test.ts` reads
`.github/workflows/deploy-pollinations-site.yml`, which the sparse checkout
excluded; `src/commands/gen/transcribe.test.ts` fails with `EACCES` writing
`/tmp/polli-transcribe-test.mp3`, a file left in `/tmp` by another user.

## Not done / unverified

- No push, no PR, no comment on GitHub.
- No interactive zsh Tab press (reason above); bash and fish were exercised
  for real.
- Completions after `--model` hit the public `GET /models` on every Tab; no
  client-side cache was added (one request per Tab, ~0.3 s).
- Only the free/public model list was reachable in tests; user-specific
  permission filtering of model names is not applied on purpose (the CLI
  filters models server-side when a key is used).
