Fixes #23979

## What

Adds media management to `polli`: list your uploads with their expiry, extend a file, and delete a file, with `--json` output for scripts.

- `polli media list [--source uploads|generations] [--type image|video|audio] [--search <text>] [--limit N] [--cursor C] [--all]`
- `polli media extend <id> [--stored-at <ISO date>]` asks before it extends unless `-y/--yes`
- `polli media delete <id> [-y/--yes]` asks first; frees the shared generation links with the upload
- Paging follows the media server's `Retry-After` and keeps the pages already loaded
- The "More items" hint quotes `--search` and the cursor safely for the shell
- `packages/polli-cli/README.md` and `SKILL.md` describe the commands
- `packages/polli-cli` bumped to 0.1.141

## Why

`polli` could upload a file but not show what you uploaded, when it expires, or remove it, while the dashboard Media page could. This closes that gap with the same endpoints the dashboard uses.

## Testing

- `npx tsc --noEmit` in `packages/polli-cli`: clean
- `npx vitest run src/commands/media.test.ts src/lib/confirm.test.ts`: 22 passed
- `npx vitest run` in `packages/polli-cli`: 746 passed, 1 skipped
- `npm run build` in `packages/polli-cli`: ESM + DTS build OK
- `npx @biomejs/biome@2.5.15 check` on the changed TS files: clean
- `node bin/polli.js media --help` and the three subcommand help pages show the commands and flags

## Notes

- The branch was rebased on upstream `main` of 2026-12-27 and tested again on 2026-12-28.
- No funded Pollinations key was available here, so a live delete/extend against a real account was not run; the HTTP layer is covered by the mocked tests.
