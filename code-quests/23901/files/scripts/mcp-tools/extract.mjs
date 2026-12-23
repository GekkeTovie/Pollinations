// Reads the public tool list of every hosted MCP server from the server's own
// definitions. Runs in plain Node with hooks.mjs preloaded (generate.mjs does
// that): the MCP SDK is redirected to recorder.mjs and app-only dependencies
// are stubbed, so no app's node_modules must be installed.
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { jsonSchemaOf, recordedCount, serversSince } from "./recorder.mjs";

const REPO = fileURLToPath(new URL("../../", import.meta.url));

function importRepo(relativePath) {
    return import(pathToFileURL(join(REPO, relativePath)).href);
}

const LIST_REQUEST = JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "tools/list",
});

function listRequest() {
    return new Request("https://mcp.internal/", {
        method: "POST",
        headers: {
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
            authorization: "Bearer public-catalog-snapshot",
        },
        body: LIST_REQUEST,
    });
}

async function readToolList(response) {
    const text = await response.text();
    let payload;
    try {
        payload = JSON.parse(text);
    } catch {
        throw new Error(
            `tools/list did not return JSON (HTTP ${response.status}): ${text.slice(0, 120)}`,
        );
    }
    const tools = payload?.result?.tools;
    if (!Array.isArray(tools)) {
        throw new Error(
            `tools/list returned no tool list (HTTP ${response.status}): ${text.slice(0, 160)}`,
        );
    }
    return tools;
}

/** Worker with a default `fetch` export (new McpServer per request). */
async function viaDefaultFetch(relativePath) {
    const mod = await importRepo(relativePath);
    if (typeof mod.default?.fetch !== "function") {
        throw new Error(`${relativePath} has no default fetch export`);
    }
    const response = await mod.default.fetch(listRequest(), {
        ENVIRONMENT: "test",
        LOADER: {},
    });
    return readToolList(response);
}

/** Worker built by `createWorker({ fetchImpl })`; discovery never reaches fetchImpl. */
async function viaCreateWorker(relativePath) {
    const mod = await importRepo(relativePath);
    if (typeof mod.createWorker !== "function") {
        throw new Error(`${relativePath} has no createWorker export`);
    }
    const worker = mod.createWorker({
        fetchImpl: async () =>
            new Response("{}", {
                status: 200,
                headers: { "content-type": "application/json" },
            }),
    });
    const response = await worker.fetch(listRequest(), { ENVIRONMENT: "test" });
    return readToolList(response);
}

const EXTRACTORS = {
    pollinations: async () => {
        const mod = await importRepo("packages/mcp/src/server.js");
        const server = mod.buildServer();
        return server.tools;
    },
    "ask-jev": () => viaDefaultFetch("apps/mcp/ask-jev/worker.js"),
    ffmpeg: () => viaCreateWorker("apps/mcp/ffmpeg/worker.js"),
    exa: () => viaCreateWorker("apps/mcp/exa/worker.js"),
    composio: async () => {
        const mod = await importRepo("apps/mcp/composio/router-tools.js");
        return mod.CONNECTORS_ROUTER_TOOLS;
    },
    computer: async () => {
        const mark = recordedCount();
        const mod = await importRepo("apps/mcp/computer/src/server.ts");
        const noop = async () => undefined;
        const workspace = {
            fs: new Proxy({}, { get: () => noop }),
            runtime: {
                exec: async () => ({
                    kill: noop,
                    result: async () => ({
                        exitCode: 0,
                        stdout: "",
                        stderr: "",
                    }),
                }),
            },
        };
        const server = mod.createComputerMcpServer(workspace, () => {});
        const recorded = serversSince(mark).at(-1);
        return recorded?.tools ?? server.tools ?? [];
    },
    machines: () => viaDefaultFetch("apps/mcp/machines/worker.js"),
    calculators: () => viaDefaultFetch("apps/mcp/calculators/worker.js"),
    network: () => viaDefaultFetch("apps/mcp/network/worker.js"),
    packages: () => viaDefaultFetch("apps/mcp/packages/worker.js"),
    news: () => viaDefaultFetch("apps/mcp/news/worker.js"),
    research: () => viaDefaultFetch("apps/mcp/research/worker.js"),
    "pollinations-code": () => viaDefaultFetch("apps/mcp/code-mode/worker.js"),
    repo: () => viaDefaultFetch("apps/mcp/repo/worker.js"),
    visuals: () => viaCreateWorker("apps/mcp/visuals/worker.js"),
};

/** Keep only the public contract fields and fail loudly on an unusable tool. */
function summarize(serverId, tool) {
    const name = typeof tool?.name === "string" ? tool.name.trim() : "";
    if (!name) throw new Error(`${serverId} registered a tool without a name`);
    const description =
        typeof tool.description === "string" ? tool.description.trim() : "";
    if (!description) {
        throw new Error(
            `${serverId}.${name} has no description for the catalog`,
        );
    }
    const inputSchema =
        tool.inputSchema && typeof tool.inputSchema === "object"
            ? tool.inputSchema
            : jsonSchemaOf(undefined);
    return { name, description, inputSchema };
}

/**
 * Extract tools for every server id, in the given order.
 * @param {readonly string[]} serverIds
 */
export async function extractServerTools(serverIds) {
    const catalog = {};
    for (const id of serverIds) {
        const extractor = EXTRACTORS[id];
        if (!extractor) {
            throw new Error(
                `No tool extractor for MCP server "${id}". Add one in scripts/mcp-tools/extract.mjs.`,
            );
        }
        const raw = await extractor();
        const tools = raw.map((tool) => summarize(id, tool));
        if (tools.length === 0) {
            throw new Error(`MCP server "${id}" reported no tools`);
        }
        const names = new Set();
        for (const tool of tools) {
            if (names.has(tool.name)) {
                throw new Error(
                    `MCP server "${id}" registered "${tool.name}" twice`,
                );
            }
            names.add(tool.name);
        }
        catalog[id] = tools;
    }
    return catalog;
}

export { EXTRACTORS };
