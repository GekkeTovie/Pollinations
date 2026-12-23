// Generate or check the public MCP tool catalog in
// shared/registry/mcp-tool-catalog.json.
//
//   node scripts/mcp-tools/generate.mjs           # write the catalog
//   node scripts/mcp-tools/generate.mjs --check   # exit 1 when it is stale
//
// The catalog is read from the servers' own tool definitions, so it cannot
// drift: the drift test runs --check on every PR.
import "./hooks.mjs";
import { readFileSync, writeFileSync } from "node:fs";
import { relative } from "node:path";
import { fileURLToPath } from "node:url";
import { MCP_SERVERS } from "../../shared/registry/mcp.ts";
import { extractServerTools } from "./extract.mjs";

const OUTPUT = fileURLToPath(
    new URL("../../shared/registry/mcp-tool-catalog.json", import.meta.url),
);

const serverIds = MCP_SERVERS.map((server) => server.id);
const catalog = await extractServerTools(serverIds);
const fresh = JSON.stringify(catalog, null, 4);
const check = process.argv.includes("--check");

if (check) {
    let current = null;
    try {
        current = JSON.parse(readFileSync(OUTPUT, "utf8"));
    } catch {
        current = null;
    }
    if (current === null || JSON.stringify(current, null, 4) !== fresh) {
        console.error(
            "shared/registry/mcp-tool-catalog.json is stale.\n" +
                "Run: node scripts/mcp-tools/generate.mjs\n" +
                "then commit the result.",
        );
        process.exit(1);
    }
    const counts = serverIds.map((id) => `${id}=${catalog[id].length}`);
    console.log(`MCP tool catalog is up to date (${counts.join(", ")}).`);
} else {
    writeFileSync(OUTPUT, `${fresh}\n`);
    const total = serverIds.reduce((sum, id) => sum + catalog[id].length, 0);
    console.log(
        `Wrote ${relative(process.cwd(), OUTPUT)}: ${total} tools across ${serverIds.length} servers.`,
    );
}
