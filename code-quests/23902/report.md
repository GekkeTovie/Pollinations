# Quest #23902 — Types and a local runner for code agents

Status: implemented and tested locally on branch `quest/23902-agent-types-runner`
(local commit `eb7ffde`, base `GekkeTovie/pollinations-fixes` `main` `0cfe19b`,
2026-12-15). Not pushed, no PR, no GitHub comment.

Issue: https://github.com/pollinations/pollinations/issues/23902

## Goal

1. Publish the `agent.ts` callback contract (`model`, `respond`, `mcp`, `mcp.tools`,
   `mcp.listTools`, `pollinations`, `request`, the returned `Response`) so editors check and
   autocomplete agents.
2. Offer a local runner (`polli agents run ./agent.ts "prompt"`) that uses the author's own key
   against the real API and enforces the production limits: 16 `mcp.tools` calls, 8 steps by
   default, 64 outgoing requests.

## Our angle vs the open PR #23908

PR #23908 (`davealan74`) puts the types in `@pollinations/cli/agent` and runs the agent locally by
bundling the production `code-agent-runtime.js` into the CLI.

Ours is different:

- **Types live in `@pollinations/sdk/agent`** — the package the issue itself suggests — shaped on the
  real AI SDK types (`ai@7.0.66`, matching the runtime bundle).
- **The runner does not bundle the worker runtime.** It runs `agent.ts` directly in Node with the
  same pinned AI SDK versions (`ai` 7.0.66, `@ai-sdk/openai-compatible` 3.0.30), strips TypeScript
  with Node's `stripTypeScriptTypes` (transform mode), resolves imports from `ai` and
  `@ai-sdk/openai-compatible` only (the agent stays one self-contained file), and enforces the limits
  itself with explicit error messages.
- **Drift protection in two places:** SDK tests and CLI tests both read
  `enter.pollinations.ai/src/services/code-agent-ai.ts`, `code-agent-runtime.js` and
  `BUILD_YOUR_OWN_AGENT.md` and fail if the limits (16 / 8 / 64) or the pinned SDK versions change.
- Extra runner details: `--stream` (SSE output), `polli --json` output with counters, MCP JSON and
  SSE replies, per-request URL origin guard (Pollinations origin only), 16-cap on `mcp.tools`
  execution even when the agent overrides `stopWhen`, clean error for the 65th outgoing request.

## Files changed (17)

| File | Change |
| --- | --- |
| `packages/sdk/src/agent.ts` | **New.** `AgentContext`, `Agent`, `AgentMcp`, `AgentMcpTool`, `AgentModel`, `AgentRespond`, `AgentPollinations`, `AGENT_LIMITS`, `AGENT_SDK_VERSIONS`. |
| `packages/sdk/src/agent.test.ts` | **New.** 7 tests: drift checks against runtime files + docs, type-check of the example agent with `tsc`, type-only import check. |
| `packages/sdk/examples/agent.ts` | **New.** Example agent that type-checks with `@pollinations/sdk/agent` (type-only import) and runs in the CLI runner. |
| `packages/sdk/package.json` | Version `5.1.0-alpha.57` → `5.1.0-alpha.58`; export `./agent`; devDependency `ai: 7.0.66`. |
| `packages/sdk/tsup.config.ts` | Build entry `src/agent.ts` (ESM/CJS + d.ts). |
| `packages/sdk/README.md`, `CHANGELOG.md` | "Code agents" section; changelog entry for `5.1.0-alpha.58`. |
| `packages/polli-cli/src/lib/agent-local.ts` | **New.** Local runner core: limits, TS stripping, import rewrite, context (`request`, `model`, `respond`, `mcp`, `mcp.tools`, `mcp.listTools`, `pollinations`), outgoing counter, URL guard, SSE + JSON Responses-like output. |
| `packages/polli-cli/src/lib/agent-local.test.ts` | **New.** 13 tests (see below). |
| `packages/polli-cli/src/commands/agents-run.ts` | **New.** `polli agents run <file> <prompt...> [--stream]`. |
| `packages/polli-cli/src/commands/agents.ts` | Registers the `run` subcommand. |
| `packages/polli-cli/package.json` | Version `0.1.117` → `0.1.118` (`npm version patch --no-git-tag-version --workspaces=false`); dependencies `ai: 7.0.66`, `@ai-sdk/openai-compatible: 3.0.30` (exact). |
| `packages/polli-cli/package-lock.json` | Lockfile update for the new dependencies and version. |
| `packages/polli-cli/README.md`, `SKILL.md` | `polli agents run` line and table row. |
| `BUILD_YOUR_OWN_AGENT.md` | New "Types and local runner" subsection under the code agent callback paragraph: typed example, `AgentContext` summary, `AGENT_LIMITS`, `polli agents run`, `--stream`, `--json`. |
| `package-lock.json` (root) | Workspace lockfile picks up the SDK devDependency `ai`. |

## Checks run (all on the final tree)

Working copy: `/tmp/q23902/repo` (temporary clone of `GekkeTovie/pollinations-fixes` main with this
branch checked out). `files/` holds the final changed files; `patch.diff` is `git diff main..HEAD`.

```text
packages/sdk:
  npx tsc --noEmit                       -> exit 0
  npx vitest run src/agent.test.ts       -> 7 passed
  npm test                               -> 16 files, 380 passed
  npm run build (tsup)                   -> ESM, CJS, IIFE, DTS success; dist/agent.{js,cjs,d.ts,d.cts}

packages/polli-cli:
  npx tsc --noEmit                       -> exit 0
  npx vitest run src/lib/agent-local.test.ts -> 13 passed
  npx vitest run                         -> 54 files, 671 passed | 1 skipped (672)
  npm run build (tsup)                   -> ESM + DTS success

biome (npx @biomejs/biome@2.5.15 check --write on all changed ts/json files):
  "Checked 10 files ... No fixes applied." -> exit 0
  (BUILD_YOUR_OWN_AGENT.md, README/SKILL/CHANGELOG are outside biome's scope and unchanged by it.)
```

New tests cover:

- Drift: runtime source has `mcp_call ?? 0) >= 16`, "maximum of 16 tool calls", `stepCountIs(8)`;
  SDK/CLI constants equal 16 / 8 / 64; docs pin `ai` 7.0.66 and `@ai-sdk/openai-compatible` 3.0.30;
  CLI dependencies equal those pins.
- Agent loading: TS strip + `import` rewrite to `__AGENT_SDK`; reject `zod` import; reject missing
  default export.
- Plain `respond` run: key forwarded as `Authorization: Bearer …`, URL is
  `https://gen.pollinations.ai/v1/chat/completions`, prompt in messages, text returned, 1 outgoing
  request, 1 step.
- Default 8-step tool loop: 8 chat calls, 8 `mcp.tools` executions, 17 outgoing requests.
- 16 tool-call cap with `stopWhen: stepCountIs(20)`: exactly 16 MCP `tools/call` requests sent,
  `stats.mcpToolCalls === 16`, chat calls ≤ 20.
- 65th outgoing request rejected: 64 requests sent, message "Agent exceeded the maximum of 64
  outgoing requests".
- Non-Pollinations URL rejected before any request: "pollinations() only accepts Pollinations API
  URLs".
- `mcp.listTools` with an SSE MCP reply, direct `mcp(server, tool, args)`, auth header on MCP calls.
- Streaming run returns `text/event-stream` with text deltas.
- `agentsCommand` registers `run` with arguments `file`, `prompt`.

## Live check and what is NOT verified

- `node packages/polli-cli/bin/polli.js agents run --help` prints the command, arguments, options and
  limits.
- A real invocation with a dummy key ran the example agent against the real API and reached
  `gen.pollinations.ai/mcp/pollinations` (`tools/list`), which answered HTTP 401, surfaced as
  `error: Agent run failed: MCP tool call failed (401)`. That proves the network path and auth header
  forwarding; **no funded Pollinations key exists in this environment**, so a successful real model
  answer, real MCP tool result, real token exchange/spend and billing were not exercised.
- The production 5-second CPU limit is not enforced locally (not requested by the issue).
- `respond` locally implements the Responses JSON/SSE shape itself (output_text, output, steps,
  usage) instead of importing `shared/agents/responses.ts`; it is a local-testing subset, not a
  byte-identical copy of the worker response.
- `composio` MCP session initialization is not implemented locally (stateless hosted servers work).
- TypeScript agents need Node.js 22.13+ for `stripTypeScriptTypes`; the CLI prints a clear error on
  older Node (plain `.js`/`.mjs` agents work anywhere). Node 24 prints an `ExperimentalWarning` for
  `stripTypeScriptTypes` when running a `.ts` agent.
- Not tested: Windows shells, non-ASCII prompts in the CLI argv beyond the unit tests, publishing
  packages to npm, other MCP servers.

## Upstream drift (fork `main` 2026-12-15 vs upstream `main` 2026-12-23)

Checked with `raw.githubusercontent.com/pollinations/pollinations/main/<path>`:

- `enter.pollinations.ai/src/services/code-agent-ai.ts`, `code-agent-runtime.js`: **unchanged**
  upstream. Limits (16 / 8) and SDK pins still current. Upstream's `BUILD_YOUR_OWN_AGENT.md` now also
  states the 64 outgoing-request cap explicitly (line 79), which matches `AGENT_LIMITS.outgoingRequests`.
- `packages/polli-cli/src/commands/agents.ts`, `packages/sdk/src/index.ts`,
  `packages/sdk/README.md`: **unchanged** upstream.
- `packages/polli-cli/package.json`: upstream is already at `0.1.133` (fork `0.1.117`), and upstream
  now has `ai` / `@ai-sdk/openai-compatible` only as keywords, not dependencies. After a rebase the
  version bump must be redone on top of `0.1.133`.
- `packages/sdk/package.json`: upstream is at `5.1.0-alpha.64` (fork `5.1.0-alpha.57`); the `./agent`
  export and version bump need to be re-applied on top of that.
- `BUILD_YOUR_OWN_AGENT.md`: changed upstream (new lines around limits, image seed, MCP servers).
  The insertion anchor ("`respond` does not emit the Vercel UI protocol or introduce a separate
  endpoint.") still exists upstream, so the section applies cleanly with a small offset.
- Upstream root `package-lock.json` / `packages/sdk/package-lock.json` differ; regenerate lockfiles
  after rebase.
- PR #23908 adds `ai`, `@ai-sdk/openai-compatible`, `zod` to `packages/polli-cli` and bumps it to
  `0.1.130` (on upstream numbering); if both land, the two runner implementations are alternatives,
  not stacked changes.

## Update 2026-12-30 — rebased onto current upstream main, tests green

Upstream `main` is `200ea64` (2026-12-30). The fork branch history has no common ancestor with
upstream main (fork `main` is a single Freebuff commit), so the rebase was done as: upstream `main`
tree + the 17 quest files, 3-way merged file by file against the old fork base `0cfe19b`.
Tested tree: `/tmp/q23902/up`, commit `1eec72b` ("Rebase quest #23902 on current main: SDK agent
types and local runner"); the 17 files are copied to `code-quests/23902/files/`.

Conflicts resolved (6):

- `packages/sdk/package.json`: version `5.1.0-alpha.68` (after upstream `.67`), `./agent` export
  and devDependency `ai: 7.0.66` kept; all upstream fields kept.
- `packages/sdk/CHANGELOG.md`: new `5.1.0-alpha.68` entry on top of the upstream entries.
- `packages/polli-cli/package.json`: version `0.1.141` (after upstream `0.1.140`), dependencies
  `ai: 7.0.66` and `@ai-sdk/openai-compatible: 3.0.30` added; upstream kept as is.
- `packages/polli-cli/src/commands/agents.ts`: upstream's `--visibility unlisted` kept, `run`
  subcommand added.
- `BUILD_YOUR_OWN_AGENT.md`: upstream's new `pollinations()` image paragraph kept, the
  "Types and local runner" section added below it.
- `packages/polli-cli/package-lock.json` and root `package-lock.json`: regenerated with
  `npm install --package-lock-only --ignore-scripts` (no npm ci in Actions needed).

Checks on the rebased tree:

- `packages/sdk`: `npx tsc --noEmit` clean; `npx vitest run src/agent.test.ts` 7/7 passed;
  `npx vitest run` 16 files, 402 passed; `npm run build` OK, `dist/agent.*` present.
- `packages/polli-cli`: `npx tsc --noEmit` clean; `npx vitest run src/lib/agent-local.test.ts`
  13/13 passed; `npx vitest run` 57 files, 738 passed, 1 skipped; `npm run build` OK;
  `node bin/polli.js agents run --help` prints the command, arguments and limits.
- `npx @biomejs/biome@2.5.15 check` on the changed TS/JSON files: clean (with the repo's
  `biome.jsonc`).
- The first full polli-cli run showed `sites-workflow.test.ts` failing only because the sparse
  checkout lacked `.github/workflows/deploy-pollinations-site.yml`; after adding it, that test
  passed 7/7 and the full run was 57/57 files.

Push and PR are still blocked:

- Fork Actions do not run (the fork needs its workflows enabled in the GitHub web UI). A workflow
  `.github/workflows/refresh-23902-branch.yml` on fork `main` resets
  `quest/23902-agent-types-runner` to upstream `main` and copies the 17 files from
  `GekkeTovie/Pollinations` `main` (`code-quests/23902/files/`). It was dispatched and stays queued.
- GekkeTovie has 5 open PRs (#24532, #23651, #23650, #23649, #24635) = the limit, so no PR can be
  opened until one is merged or closed by a maintainer.
