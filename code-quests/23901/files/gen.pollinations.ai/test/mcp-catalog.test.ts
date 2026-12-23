import {
    createExecutionContext,
    waitOnExecutionContext,
} from "cloudflare:test";
import { MCP_SERVERS } from "@shared/registry/mcp.ts";
import { MCP_SERVER_TOOLS } from "@shared/registry/mcp-tool-catalog.ts";
import { describe, expect, it } from "vitest";
import worker from "../src/index.ts";

const ORIGIN = "https://gen.pollinations.ai";

async function fetchWorker(path: string, init: RequestInit = {}) {
    const ctx = createExecutionContext();
    const response = await worker.fetch(
        new Request(`${ORIGIN}${path}`, init),
        { ENVIRONMENT: "test" } as CloudflareBindings,
        ctx,
    );
    await waitOnExecutionContext(ctx);
    return response;
}

interface CatalogTool {
    name: string;
    description: string;
    inputSchema: {
        type?: string;
        properties?: Record<string, unknown>;
    };
}

interface CatalogEntry {
    id: string;
    name: string;
    description: string;
    url: string;
    pricing: { description?: string; rates: unknown[] };
    tools: CatalogTool[];
}

async function getCatalog(): Promise<CatalogEntry[]> {
    const res = await fetchWorker("/mcp");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: CatalogEntry[] };
    return body.data;
}

describe("GET /mcp public catalog with tool lists", () => {
    it("lists every hosted server the servers' tools without a key", async () => {
        const res = await fetchWorker("/mcp");
        expect(res.status).toBe(200);
        expect(res.headers.get("Cache-Control")).toBe("public, max-age=3600");

        const catalog = ((await res.json()) as { data: CatalogEntry[] }).data;
        expect(catalog.map((entry) => entry.id)).toEqual(
            MCP_SERVERS.map((server) => server.id),
        );

        for (const entry of catalog) {
            expect(Array.isArray(entry.tools), `${entry.id} has tools`).toBe(
                true,
            );
            expect(
                entry.tools.length,
                `${entry.id} tool count`,
            ).toBeGreaterThan(0);
            const names = new Set<string>();
            for (const tool of entry.tools) {
                expect(typeof tool.name).toBe("string");
                expect(tool.name.length).toBeGreaterThan(0);
                expect(typeof tool.description).toBe("string");
                expect(tool.description.trim().length).toBeGreaterThan(0);
                // Tools without arguments still send an empty object schema.
                expect(tool.inputSchema?.type, `${entry.id}.${tool.name}`).toBe(
                    "object",
                );
                expect(
                    typeof tool.inputSchema?.properties,
                    `${entry.id}.${tool.name} properties`,
                ).toBe("object");
                expect(names.has(tool.name)).toBe(false);
                names.add(tool.name);
            }
        }
    });

    it("serves the same tool lists as the generated catalog", async () => {
        const catalog = await getCatalog();
        for (const entry of catalog) {
            expect(entry.tools).toEqual(
                MCP_SERVER_TOOLS[entry.id as keyof typeof MCP_SERVER_TOOLS],
            );
        }
        const byId = new Map(catalog.map((entry) => [entry.id, entry]));
        // Spot checks across servers, including the two that need a session.
        expect(byId.get("exa")?.tools.map((tool) => tool.name)).toContain(
            "web_search_exa",
        );
        expect(
            byId.get("calculators")?.tools.map((tool) => tool.name).length,
        ).toBeGreaterThan(30);
        expect(byId.get("composio")?.tools.map((tool) => tool.name)).toContain(
            "COMPOSIO_MULTI_EXECUTE_TOOL",
        );
        expect(byId.get("computer")?.tools.map((tool) => tool.name)).toEqual([
            "bash",
            "javascript",
        ]);
        const exaSearch = byId
            .get("exa")
            ?.tools.find((tool) => tool.name === "web_search_exa");
        expect(Object.keys(exaSearch?.inputSchema.properties ?? {})).toContain(
            "query",
        );
    });

    it("still requires a key to list or call tools on /mcp/:serverId", async () => {
        for (const method of ["GET", "POST"]) {
            const res = await fetchWorker("/mcp/exa", {
                method,
                headers: { "Content-Type": "application/json" },
                body:
                    method === "POST"
                        ? JSON.stringify({
                              jsonrpc: "2.0",
                              id: 1,
                              method: "tools/list",
                          })
                        : undefined,
            });
            expect(res.status, `${method} /mcp/exa without a key`).toBe(401);
        }
    });
});
