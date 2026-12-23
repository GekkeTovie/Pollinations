/**
 * Types for Pollinations code agents: the argument that an `agent.ts` default
 * export receives when Pollinations runs it.
 *
 * ```ts
 * import type { AgentContext } from "@pollinations/sdk/agent";
 * import { stepCountIs } from "ai";
 *
 * export default async function agent({ model, respond, mcp }: AgentContext) {
 *     return respond({
 *         model: model("openai/gpt-5.4-nano"),
 *         instructions: "Answer the user, using tools when needed.",
 *         tools: await mcp.tools("pollinations"),
 *         stopWhen: stepCountIs(4),
 *     });
 * }
 * ```
 *
 * `AGENT_LIMITS` mirrors the production runtime in
 * `enter.pollinations.ai/src/services/code-agent-ai.ts`. The SDK test suite
 * reads that file and fails when these numbers and the runtime disagree.
 */
import type { LanguageModel, ToolLoopAgentSettings, ToolSet } from "ai";

/** Production limits enforced for every code agent request. */
export const AGENT_LIMITS = {
    /** `mcp.tools(server)` tool-loop calls allowed per request. */
    mcpToolCalls: 16,
    /** Steps in `respond()` when the agent does not set `stopWhen`. */
    defaultSteps: 8,
    /** Outgoing requests (model, MCP and `pollinations()`) allowed per request. */
    outgoingRequests: 64,
} as const;

/** Which AI SDK versions the production runtime bundles. */
export const AGENT_SDK_VERSIONS = {
    ai: "7.0.66",
    openaiCompatible: "3.0.30",
} as const;

/** JSON Schema of one MCP tool, as returned by `mcp.listTools(server)`. */
export type AgentMcpToolSchema = Record<string, unknown>;

export interface AgentMcpTool {
    name: string;
    description?: string;
    inputSchema: AgentMcpToolSchema;
}

/**
 * MCP helpers. Call `mcp(server, tool, arguments)` for one tool, or
 * `mcp.tools(server)` to get AI SDK tools with the sixteen-call limit.
 */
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

/** Create a language model that is already connected to Pollinations. */
export type AgentModel = (id: string) => LanguageModel;

/**
 * Run the AI SDK tool loop with Responses output. Defaults to
 * `AGENT_LIMITS.defaultSteps` steps; pass `stopWhen` to stop sooner.
 */
export type AgentRespond = (
    settings: ToolLoopAgentSettings<never, ToolSet>,
) => Promise<Response>;

/**
 * Fetch a Pollinations API path with the caller's permissions. Only URLs on
 * the Pollinations origin are accepted.
 */
export type AgentPollinations = (
    path: string | URL | Request,
    init?: RequestInit,
) => Promise<Response>;

/** Everything the default export of `agent.ts` receives. */
export interface AgentContext {
    /** The incoming Responses request. Headers carry only Content-Type. */
    request: Request;
    model: AgentModel;
    respond: AgentRespond;
    mcp: AgentMcp;
    pollinations: AgentPollinations;
}

/**
 * A code agent: the default export of `agent.ts`. It must return a `Response`.
 * Import only types from this module in `agent.ts`: the deploy bundler
 * resolves bare imports for `ai` and `@ai-sdk/openai-compatible` only.
 */
export type Agent = (context: AgentContext) => Response | Promise<Response>;
