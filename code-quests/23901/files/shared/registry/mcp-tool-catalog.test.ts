import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { MCP_SERVERS } from "./mcp.ts";
import { MCP_SERVER_TOOLS } from "./mcp-tool-catalog.ts";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));

describe("MCP public tool catalog", () => {
    it("is up to date with every server's own tool definitions", () => {
        // Regenerates from packages/mcp and apps/mcp and compares with the
        // committed snapshot. Fails with instructions when a server changed a
        // tool and nobody ran `npm run mcp-tools:generate`.
        let output = "";
        try {
            output = execFileSync(
                process.execPath,
                ["scripts/mcp-tools/generate.mjs", "--check"],
                { cwd: repoRoot, encoding: "utf8", stdio: "pipe" },
            );
        } catch (error) {
            const failure = error as {
                stdout?: string;
                stderr?: string;
                message?: string;
            };
            throw new Error(
                `MCP tool catalog is stale.\n${failure.stdout ?? ""}${failure.stderr ?? ""}${failure.message ?? ""}`,
            );
        }
        expect(output).toContain("up to date");
    });

    it("covers every hosted server with valid, unique tools", () => {
        const ids = MCP_SERVERS.map((server) => server.id);
        expect(Object.keys(MCP_SERVER_TOOLS)).toEqual(ids);
        for (const id of ids) {
            const tools = MCP_SERVER_TOOLS[id as keyof typeof MCP_SERVER_TOOLS];
            expect(tools.length, `${id} has tools`).toBeGreaterThan(0);
            const names = new Set<string>();
            for (const tool of tools) {
                expect(tool.name, `${id} tool name`).toMatch(/^[\w.:-]+$/);
                expect(
                    tool.description.trim().length,
                    `${id}.${tool.name}`,
                ).toBeGreaterThan(0);
                expect(tool.inputSchema.type, `${id}.${tool.name}`).toBe(
                    "object",
                );
                expect(
                    typeof tool.inputSchema.properties,
                    `${id}.${tool.name} properties`,
                ).toBe("object");
                expect(names.has(tool.name)).toBe(false);
                names.add(tool.name);
            }
        }
    });

    it("includes tools that need a user session", () => {
        // Connectors (Composio) and Computer cannot answer tools/list without
        // a caller, so their tools come from their own definitions instead.
        expect(MCP_SERVER_TOOLS.composio.map(({ name }) => name)).toEqual([
            "COMPOSIO_SEARCH_TOOLS",
            "COMPOSIO_GET_TOOL_SCHEMAS",
            "COMPOSIO_MANAGE_CONNECTIONS",
            "COMPOSIO_MULTI_EXECUTE_TOOL",
        ]);
        expect(MCP_SERVER_TOOLS.computer.map(({ name }) => name)).toEqual([
            "bash",
            "javascript",
        ]);
    });
});
