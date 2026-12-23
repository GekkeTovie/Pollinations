# Quest #23901 — Show each MCP server's tools without a key

Branch (local clone): `quest/23901-mcp-catalog-tools`, commit `0885b10` on top of
`GekkeTovie/pollinations-fixes` `main` (`0cfe19b`). Not pushed; no PR opened.

## Goal

`GET https://gen.pollinations.ai/mcp` must list every public MCP server's tools (name, description,
input schema) without a key, while `/mcp/<id>` auth and billing stay unchanged and the catalog stays
cacheable. Issue: https://github.com/pollinations/pollinations/issues/23901.

## Our angle vs the open PR #23910

PR #23910 calls `tools/list` over each service binding on catalog requests, caches in memory for an
hour, and **omits `tools`** for servers that need a caller session (its own description names Composio
and Computer). That misses the acceptance criterion "every public server in GET /mcp includes its tool
list".

This branch ships a **generated, checked-in snapshot** of every server's own tool definitions:

- `scripts/mcp-tools/generate.mjs` imports each server's real tool-registration code in plain Node
  (the MCP SDK is redirected to a recorder by `hooks.mjs`; app-only bare imports are stubbed, so no
  app's `node_modules` is needed) and writes `shared/registry/mcp-tool-catalog.json` with JSON Schema
  `inputSchema` (from zod `toJSONSchema`, plus the old-SDK field-shape style used by Computer).
- `GET /mcp` serves `tools: MCP_SERVER_TOOLS[server.id]` straight from that snapshot and sends
  `Cache-Control: public, max-age=3600`. No binding call per request, no upstream-session gap, same
  response on every request.
- Connectors (Composio) proxies its four router tools to Composio upstream, so the public contract for
  those four tools now lives in the server folder itself: `apps/mcp/composio/router-tools.js`
  (descriptions and input schemas copied from Composio's published `meta-tools.json`, fetched
  2026-12-23; a test keeps it in step with `COMPOSIO_ROUTER_TOOLS`).
- A drift test runs `generate.mjs --check` and fails when any server's definitions changed without
  regenerating the snapshot.

Coverage: 148 tools across all 15 servers — pollinations 26, ask-jev 1, ffmpeg 2, exa 2, composio 4,
computer 2, machines 8, calculators 38, network 10, packages 11, news 14, research 24,
pollinations-code 1, repo 2, visuals 3.

`/mcp/<serverId>` auth, billing, rate limits and handlers are untouched.

## Files

Changed:
- `gen.pollinations.ai/src/routes/mcp.ts` — `GET /mcp` adds `tools` and `Cache-Control: public, max-age=3600`.
- `gen.pollinations.ai/src/docs/mcp.md` — notes the catalog carries each server's tools and how to regenerate.
- `gen.pollinations.ai/test/mcp-proxy.test.ts` — existing "lists the MCP servers exposed through Gen" test
  still deep-equals every non-`tools` field; checks `tools` per server and the cache header.
- `apps/mcp/composio/worker.test.js` — new test: every proxied router tool has a catalog definition.
- `package.json` — scripts `mcp-tools:generate` and `mcp-tools:check`.
- `shared/vitest.config.ts` — includes the new drift test.

Added:
- `scripts/mcp-tools/recorder.mjs`, `hooks.mjs`, `extract.mjs`, `generate.mjs`
- `shared/registry/mcp-tool-catalog.json` (generated), `shared/registry/mcp-tool-catalog.ts` (typed wrapper),
  `shared/registry/mcp-tool-catalog.test.ts` (drift + validity + session-only servers)
- `apps/mcp/composio/router-tools.js`
- `gen.pollinations.ai/test/mcp-catalog.test.ts` (3 tests: every server has valid unique tools without a
  key + cache header; catalog equals generated snapshot + spot checks incl. Composio/Computer; GET and
  POST `/mcp/exa` without a key still 401)

`files/` holds a copy of all 15 files at repo-relative paths; `patch.diff` is `git diff main..HEAD`
(323 KB, mostly the generated JSON).

## Verification (run in `/tmp/q23901/repo`, Node 24.22, `npm ci` at root)

- `node scripts/mcp-tools/generate.mjs --check` → exit 0,
  `MCP tool catalog is up to date (pollinations=26, ask-jev=1, ffmpeg=2, exa=2, composio=4, computer=2, machines=8, calculators=38, network=10, packages=11, news=14, research=24, pollinations-code=1, repo=2, visuals=3).`
- Negative drift check: renamed one tool in the JSON → `--check` exits 1 with
  `shared/registry/mcp-tool-catalog.json is stale`; restored → exit 0. Two consecutive generator runs
  produce byte-identical output.
- `npx vitest run --config shared/vitest.config.ts` → 11 files, **858 tests passed** (includes the new
  `shared/registry/mcp-tool-catalog.test.ts`: 3/3).
- `npm test --workspace pollinations-gen -- test/mcp-catalog.test.ts test/mcp-card.test.ts` →
  2 files, **11 tests passed** (new 3/3, card 8/8). The gen suite builds the Worker through vite +
  workerd, so the JSON import in the Worker bundle is exercised.
- `npm test --workspace pollinations-gen -- test/mcp-proxy.test.ts` → **92 tests passed** (covers
  unchanged `/mcp/:id` auth, routing and billing behaviour).
- `node --test apps/mcp/composio/worker.test.js` → **18 tests passed** (new router-tools test included).
- `npm run typecheck --workspace pollinations-gen` → clean.
- `npx @biomejs/biome check` on all 13 changed/new source, test, JSON and config files (the generated JSON
  was formatted with `--write` first) → `No fixes applied`, exit 0; one remaining `info`-level
  `useTemplate` suggestion was then fixed and the check re-run clean.

## Upstream drift (fork `main` is 2026-12-15; upstream `main` is 2026-12-23)

- `gen.pollinations.ai/src/routes/mcp.ts`: upstream differs in unrelated hunks (balance tracking,
  `takeKeyReservation`, body limit mounted on all methods, ffmpeg rate limit, agent check). The upstream
  `GET /mcp` block is byte-identical to fork `main`, so our hunk applies cleanly; the import list hunk is
  in a different region (regenerate/rebase cleanly, no semantic conflict).
- `gen.pollinations.ai/test/mcp-proxy.test.ts`: upstream has the same catalog expectation (starting line
  200 vs 176 here); the edit only wraps it to strip `tools` before deep-equal. Expect a trivial rebase.
- `shared/registry/mcp.ts`: upstream renamed `mcpUserId`'s agent parameter; server list is still the same
  15 ids. Not touched by this branch. `packages/mcp/src/server.js` is identical upstream.
- No upstream server was added or removed between the two dates, so the snapshot needs no changes on rebase.

## Not verified / left to the parent

- Not tested against the live deployment (would need a deploy). The route is verified through the
  Worker test runtime and typecheck.
- The snapshot is static by design: when a server changes a tool, the drift test fails and a contributor
  runs `node scripts/mcp-tools/generate.mjs` (or `npm run mcp-tools:generate`). The 1-hour HTTP cache
  means a deployed catalog refresh may lag a deploy by up to an hour.
- `apps/mcp/composio/router-tools.js` mirrors Composio's published meta-tools; if Composio changes those
  upstream schemas, the weekly/regeneration update is manual for those four tools.
- Nothing was pushed, committed remotely, opened as a PR, or commented on GitHub.
