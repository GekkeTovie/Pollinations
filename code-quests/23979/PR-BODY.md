Fixes #23979

## What

Adds media management to `polli`: list your uploads and generated media with their expiry, extend a file, and delete a file or remove a generated file from your library, with `--json` output for scripts.

- `polli media list [--source uploaded|generated] [--type image|video|audio|other] [--search <text>] [--limit 1-25] [--cursor <token>] [--all]`
- `polli media extend <id> [--stored-at <iso>]` extends a file that has 15 days or less left; `storedAt` is looked up when omitted
- `polli media delete <id> [-y/--yes]` asks first; deleting an upload makes its URL stop working, and a generated file is removed from the library
- `packages/polli-cli/README.md` and `SKILL.md` describe the commands
- `packages/polli-cli` version bumped to 0.1.141 (after the rebase on current main)

## Why

`polli` could upload a file but not show what you uploaded, when it expires, or remove it, while the dashboard Media page could. This closes that gap with the endpoints the dashboard uses.

## Testing

- `npx tsc --noEmit` in `packages/polli-cli`: clean
- `npx vitest run src/commands/media.test.ts src/lib/confirm.test.ts`: 22 passed
- `npx vitest run` in `packages/polli-cli`: 746 passed, 1 skipped
- `npm run build` in `packages/polli-cli`: ESM + DTS build OK
- `npx @biomejs/biome@2.5.15 check` on the changed TS files: clean
- `node bin/polli.js media --help` and the three subcommand help pages show the commands and flags

## Before posting

- Rebase `quest/23979-media-cli` on current `main` first. The branch is 25 commits behind and upstream is already at 0.1.140, so bump to 0.1.141 after the rebase (small conflicts expected in `SKILL.md`, `package.json` and the lockfile).
- No funded Pollinations key was available here, so a live delete/extend against a real account was not run; the HTTP layer is covered by the mocked tests.
