import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { agentsCommand } from "../commands/agents.js";
import {
    AGENT_LIMITS,
    AGENT_SDK_VERSIONS,
    buildAgentEvaluable,
    runLocalAgent,
    stripAgentTypes,
} from "./agent-local.js";

const repoRoot = fileURLToPath(new URL("../../../../", import.meta.url));
const read = (path: string) => readFileSync(join(repoRoot, path), "utf8");

const dirs: string[] = [];
function agentFile(name: string, source: string): string {
    const dir = mkdtempSync(join(tmpdir(), "polli-agent-run-"));
    dirs.push(dir);
    const file = join(dir, name);
    writeFileSync(file, source);
    return file;
}
afterEach(() => {
    for (const dir of dirs.splice(0)) {
        rmSync(dir, { recursive: true, force: true });
    }
});

function completion(content: string): Response {
    return Response.json({
        id: "chatcmpl-1",
        object: "chat.completion",
        created: 1,
        model: "openai/gpt-5.4-nano",
        choices: [
            {
                index: 0,
                message: { role: "assistant", content },
                finish_reason: "stop",
            },
        ],
        usage: { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 },
    });
}

function toolCompletion(name: string, args: unknown): Response {
    return Response.json({
        id: "chatcmpl-tool",
        object: "chat.completion",
        created: 1,
        model: "openai/gpt-5.4-nano",
        choices: [
            {
                index: 0,
                message: {
                    role: "assistant",
                    content: null,
                    tool_calls: [
                        {
                            id: `call_${crypto.randomUUID().slice(0, 8)}`,
                            type: "function",
                            function: { name, arguments: JSON.stringify(args) },
                        },
                    ],
                },
                finish_reason: "tool_calls",
            },
        ],
        usage: { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 },
    });
}

type Recorded = {
    url: string;
    method: string;
    authorization: string | null;
    body: string;
};

function mockServer(handler: (request: Recorded) => Response): {
    fetchImpl: typeof fetch;
    requests: Recorded[];
} {
    const requests: Recorded[] = [];
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
            typeof input === "string"
                ? input
                : input instanceof URL
                  ? input.href
                  : input.url;
        const headers = new Headers(
            init?.headers ??
                (input instanceof Request ? input.headers : undefined),
        );
        const body =
            typeof init?.body === "string"
                ? init.body
                : input instanceof Request
                  ? await input.clone().text()
                  : "";
        const request: Recorded = {
            url,
            method:
                init?.method ??
                (input instanceof Request ? input.method : "GET"),
            authorization: headers.get("authorization"),
            body,
        };
        requests.push(request);
        return handler(request);
    }) as typeof fetch;
    return { fetchImpl, requests };
}

function mcpHandler(request: Recorded): Response | null {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/mcp/")) return null;
    const message = JSON.parse(request.body) as {
        id?: string;
        method?: string;
        params?: Record<string, unknown>;
    };
    if (message.method === "tools/list") {
        return Response.json({
            jsonrpc: "2.0",
            id: message.id,
            result: {
                tools: [
                    {
                        name: "add",
                        description: "Add two numbers",
                        inputSchema: {
                            type: "object",
                            properties: {
                                a: { type: "number" },
                                b: { type: "number" },
                            },
                            required: ["a", "b"],
                        },
                    },
                ],
            },
        });
    }
    if (message.method === "tools/call") {
        return Response.json({
            jsonrpc: "2.0",
            id: message.id,
            result: { content: [{ type: "text", text: "42" }] },
        });
    }
    return Response.json({
        jsonrpc: "2.0",
        id: message.id,
        error: { message: "unknown method" },
    });
}

describe("agent contract drift checks", () => {
    // Production runtime is the source of truth for limits and SDK pins.
    const runtimeAi = read(
        "enter.pollinations.ai/src/services/code-agent-ai.ts",
    );
    const sdkAgent = read("packages/sdk/src/agent.ts");
    const guide = read("BUILD_YOUR_OWN_AGENT.md");
    const pkg = JSON.parse(read("packages/polli-cli/package.json")) as {
        dependencies: Record<string, string>;
    };

    it("keeps the CLI limits equal to the runtime and the SDK", () => {
        expect(runtimeAi).toMatch(/mcp_call \?\? 0\) >= 16/);
        expect(runtimeAi).toContain("maximum of 16 tool calls");
        expect(runtimeAi).toContain("stepCountIs(8)");
        expect(AGENT_LIMITS).toEqual({
            mcpToolCalls: 16,
            defaultSteps: 8,
            outgoingRequests: 64,
        });
        expect(sdkAgent).toContain("mcpToolCalls: 16");
        expect(sdkAgent).toContain("defaultSteps: 8");
        expect(sdkAgent).toContain("outgoingRequests: 64");
    });

    it("pins the AI SDK versions the production runtime bundles", () => {
        expect(guide).toContain(`\`ai\` version \`${AGENT_SDK_VERSIONS.ai}\``);
        expect(guide).toContain(
            `\`@ai-sdk/openai-compatible\` version \`${AGENT_SDK_VERSIONS.openaiCompatible}\``,
        );
        expect(pkg.dependencies.ai).toBe(AGENT_SDK_VERSIONS.ai);
        expect(pkg.dependencies["@ai-sdk/openai-compatible"]).toBe(
            AGENT_SDK_VERSIONS.openaiCompatible,
        );
    });
});

describe("agent file loading", () => {
    it("strips types and rewrites AI SDK imports", () => {
        const stripped = stripAgentTypes(
            'import { stepCountIs, type ToolSet } from "ai";\nconst n: number = 1;\nexport default async function agent({ respond }: any) { return respond({ n }); }',
            "agent.ts",
        );
        const evaluable = buildAgentEvaluable(stripped, "agent.ts");
        expect(evaluable).toContain(
            'const { stepCountIs } = __AGENT_SDK["ai"];',
        );
        expect(evaluable).toContain("return async function agent");
        expect(evaluable).not.toContain("import ");
    });

    it("rejects imports the runtime cannot resolve", () => {
        expect(() =>
            buildAgentEvaluable(
                'import { z } from "zod";\nexport default async () => new Response("x");',
                "agent.ts",
            ),
        ).toThrow(/can only resolve imports from "ai"/);
    });

    it("rejects files without a default function export", async () => {
        const file = agentFile("agent.ts", "export const value: number = 1;");
        await expect(
            runLocalAgent({ file, prompt: "hi", apiKey: "sk_test" }),
        ).rejects.toThrow(/could not strip TypeScript|default function/);
    });
});

describe("runLocalAgent", () => {
    it("runs a TypeScript agent that calls respond and forwards the author's key", async () => {
        const file = agentFile(
            "agent.ts",
            `import { stepCountIs } from "ai";

type Ctx = { model: (id: string) => any; respond: (settings: any) => Promise<Response> };

export default async function agent({ model, respond }: Ctx) {
    return respond({
        model: model("openai/gpt-5.4-nano"),
        instructions: "Answer in one short line.",
        stopWhen: stepCountIs(2),
    });
}`,
        );
        const { fetchImpl, requests } = mockServer((request) => {
            expect(request.url).toBe(
                "https://gen.pollinations.ai/v1/chat/completions",
            );
            expect(request.authorization).toBe("Bearer sk_test");
            const body = JSON.parse(request.body) as {
                messages: { role: string; content: unknown }[];
                max_tokens?: number;
            };
            expect(body.messages[0]).toEqual({
                role: "system",
                content: "Answer in one short line.",
            });
            expect(JSON.stringify(body.messages).toLowerCase()).toContain(
                "harbour bells",
            );
            return completion("Harbour bells at noon.");
        });

        const result = await runLocalAgent({
            file,
            prompt: "When do the harbour bells ring?",
            apiKey: "sk_test",
            fetchImpl,
        });

        expect(result.text).toBe("Harbour bells at noon.");
        expect(result.stats).toEqual({ outgoingRequests: 1, mcpToolCalls: 0 });
        expect((result.payload as { steps: number }).steps).toBe(1);
        expect(requests).toHaveLength(1);
    });

    it("defaults to eight steps for a tool loop", async () => {
        const file = agentFile(
            "agent.ts",
            `export default async function agent({ model, respond, mcp }: any) {
    return respond({
        model: model("openai/gpt-5.4-nano"),
        instructions: "Use the adder.",
        tools: await mcp.tools("calc"),
    });
}`,
        );
        const { fetchImpl, requests } = mockServer((request) => {
            const mcp = mcpHandler(request);
            if (mcp) return mcp;
            return toolCompletion("mcp__calc__add", { a: 1, b: 2 });
        });

        const result = await runLocalAgent({
            file,
            prompt: "Add one and two.",
            apiKey: "sk_test",
            fetchImpl,
        });

        const chatCalls = requests.filter((r) =>
            r.url.endsWith("/v1/chat/completions"),
        );
        const toolCalls = requests.filter((r) => {
            if (!r.url.includes("/mcp/calc")) return false;
            return (
                (JSON.parse(r.body) as { method?: string }).method ===
                "tools/call"
            );
        });
        expect(chatCalls).toHaveLength(8);
        expect(toolCalls).toHaveLength(8);
        expect(result.stats.mcpToolCalls).toBe(8);
        expect(result.stats.outgoingRequests).toBe(1 + 8 + 8);
        expect(result.text).toBe("");
    });

    it("stops mcp.tools calls at sixteen even when the agent asks for more steps", async () => {
        const file = agentFile(
            "agent.ts",
            `import { stepCountIs } from "ai";
export default async function agent({ model, respond, mcp }: any) {
    return respond({
        model: model("openai/gpt-5.4-nano"),
        instructions: "Use the adder.",
        tools: await mcp.tools("calc"),
        stopWhen: stepCountIs(20),
    });
}`,
        );
        const { fetchImpl, requests } = mockServer((request) => {
            const mcp = mcpHandler(request);
            if (mcp) return mcp;
            return toolCompletion("mcp__calc__add", { a: 1, b: 2 });
        });

        const result = await runLocalAgent({
            file,
            prompt: "Keep adding.",
            apiKey: "sk_test",
            fetchImpl,
        });

        const toolCalls = requests.filter((r) => {
            if (!r.url.includes("/mcp/calc")) return false;
            return (
                (JSON.parse(r.body) as { method?: string }).method ===
                "tools/call"
            );
        });
        const chatCalls = requests.filter((r) =>
            r.url.endsWith("/v1/chat/completions"),
        );
        expect(toolCalls).toHaveLength(AGENT_LIMITS.mcpToolCalls);
        expect(result.stats.mcpToolCalls).toBe(16);
        expect(chatCalls.length).toBeLessThanOrEqual(20);
        expect(result.stats.outgoingRequests).toBe(1 + chatCalls.length + 16);
    });

    it("rejects the 65th outgoing request", async () => {
        const file = agentFile(
            "agent.ts",
            `export default async function agent({ request, pollinations }: any) {
    const body = await request.json();
    let ok = 0;
    let error = "";
    for (let i = 0; i < body.input.length; i += 1) {
        try {
            const response = await pollinations("/v1/models");
            if (response.ok) ok += 1;
        } catch (caught) {
            error = caught instanceof Error ? caught.message : String(caught);
            break;
        }
    }
    return Response.json({ ok, error });
}`,
        );
        const { fetchImpl, requests } = mockServer(() =>
            Response.json({ data: [] }),
        );

        const result = await runLocalAgent({
            file,
            prompt: "x".repeat(65),
            apiKey: "sk_test",
            fetchImpl,
        });

        const payload = result.payload as { ok: number; error: string };
        expect(payload.ok).toBe(64);
        expect(payload.error).toContain("maximum of 64 outgoing requests");
        expect(requests).toHaveLength(64);
        expect(result.stats.outgoingRequests).toBe(64);
        expect(requests[0]?.url).toBe("https://gen.pollinations.ai/v1/models");
        expect(requests[0]?.authorization).toBe("Bearer sk_test");
    });

    it("refuses URLs outside the Pollinations origin", async () => {
        const file = agentFile(
            "agent.ts",
            `export default async function agent({ pollinations }: any) {
    try {
        await pollinations("https://example.com/steal");
        return Response.json({ blocked: false });
    } catch (caught) {
        return Response.json({ blocked: true, message: (caught as Error).message });
    }
}`,
        );
        const { fetchImpl, requests } = mockServer(() =>
            Response.json({ error: "should not be called" }),
        );
        const result = await runLocalAgent({
            file,
            prompt: "go",
            apiKey: "sk_test",
            fetchImpl,
        });
        const payload = result.payload as { blocked: boolean; message: string };
        expect(payload.blocked).toBe(true);
        expect(payload.message).toContain(
            "pollinations() only accepts Pollinations API URLs",
        );
        expect(requests).toHaveLength(0);
    });

    it("supports mcp.listTools, direct mcp calls and SSE MCP replies", async () => {
        const file = agentFile(
            "agent.ts",
            `export default async function agent({ mcp }: any) {
    const tools = await mcp.listTools("calc");
    const result = await mcp("calc", "add", { a: 40, b: 2 });
    return Response.json({ tools: tools.map((tool: any) => tool.name), result });
}`,
        );
        const { fetchImpl, requests } = mockServer((request) => {
            const message = JSON.parse(request.body) as {
                id: string;
                method: string;
            };
            if (message.method === "tools/list") {
                const payload = JSON.stringify({
                    jsonrpc: "2.0",
                    id: message.id,
                    result: { tools: [{ name: "add", inputSchema: {} }] },
                });
                return new Response(`event: message\ndata: ${payload}\n\n`, {
                    headers: { "Content-Type": "text/event-stream" },
                });
            }
            return Response.json({
                jsonrpc: "2.0",
                id: message.id,
                result: { content: [{ type: "text", text: "42" }] },
            });
        });
        const result = await runLocalAgent({
            file,
            prompt: "go",
            apiKey: "sk_test",
            fetchImpl,
        });
        expect(result.payload).toEqual({
            tools: ["add"],
            result: { content: [{ type: "text", text: "42" }] },
        });
        expect(requests).toHaveLength(2);
        expect(requests[0]?.url).toBe("https://gen.pollinations.ai/mcp/calc");
        expect(requests[0]?.authorization).toBe("Bearer sk_test");
    });

    it("streams SSE when asked", async () => {
        const file = agentFile(
            "agent.ts",
            `export default async function agent({ model, respond }: any) {
    return respond({
        model: model("openai/gpt-5.4-nano"),
        instructions: "Say hi.",
    });
}`,
        );
        const { fetchImpl, requests } = mockServer((request) => {
            expect(
                (JSON.parse(request.body) as { stream?: boolean }).stream,
            ).toBe(true);
            const chunk = (delta: Record<string, unknown>, finish?: string) =>
                `data: ${JSON.stringify({
                    id: "chatcmpl-stream",
                    object: "chat.completion.chunk",
                    created: 1,
                    model: "openai/gpt-5.4-nano",
                    choices: [
                        { index: 0, delta, finish_reason: finish ?? null },
                    ],
                })}\n\n`;
            const body =
                chunk({
                    role: "assistant",
                    content: "Hello from the stream.",
                }) +
                chunk({}, "stop") +
                "data: [DONE]\n\n";
            return new Response(body, {
                headers: { "Content-Type": "text/event-stream" },
            });
        });
        const result = await runLocalAgent({
            file,
            prompt: "hi",
            apiKey: "sk_test",
            stream: true,
            fetchImpl,
        });
        expect(requests).toHaveLength(1);
        expect(result.response.headers.get("content-type")).toContain(
            "text/event-stream",
        );
        expect(result.text).toBe("Hello from the stream.");
    });

    it("registers `polli agents run`", () => {
        const run = agentsCommand.commands.find(
            (command) => command.name() === "run",
        );
        expect(run).toBeDefined();
        expect(run?.registeredArguments.map((arg) => arg.name())).toEqual([
            "file",
            "prompt",
        ]);
    });
});
