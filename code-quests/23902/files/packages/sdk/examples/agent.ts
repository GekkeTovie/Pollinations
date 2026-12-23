// Example code agent that type-checks with the published contract.
// `@pollinations/cli agents run ./agent.ts "prompt"` runs this file locally.
// Import types only: a deployed agent file resolves `ai` (and
// `@ai-sdk/openai-compatible`) at run time, nothing else.
import type { AgentContext } from "@pollinations/sdk/agent";
import { stepCountIs } from "ai";

export default async function agent({ model, respond, mcp }: AgentContext) {
    return respond({
        model: model("openai/gpt-5.4-nano"),
        instructions:
            "You are a helpful Pollinations agent. Use the MCP tools when they help, and report their real results.",
        tools: await mcp.tools("pollinations"),
        stopWhen: stepCountIs(5),
    });
}
