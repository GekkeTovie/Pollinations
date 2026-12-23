# Quest #23903 — Show when a media link expires

Local branch `quest/23903-media-expires-at`, commit `863031f` on top of
`GekkeTovie/pollinations-fixes` `main` (`0cfe19b`, 2026-12-15). Not pushed.
No PR, no GitHub comment.

## Goal (live issue, read 2026-12-23)

Return the expiry with every new media link: the upload response, the ffmpeg
MCP's outputs, and `computer`'s published assets. Reuse the `expiresAt` field
from `/media/mine` and the extend route, add a hint pointing to Extend, mention
the field in the API docs source (not the generated `APIDOCS.md`), keep tests
passing and biome clean.

## Our angle vs the open PRs

Open PRs on 2026-12-23: #23929, #23907 (code) and #24034 (docs, same author
files as #23929). Diffs were read with `curl https://github.com/.../pull/<n>.diff`.

| Point | #23907 | #23929 | This branch |
| --- | --- | --- | --- |
| Upload response (`POST /upload`, multipart + JSON + raw) | yes | yes | yes, all three paths |
| `MediaUpload` RPC (`uploadUnlistedMedia`) | yes | yes | yes |
| Existing file hit with a custom ID | `existing.uploaded` | `existing.uploaded` (plus a test mock change) | `existing.uploaded`, with `customMetadata.uploadedAt` fallback; proves the repeated ID keeps the **original** expiry |
| Expiry clock | `storedAt + 30d` | `storedAt + 30d` | the stored R2 object's own `uploaded` clock where the bucket returns it (the clock `/media/mine` and a refreshing GET use), falling back to `storedAt`; a test cross-checks the upload response against `/media/mine` and the R2 object clock |
| ffmpeg MCP (`runFfmpeg` text JSON) | yes | yes | yes |
| visuals MCP (charts/diagrams/tables text JSON) | no | yes | yes |
| computer MCP `assets publish` | second line `expiresAt:` | second line `expiresAt:` | second line `expiresAt:`, plus instruction/README wording and `head -n 1` tip |
| Extend / renewal hint | schema description mentions `POST /media/{id}/extend` | docs in README, `mcp.md`, `media-storage.md` | upload route description, response schema description, media README, `gen.pollinations.ai/src/docs/media-storage.md`, `docs/mcp.md` (4 spots), computer instructions; all point to `POST /media/{id}/extend` from the library / dashboard Media page in the final 15 days |
| Tests run here | ffmpeg 23/23; media and computer "could not be run on my host" | claims tests added | all four suites run and pass (below) |

Also fixed a real trap found by the computer suite: exporting a constant from
`media-upload.ts` breaks the service-binding entrypoint (`MEDIA` in the
computer test loads that file as a worker module and rejects non-handler
exports), so the hint constant lives in `media.pollinations.ai/src/index.ts`.

## Files changed (15, +294 / -21)

- `media.pollinations.ai/src/media-upload.ts` — `expiresAtFrom()` helper;
  `expiresAt` on `UnlistedMediaUploadResult`; existing-ID branch uses the
  stored object's clock; new upload uses the R2 put result time when present.
- `media.pollinations.ai/src/index.ts` — `expiresAt` in `UploadResponseSchema`
  and in the multipart/JSON response; raw path inherits it from
  `uploadUnlistedMedia`; upload route description now names `expiresAt` and
  the extend hint.
- `media.pollinations.ai/test/integration.test.ts` — `UploadResponse` gains
  `expiresAt`; new tests: multipart expiry + `/media/mine` cross-check + custom
  ID 409 + extend shape, JSON and raw upload expiry, `expiresAtFrom` unit test;
  internal streamed upload asserts `expiresAt`; custom-ID reuse asserts the
  repeat returns the original expiry; raw upload test asserts `expiresAt`.
- `apps/mcp/ffmpeg/worker.js`, `worker.test.js` — `expiresAt` in the
  `runFfmpeg` JSON text; tool description names it; harness + assertion.
- `apps/mcp/visuals/worker.js`, `worker.test.js` — `expiresAt` in the render
  JSON text; instructions name it; harness + assertion.
- `apps/mcp/computer/src/assets.ts`, `server.ts`, `index.ts`, `index.test.ts`,
  `README.md` — `MediaService.upload` type gains `expiresAt`; `assets publish`
  prints `<url>\nexpiresAt: <ISO time>`; wording + test check the second line
  and that it is ~30 days out.
- `media.pollinations.ai/README.md`, `gen.pollinations.ai/src/docs/media-storage.md`,
  `gen.pollinations.ai/src/docs/mcp.md` — docs only, no generated `APIDOCS.md`.

## Tests (final tree, run from `/tmp/q23903/repo` after `npm install` at root)

| Suite | Command | Result |
| --- | --- | --- |
| media | `npm test` in `media.pollinations.ai` (vitest + workerd) | 3 files, **151 passed / 0 failed** (50s) |
| ffmpeg | `npm test` in `apps/mcp/ffmpeg` (`node --test`) | **23 passed / 0 failed** |
| visuals | `npm test` in `apps/mcp/visuals` (`node --test`) | **10 passed / 0 failed** |
| computer | `npm test` in `apps/mcp/computer` (vitest + workerd) | 2 files, **34 passed / 0 failed** |

New/updated checks proved in those runs: multipart, JSON and raw uploads return
an ISO `expiresAt` about 30 days ahead; `/media/mine` returns the same expiry
(derived from the stored R2 object's clock, checked within 1 s and equal to
`expiresAtFrom(object.uploaded)`); a repeat with an existing custom ID returns
the identical original expiry and the HTTP route still answers 409; extend
answers with an ISO `expiresAt` when it accepts the renewal; ffmpeg/visuals
JSON text carries `expiresAt`; `assets publish` prints two lines, the second
`expiresAt: <ISO>`. The 25 MiB JSON upload, size-limit, aged-GET TTL refresh,
privacy, gallery and library tests still pass unchanged.

Typecheck: `tsc --noEmit` in media and computer reports only pre-existing,
unrelated errors (media `src/index.ts:225` Uint8Array type, `shared/*` lib
target errors; computer `src/truncate.test.ts` `isWellFormed` lib errors). No
error points at a changed file.

Biome: `npx @biomejs/biome check --write <15 changed files>` → "No fixes
applied", then `check` → no warnings or errors (11 code files checked; `.md`
files are not linted). One earlier warning (`noTemplateCurlyInString`) exposed
that `${MEDIA_RENEW_HINT}` inside the OpenAPI description double-quoted string
was literal text; it was replaced with the hint text itself. No `--unsafe`
fixes were needed.

## Upstream drift (upstream `main` = `59874c1`, 2026-12-23)

The fork base is 2026-12-15. `patch.diff` was dry-run against upstream `main`
copies of the 15 files (`upstream-apply-dryrun.log`): 14 of 15 files apply
cleanly (small line offsets in `media.pollinations.ai/src/index.ts`: +6 lines,
`test/integration.test.ts`: +9, `gen.pollinations.ai/src/docs/mcp.md`: +2/+11/+15).
The only failing hunk is `apps/mcp/ffmpeg/worker.js` hunk #2 (tool description):
upstream added the sentence "drawtext can use the DejaVu fonts (font=Sans, Serif
or Mono)." to that long line, so the rebase is a one-line re-edit that keeps
the upstream sentence and adds the `expiresAt` phrase. Upstream also renames
BYOP fields in `media/index.ts` (`byopClientKeyId` → `appId`, `signInApp`)
away from our hunks; no conflict with our lines.

## Unverified

- No deployment and no live HTTP call against production `media.pollinations.ai`.
- No signed-in upload with a real `sk_` key on production R2; the R2 `put`
  result (`stored.uploaded`) is what production R2 returns, but in the vitest
  workerd bucket `put` returned `null` on those paths, so the fallback
  `storedAt` was exercised there and exact equality with `/media/mine` is
  within milliseconds rather than byte-identical.
- ffmpeg and visuals were tested with stubbed `MEDIA.upload` harnesses only
  (their tests never call real media storage).
- Generated-file expiry (`min(object.uploaded + TTL, receipt)`) was left
  untouched; this quest is about uploads and MCP outputs.

## To publish (after Merlijn's go)

Commit `files/` (or apply `patch.diff`, rebased for the one ffmpeg description
line) to `GekkeTovie/pollinations-fixes` branch `quest/23903-media-expires-at`,
then open the PR against `pollinations/pollinations` `main` with a body that
starts `Fixes #23903`.
