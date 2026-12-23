// Records tool registrations from the hosted MCP servers without loading the
// MCP SDK or any server-only dependency. hooks.mjs redirects the SDK imports
// of `@modelcontextprotocol/server` and `@modelcontextprotocol/sdk` here.
import { z } from "zod";

export { z };

const servers = [];

/** Convert a tool's inputSchema to JSON Schema. Supports zod schemas and the old SDK's field shapes. */
export function jsonSchemaOf(schema) {
    if (!schema) return { type: "object", properties: {} };
    try {
        let target = schema;
        const isZod = Boolean(schema?._zod);
        if (
            !isZod &&
            typeof schema === "object" &&
            !Array.isArray(schema) &&
            typeof schema.type !== "string"
        ) {
            // Old SDK style: { field: z.string(), ... } without z.object().
            target = z.object(schema);
        }
        const out = z.toJSONSchema(target, {
            io: "input",
            unrepresentable: "any",
        });
        delete out.$schema;
        return out;
    } catch (error) {
        throw new Error(`Could not convert input schema: ${error}`);
    }
}

export class McpServer {
    constructor(info, options) {
        this.info = info;
        this.options = options;
        this.tools = [];
        servers.push(this);
    }
    registerTool(name, config = {}) {
        this.tools.push({
            name,
            description:
                typeof config.description === "string"
                    ? config.description
                    : typeof config.title === "string"
                      ? config.title
                      : "",
            inputSchema: jsonSchemaOf(config.inputSchema),
        });
    }
    registerPrompt() {}
    registerResource() {}
    tool() {}
    prompt() {}
    resource() {}
    async connect() {}
    async close() {}
    setRequestHandler() {}
    get server() {
        return this;
    }
}

/** Enough of the stateless MCP handler to answer `tools/list` with the recorded tools. */
export function createMcpHandler(factory) {
    return {
        async fetch(request) {
            const body = await request.json().catch(() => null);
            let server;
            try {
                server = await factory({});
            } catch (error) {
                return Response.json({ error: String(error) }, { status: 500 });
            }
            const tools = server?.tools ?? servers.at(-1)?.tools ?? [];
            if (body?.method === "tools/list") {
                return Response.json({
                    jsonrpc: "2.0",
                    id: body.id,
                    result: { tools },
                });
            }
            if (body?.method === "initialize") {
                return Response.json({
                    jsonrpc: "2.0",
                    id: body.id,
                    result: {
                        protocolVersion: "2025-06-18",
                        capabilities: { tools: {} },
                        serverInfo: server?.info ?? {
                            name: "recorder",
                            version: "0.0.0",
                        },
                    },
                });
            }
            return Response.json({
                jsonrpc: "2.0",
                id: body?.id ?? null,
                result: {},
            });
        },
    };
}

export async function readRequestBody(request) {
    return request.text();
}

/** Servers recorded since `mark` (index into the shared recorder list). */
export function serversSince(mark) {
    return servers.slice(mark);
}

export function recordedCount() {
    return servers.length;
}
