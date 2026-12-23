// Public tool lists for the hosted MCP servers, generated from the servers'
// own definitions by scripts/mcp-tools/generate.mjs. Do not edit the JSON by
// hand; regenerate it instead. The drift test in mcp-tool-catalog.test.ts
// fails when the file no longer matches the servers.
import type { McpServerId } from "./mcp.ts";
import catalog from "./mcp-tool-catalog.json" with { type: "json" };

export interface McpToolSummary {
    name: string;
    description: string;
    inputSchema: Record<string, unknown>;
}

export const MCP_SERVER_TOOLS = catalog as Record<
    McpServerId,
    readonly McpToolSummary[]
>;
