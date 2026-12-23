# Quest #19174 — new MCP server: Pricing (`apps/mcp/pricing`)

Branch (local, unpushed): `quest/19174-pricing-mcp`, commit `7fc4e58` on fork main `0cfe19b`.
Base: `GekkeTovie/pollinations-fixes` `main` (2026-12-15). Upstream `main` is 2026-12-23.

## Why this is new

- **Live catalog** (`https://gen.pollinations.ai/mcp`, checked 2026-12-23) has 15 servers:
  pollinations, ask-jev, ffmpeg, exa, composio, computer, machines, calculators, network,
  packages, news, research, pollinations-code, repo, visuals. None answers "what will this
  call cost?" or "which model fits my budget?".
- The `pollinations` server's `listModels` returns raw catalog pricing; it does no price
  arithmetic (presets, per-megapixel rates, flat-rate rules, variants, budget planning).
- **7 open PRs** for #19174 (#23989 Maven Central, #23931 jwt_inspect, #24030 url_build,
  #23923 tor_relays, #23922 fdroid_versions, #23977 weather_forecast, #23921 cve_record)
  each add one tool to an existing server. None adds a pricing/cost server.
- Same id/name/tool names do not exist upstream: `pricing`, `estimate_call_cost`,
  `compare_model_costs`, `plan_budget`.

## What it does

Server id `pricing`, name "Pricing", endpoint `https://gen.pollinations.ai/mcp/pricing`
after deploy. Three read-only tools, all priced from the live `GET /models` catalog at call
time (public list plus the caller-keyed list, so `available_with_your_key` respects
paid-only rules without needing a paid balance):

1. **`estimate_call_cost`** — one call of one model (name or alias), itemised by pricing
   field, with `per_call_pollen`, `requests`, `total_pollen`, `free`, notes, the model's
   pricing variants and surcharges (`pricing_adjustments`). Handles:
   - token rates (`promptTextTokens`, `completionTextTokens`, cached, reasoning,
     image/audio/video tokens and seconds),
   - `flat_rate` image models: one generation at the listed rate; `input_images` billed per
     input image (or per input megapixel),
   - `pricing_units` per megapixel (`megapixels` → tokens via declared quantity, e.g.
     `qwen/qwen-image-2.1` $0.02/MP),
   - named `pricing_variants` (`variant: "edit"`, `"long_context"`, `"1080p"`, …),
   - reasoning tokens fall back to the completion-text rate; prompt image tokens fall back
     to the prompt-text rate, matching the billing registry,
   - presets: `text_short` (1,000 + 300 tokens), `text_long` (10,000 + 2,000),
     `transcribe_1min` (60 s). Explicit units override the preset.
   Totals round to 1e-8 pollen like the ledger. Models with no listed rate (provider-priced)
   return a clear error instead of a made-up number.
2. **`compare_model_costs`** — same workload across models, cheapest first. Filters:
   `type` (category), `quest_credit` (drops `paid_only`), `endpoint` (for example
   `/v1/images/edits`, `/v1/embeddings`), explicit `models`, `limit`. Returns `compared`,
   `cheapest`, `skipped` with reasons, `unknown_models`.
3. **`plan_budget`** — given `budget_pollen` (1 pollen = 1 US dollar) and a workload, how
   many calls each model affords, what they spend and what is left; free models first.

No other provider key. Only the caller's Pollinations key is forwarded to `GET /models`
(keyed list) next to one unauthenticated public catalog fetch (both `?reliability=all`).

## Price

Free: `priceMultiplier: 1`, `billing: "downstream"`, `rates: []`, pricing description
"Price arithmetic on the live model catalog. Free. Reference only, not a bill." It is local
arithmetic over a public catalog that Gen already serves; like Calculators and Network, Gen
still requires a funded key for any MCP call.

## Files changed (13, all in `files/`, diff in `patch.diff`)

New server (`apps/mcp/pricing/`): `worker.js`, `tools/pricing.js`, `worker.test.js`,
`package.json`, `package-lock.json`, `wrangler.jsonc` (`pollinations-pricing-mcp`),
`deploy.json`.

Integration:
- `shared/registry/mcp.ts` — `PRICING_MCP` binding union + `pricing` server definition.
- `gen.pollinations.ai/wrangler.toml` — service binding in default, production, staging, test.
- `gen.pollinations.ai/worker-bindings.d.ts` — `PRICING_MCP: Fetcher`.
- `gen.pollinations.ai/test/mcp-proxy.test.ts` — expected catalog entry.
- `gen.pollinations.ai/src/docs/mcp.md` — server table row.
- `pollinations.ai/src/ui/play/model-abilities.tsx` — `pricing: OTHER_TOOLS` (the map is a
  `Record` over every server id, so the site build fails without it).

## Evidence (run in `/tmp/q19174/repo` on the final tree)

| Check | Command | Result |
| --- | --- | --- |
| Server tests | `cd apps/mcp/pricing && npm test` | **15/15 pass** (protocol legacy + modern list/call, auth 401, batch 400, config private, text/alias/preset/requests math, cached + reasoning, flat-rate + megapixel + variants + adjustments, embeddings/transcribe/token-image/free, error cases, input images, compare filters/limits/unknown, plan budget, catalog failure fallback, pure rounding) |
| Gen catalog/proxy tests | `cd gen.pollinations.ai && npx vitest run test/mcp-proxy.test.ts` | **95/95 pass** (includes the updated `GET /mcp` catalog) |
| Shared tests | `npx vitest run --config shared/vitest.config.ts` | **855/855 pass** |
| Site abilities test | `cd pollinations.ai && npx vitest run src/ui/play/model-abilities.test.ts` | **7/7 pass** |
| Gen typecheck | `cd gen.pollinations.ai && npx tsc --noEmit` | clean (exit 0) |
| Biome | `npx @biomejs/biome@2.5.15 check` on all new/changed JS/TS/JSON | "Checked 7 files. No fixes applied." |

Live catalog sanity (pure functions against `GET https://gen.pollinations.ai/models?reliability=all`,
682 models, from the VM):

- `gpt-5.4-nano` `text_short`: $0.00043125 (1,000 prompt × 0.00000015 + 300 completion × 0.0000009375).
- `z-image` (alias → `tongyi-mai/z-image-turbo`), one image: $0.004, flat rate.
- `qwen/qwen-image-2.1`, 2 MP: $0.04; variant `edit`, 2 MP: $0.073334.
- `compare_model_costs({type:"text", quest_credit:true, preset:"text_short"})`: cheapest rows include
  free community text models ($0) and `community/MarcosFRG/deepseek-v3.2` ($0.0000203).
- `plan_budget({budget_pollen:3, type:"image", quest_credit:true, megapixels:1})`: `z-image-turbo`
  750 calls, `flux.1-schnell` / `moss-image` 1,500, `flux.2-klein-4b` 600, cheapest flat free image $0.001 → 3,000.

## MCP tool call through the worker

The tests call all three tools over the MCP protocol (Streamable HTTP, legacy and modern era)
against the real `worker.fetch` with a mocked `fetch` for `/models`. Bearer auth is required
by the worker (`401` + `WWW-Authenticate`), JSON-RPC batches return `400`, and the caller
key is sent as `Authorization: Bearer …` to the keyed catalog request only.

## Upstream drift and rebase notes

Upstream `main` (2026-12-23) differs from fork main in all six modified files (other regions
only). All insertion anchors exist upstream, so a rebase should be clean:
- `shared/registry/mcp.ts`: upstream still lists the same 15 ids and has `id: "pollinations-code"` right after Research.
- `gen.pollinations.ai/wrangler.toml`: 3 `CALCULATORS_MCP` blocks upstream (dev, prod, staging? test uses another block; re-apply the 4 blocks with `git rebase`).
- `worker-bindings.d.ts`: `CALCULATORS_MCP: Fetcher;` still present.
- `gen.pollinations.ai/test/mcp-proxy.test.ts`: upstream catalog test still has 15 entries, `id: "pollinations-code"` present.
- `docs/mcp.md`: `| Research |` row still present.
- `model-abilities.tsx`: byte-identical upstream; `calculators: OTHER_TOOLS,` present.

No package version bump is needed: the new server is its own private package, and no
published package changed.

## Not verified / limits

- Not deployed to Cloudflare (no credentials here; `wrangler deploy --dry-run` not run
  because workerd binary postinstall is skipped with `--ignore-scripts`; `deploy.json`
  matches the other self-contained servers).
- Not exercised through real Gen (`/mcp/pricing`) or a real key; tests mock `/models`, the
  live-catalog checks call the real public catalog directly. Keyed-catalog behaviour (paid
  models hidden for Quest-only keys → `available_with_your_key: false`) is covered by the
  mock that mirrors Gen's documented filter.
- Prices are list-price estimates, not bills: provider-metered image/video models whose
  units are only known after generation are skipped with a reason; surcharges
  (`pricing_adjustments`) are listed, not added to the total; the `edit`/`long_context`
  variants are applied only when the caller names them.
- `type:"image"` filters on `category === "image"` and excludes `video` models (use
  `type:"video"` or `type:"all"`).
