/**
 * Local runner for Pollinations code agents (`agent.ts`).
 *
 * Runs the single self-contained agent file on this machine against the real
 * Pollinations API with the author's own key, with the same limits as the
 * production runtime (enter.pollinations.ai/src/services/code-agent-ai.ts):
 * 16 `mcp.tools` calls, 8 steps by default and 64 outgoing requests.
 *
 * The production runtime bundles `ai` 7.0.66 and `@ai-sdk/openai-compatible`
 * 3.0.30. This runner pins the same versions, so an agent behaves the same
 * locally as after deploy.
 */
import { readFile } from "node:fs/promises";
import * as nodeModule from "node:module";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import {
    generateText,
    jsonSchema,
    stepCountIs,
    streamText,
    type ToolLoopAgentSettings,
    type ToolSet,
    tool,
} from "ai";

/** Same numbers as the production runtime and `@pollinations/sdk/agent`. */
export const AGENT_LIMITS = {
    mcpToolCalls: 16,
    defaultSteps: 8,
    outgoingRequests: 64,
} as const;

/** Which AI SDK versions the production runtime bundles. */
export const AGENT_SDK_VERSIONS = {
    ai: "7.0.66",
    openaiCompatible: "3.0.30",
} as const;

export const DEFAULT_BASE_URL = "https://gen.pollinations.ai";

export type AgentMcpToolSchema = Record<string, unknown>;

export interface AgentMcpTool {
    name: string;
    description?: string;
    inputSchema: AgentMcpToolSchema;
}

export interface AgentMcp {
    (
        server: string,
        tool: string,
        args?: Record<string, unknown>,
        signal?: AbortSignal,
    ): Promise<unknown>;
    listTools(server: string): Promise<AgentMcpTool[]>;
    tools(server: string): Promise<ToolSet>;
}

export interface AgentContext {
    request: Request;
    model: (
        id: string,
    ) => ReturnType<ReturnType<typeof createOpenAICompatible>["languageModel"]>;
    respond: (
        settings: ToolLoopAgentSettings<never, ToolSet>,
    ) => Promise<Response>;
    mcp: AgentMcp;
    pollinations: (
        path: string | URL | Request,
        init?: RequestInit,
    ) => Promise<Response>;
}

export type Agent = (context: AgentContext) => Response | Promise<Response>;

export interface LocalAgentStats {
    outgoingRequests: number;
    mcpToolCalls: number;
}

const SDK_MODULES = new Set(["ai", "@ai-sdk/openai-compatible"]);

/** Remove TypeScript syntax the way deploy time does (Node 22.13+). */
export function stripAgentTypes(source: string, file: string): string {
    const strip = (
        nodeModule as {
            stripTypeScriptTypes?: (
                code: string,
                options?: { mode?: "strip" | "transform" },
            ) => string;
        }
    ).stripTypeScriptTypes;
    if (typeof strip !== "function") {
        throw new Error(
            `${file}: running a TypeScript agent locally needs Node.js 22.13 or newer. ` +
                "Upgrade Node, or pass a plain .js/.mjs agent file.",
        );
    }
    try {
        return strip(source, { mode: "transform" });
    } catch (error) {
        throw new Error(
            `${file}: could not strip TypeScript: ${error instanceof Error ? error.message : "unknown error"}`,
        );
    }
}

function bindingList(named: string, file: string): string {
    return named
        .split(",")
        .map((part) => part.trim())
        .filter(Boolean)
        .map((part) => {
            const match = part.match(
                /^([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/,
            );
            if (!match) {
                throw new Error(
                    `${file}: unsupported import binding "${part}".`,
                );
            }
            return match[2] ? `${match[1]}: ${match[2]}` : match[1];
        })
        .join(", ");
}

/**
 * Rewrite a self-contained agent file into an async function body that
 * receives the bundled AI SDK modules as `__AGENT_SDK`.
 */
export function buildAgentEvaluable(code: string, file: string): string {
    const imports: string[] = [];
    let body = code.replace(
        /import\s+([\s\S]*?)\s+from\s+["']([^"']+)["']\s*;?/g,
        (_match, rawClause: string, specifier: string) => {
            if (!SDK_MODULES.has(specifier)) {
                throw new Error(
                    `${file}: the local runner can only resolve imports from "ai" and ` +
                        `"@ai-sdk/openai-compatible" (found "${specifier}"). A code agent is one self-contained file.`,
                );
            }
            const clause = rawClause.trim();
            const module = `__AGENT_SDK[${JSON.stringify(specifier)}]`;
            const namespace = clause.match(/^\*\s+as\s+([A-Za-z_$][\w$]*)$/);
            if (namespace) {
                imports.push(`const ${namespace[1]} = ${module};`);
                return "";
            }
            const named = clause.match(/^\{([\s\S]*)\}$/);
            if (named) {
                imports.push(
                    `const { ${bindingList(named[1], file)} } = ${module};`,
                );
                return "";
            }
            const mixed = clause.match(
                /^([A-Za-z_$][\w$]*)\s*,\s*\{([\s\S]*)\}$/,
            );
            if (mixed) {
                imports.push(
                    `const ${mixed[1]} = ${module}.default ?? ${module};`,
                    `const { ${bindingList(mixed[2], file)} } = ${module};`,
                );
                return "";
            }
            if (/^[A-Za-z_$][\w$]*$/.test(clause)) {
                imports.push(
                    `const ${clause} = ${module}.default ?? ${module};`,
                );
                return "";
            }
            throw new Error(
                `${file}: unsupported import statement "${rawClause.trim()}".`,
            );
        },
    );
    if (/^\s*import\s+["']/m.test(body)) {
        throw new Error(
            `${file}: side-effect imports are not available in a code agent.`,
        );
    }
    body = body.replace(/^\s*export\s+default\s+/m, "return ");
    body = body.replace(
        /^(\s*)export\s+(?=(?:async\s+)?function\b|const\s|let\s|var\s|class\s)/gm,
        "$1",
    );
    if (/^\s*export\s+/m.test(body)) {
        throw new Error(
            `${file}: only a default export is supported in an agent file.`,
        );
    }
    return `"use strict";\n${imports.join("\n")}\n${body}`;
}

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor as new (
    parameter: string,
    body: string,
) => (sdk: Record<string, unknown>) => Promise<unknown>;

/** Read `agent.ts` (or a plain JS agent) and return its default export. */
export async function loadAgentFile(file: string): Promise<Agent> {
    const source = await readFile(file, "utf8");
    const code = /\.(?:ts|mts|cts)$/i.test(file)
        ? stripAgentTypes(source, file)
        : source;
    const evaluable = buildAgentEvaluable(code, file);
    const sdk = {
        ai: await import("ai"),
        "@ai-sdk/openai-compatible": await import("@ai-sdk/openai-compatible"),
    };
    const factory = new AsyncFunction("__AGENT_SDK", evaluable);
    const agent = await factory(sdk);
    if (typeof agent !== "function") {
        throw new Error(
            `${file}: an agent must export a default function that receives the agent context.`,
        );
    }
    return agent as Agent;
}

function jsonError(message: string): Response {
    return Response.json({ error: { message } }, { status: 500 });
}

async function readMcpResult(
    response: Response,
    id: string,
): Promise<Record<string, unknown>> {
    const text = await response.text();
    const messages = response.headers
        .get("content-type")
        ?.includes("text/event-stream")
        ? text
              .replace(/\r\n?/g, "\n")
              .split("\n\n")
              .map((event) =>
                  event
                      .split("\n")
                      .filter((line) => line.startsWith("data:"))
                      .map((line) => line.slice(5).trimStart())
                      .join("\n"),
              )
        : [text];
    for (const data of messages) {
        if (!data || data === "[DONE]") continue;
        const message = JSON.parse(data) as {
            id?: string;
            error?: { message?: string };
            result?: Record<string, unknown>;
        };
        if (message.id !== id) continue;
        if (message.error) {
            throw new Error(message.error.message || "MCP tool call failed");
        }
        if ("result" in message && message.result) return message.result;
    }
    throw new Error("MCP tool call returned no result");
}

function safeMcpModelOutput({ output }: { output: unknown }) {
    const result = output as {
        content?: { type?: string; text?: string }[];
        isError?: boolean;
    } | null;
    const parts = Array.isArray(result?.content)
        ? result.content.flatMap((part) => {
              if (part?.type === "text" && typeof part.text === "string") {
                  return [{ type: "text" as const, text: part.text }];
              }
              return [];
          })
        : [];
    if (parts.length === 0) {
        return {
            type: "text" as const,
            value: "Tool completed without text output.",
        };
    }
    return { type: "content" as const, value: parts };
}

interface ContextOptions {
    request: Request;
    baseUrl: string;
    apiKey: string;
    fetchImpl: typeof fetch;
    stats: LocalAgentStats;
    signal?: AbortSignal;
}

function createLocalAgentContext({
    request,
    baseUrl,
    apiKey,
    fetchImpl,
    stats,
    signal,
}: ContextOptions): AgentContext {
    const origin = new URL(baseUrl);
    const respondRequest = request.clone();
    const countAndFetch = async (
        input: RequestInfo | URL,
        init?: RequestInit,
    ): Promise<Response> => {
        const raw =
            typeof input === "string"
                ? input
                : input instanceof URL
                  ? input.href
                  : input.url;
        const url = new URL(raw, origin);
        if (url.origin !== origin.origin) {
            throw new Error(
                "pollinations() only accepts Pollinations API URLs",
            );
        }
        if (stats.outgoingRequests >= AGENT_LIMITS.outgoingRequests) {
            throw new Error(
                `Agent exceeded the maximum of ${AGENT_LIMITS.outgoingRequests} outgoing requests`,
            );
        }
        stats.outgoingRequests += 1;
        if (input instanceof Request) {
            const headers = new Headers(input.headers);
            const initHeaders = new Headers(init?.headers);
            for (const [name, value] of initHeaders) headers.set(name, value);
            if (!headers.has("authorization")) {
                headers.set("Authorization", `Bearer ${apiKey}`);
            }
            return fetchImpl(new Request(input, { ...init, headers }));
        }
        const headers = new Headers(init?.headers);
        if (!headers.has("authorization")) {
            headers.set("Authorization", `Bearer ${apiKey}`);
        }
        const combined = signal
            ? AbortSignal.any([
                  signal,
                  init?.signal ?? new AbortController().signal,
              ])
            : init?.signal;
        return fetchImpl(url, { ...init, headers, signal: combined });
    };
    const pollinations = (
        path: string | URL | Request,
        init: RequestInit = {},
    ): Promise<Response> => countAndFetch(path, init);

    const provider = createOpenAICompatible({
        name: "pollinations",
        apiKey,
        baseURL: `${baseUrl.replace(/\/+$/, "")}/v1`,
        fetch: countAndFetch as typeof fetch,
    });
    const model = (id: string) => provider.languageModel(id);

    const sendMcp = async (
        server: string,
        message: Record<string, unknown>,
        mcpSignal?: AbortSignal,
    ): Promise<Response> => {
        const response = await countAndFetch(
            `/mcp/${encodeURIComponent(server)}`,
            {
                method: "POST",
                headers: {
                    accept: "application/json, text/event-stream",
                    "content-type": "application/json",
                },
                body: JSON.stringify({ jsonrpc: "2.0", ...message }),
                signal: mcpSignal,
            },
        );
        if (!response.ok) {
            throw new Error(`MCP tool call failed (${response.status})`);
        }
        return response;
    };
    const requestMcp = async (
        server: string,
        method: string,
        params: Record<string, unknown> = {},
        mcpSignal?: AbortSignal,
    ): Promise<Record<string, unknown>> => {
        if (typeof server !== "string") {
            throw new Error("MCP requires a server name");
        }
        const id = crypto.randomUUID();
        const response = await sendMcp(
            server,
            { id, method, params },
            mcpSignal,
        );
        return readMcpResult(response, id);
    };
    const mcp = (async (
        server: string,
        toolName: string,
        args: Record<string, unknown> = {},
        mcpSignal?: AbortSignal,
    ) => {
        if (typeof server !== "string" || typeof toolName !== "string") {
            throw new Error("mcp() requires a server and tool name");
        }
        return requestMcp(
            server,
            "tools/call",
            { name: toolName, arguments: args },
            mcpSignal,
        );
    }) as AgentMcp;
    mcp.listTools = async (server) => {
        const result = await requestMcp(server, "tools/list");
        return Array.isArray(result.tools)
            ? (result.tools as AgentMcpTool[])
            : [];
    };
    mcp.tools = async (server) => {
        const tools: ToolSet = {};
        for (const definition of await mcp.listTools(server)) {
            tools[`mcp__${server}__${definition.name}`] = tool({
                description: definition.description,
                inputSchema: jsonSchema<Record<string, unknown>>(
                    definition.inputSchema,
                ),
                toModelOutput: safeMcpModelOutput,
                execute: (input, { abortSignal }) => {
                    if (stats.mcpToolCalls >= AGENT_LIMITS.mcpToolCalls) {
                        throw new Error(
                            `Agent exceeded the maximum of ${AGENT_LIMITS.mcpToolCalls} tool calls`,
                        );
                    }
                    stats.mcpToolCalls += 1;
                    return mcp(server, definition.name, input, abortSignal);
                },
            });
        }
        return tools;
    };

    const readBody = async (): Promise<Record<string, unknown>> => {
        try {
            const parsed: unknown = await respondRequest.clone().json();
            return parsed && typeof parsed === "object"
                ? (parsed as Record<string, unknown>)
                : {};
        } catch {
            return {};
        }
    };
    const promptFromBody = (body: Record<string, unknown>): string => {
        if (typeof body.input === "string") return body.input;
        if (Array.isArray(body.input)) {
            return body.input
                .map((part) => {
                    if (typeof part === "string") return part;
                    if (part && typeof part === "object") {
                        const record = part as Record<string, unknown>;
                        if (typeof record.text === "string") return record.text;
                        if (Array.isArray(record.content)) {
                            return promptFromBody({ input: record.content });
                        }
                    }
                    return "";
                })
                .filter(Boolean)
                .join("\n");
        }
        return "";
    };
    const respond = async (
        settings: ToolLoopAgentSettings<never, ToolSet>,
    ): Promise<Response> => {
        const body = await readBody();
        const options: Record<string, unknown> = {
            maxRetries: 0,
            ...(settings as Record<string, unknown>),
        };
        if (options.stopWhen === undefined) {
            options.stopWhen = stepCountIs(AGENT_LIMITS.defaultSteps);
        }
        if (!options.prompt && !options.messages) {
            options.prompt = promptFromBody(body);
        }
        const responseId = `resp_local_${crypto.randomUUID().slice(0, 8)}`;
        if (body.stream === true || options.stream === true) {
            delete options.stream;
            const result = streamText(
                options as Parameters<typeof streamText>[0],
            );
            const encoder = new TextEncoder();
            const stream = new ReadableStream<Uint8Array>({
                async start(controller) {
                    const send = (payload: unknown) =>
                        controller.enqueue(
                            encoder.encode(
                                `data: ${JSON.stringify(payload)}\n\n`,
                            ),
                        );
                    try {
                        for await (const delta of result.textStream) {
                            send({
                                type: "response.output_text.delta",
                                delta,
                            });
                        }
                        const text = await result.text;
                        const usage = await result.usage;
                        send({
                            type: "response.completed",
                            response: {
                                id: responseId,
                                object: "response",
                                status: "completed",
                                output_text: text,
                                text,
                                usage: {
                                    input_tokens: usage.inputTokens ?? 0,
                                    output_tokens: usage.outputTokens ?? 0,
                                    total_tokens: usage.totalTokens ?? 0,
                                },
                            },
                        });
                        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
                    } catch (error) {
                        send({
                            type: "response.failed",
                            error: {
                                message:
                                    error instanceof Error
                                        ? error.message
                                        : "Agent run failed",
                            },
                        });
                    } finally {
                        controller.close();
                    }
                },
            });
            return new Response(stream, {
                headers: {
                    "Content-Type": "text/event-stream; charset=utf-8",
                    "Cache-Control": "no-cache",
                },
            });
        }
        const result = await generateText(
            options as Parameters<typeof generateText>[0],
        );
        const usage = result.usage;
        return Response.json({
            id: responseId,
            object: "response",
            status: "completed",
            output: [
                {
                    type: "message",
                    role: "assistant",
                    content: [{ type: "output_text", text: result.text }],
                },
            ],
            output_text: result.text,
            text: result.text,
            steps: result.steps.length,
            usage: {
                input_tokens: usage.inputTokens ?? 0,
                output_tokens: usage.outputTokens ?? 0,
                total_tokens: usage.totalTokens ?? 0,
            },
        });
    };

    return {
        request,
        model,
        respond,
        mcp,
        pollinations,
    };
}

export interface RunLocalAgentOptions {
    /** Path to `agent.ts`, `agent.mts` or a plain `.js`/`.mjs` agent. */
    file: string;
    prompt: string;
    /** The author's own Pollinations key. */
    apiKey: string;
    baseUrl?: string;
    /** Ask the agent for a streamed (SSE) response. */
    stream?: boolean;
    fetchImpl?: typeof fetch;
    signal?: AbortSignal;
}

export interface RunLocalAgentResult {
    text: string;
    response: Response;
    payload: unknown | null;
    stats: LocalAgentStats;
}

function sseText(raw: string): string {
    let text = "";
    for (const event of raw.replace(/\r\n?/g, "\n").split("\n\n")) {
        for (const line of event.split("\n")) {
            if (!line.startsWith("data:")) continue;
            const data = line.slice(5).trim();
            if (!data || data === "[DONE]") continue;
            try {
                const parsed = JSON.parse(data) as Record<string, unknown>;
                if (typeof parsed.delta === "string") text += parsed.delta;
            } catch {
                // Ignore keep-alive or unknown events.
            }
        }
    }
    return text.trim();
}

/**
 * Run an agent file once against Pollinations with the production limits.
 * Throws when the agent breaks the contract or a limit, so tests can assert it.
 */
export async function runLocalAgent({
    file,
    prompt,
    apiKey,
    baseUrl = DEFAULT_BASE_URL,
    stream = false,
    fetchImpl = fetch,
    signal,
}: RunLocalAgentOptions): Promise<RunLocalAgentResult> {
    if (!apiKey) throw new Error("A Pollinations API key is required.");
    const cleanedBase = baseUrl.replace(/\/+$/, "");
    if (!URL.canParse(cleanedBase)) {
        throw new Error(`Invalid Pollinations base URL: ${baseUrl}`);
    }
    const agent = await loadAgentFile(file);
    const bodyText = JSON.stringify({
        model: "local",
        input: prompt,
        store: false,
        stream,
    });
    const request = new Request(`${cleanedBase}/v1/responses`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: bodyText,
        signal,
    });
    const stats: LocalAgentStats = { outgoingRequests: 0, mcpToolCalls: 0 };
    const context = createLocalAgentContext({
        request: request.clone(),
        baseUrl: cleanedBase,
        apiKey,
        fetchImpl,
        stats,
        signal,
    });
    const response = await agent(context);
    if (!(response instanceof Response)) {
        throw new Error("Code agent must return a Response");
    }
    const contentType = response.headers.get("content-type") ?? "";
    if (contentType.includes("text/event-stream")) {
        const text = sseText(await response.clone().text());
        return { text, response, payload: null, stats };
    }
    const raw = await response.clone().text();
    let payload: unknown = null;
    let text = raw;
    try {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        payload = parsed;
        if (typeof parsed.output_text === "string") {
            text = parsed.output_text;
        } else if (typeof parsed.text === "string") {
            text = parsed.text;
        } else if (typeof parsed.error === "object" && parsed.error) {
            const message = (parsed.error as Record<string, unknown>).message;
            if (typeof message === "string") {
                throw new Error(message);
            }
        }
    } catch (error) {
        if (error instanceof Error && !(error instanceof SyntaxError)) {
            throw error;
        }
    }
    return { text, response, payload, stats };
}

export { jsonError };
