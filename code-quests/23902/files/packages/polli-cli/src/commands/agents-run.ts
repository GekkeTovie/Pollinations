import { Command } from "commander";
import { AGENT_LIMITS, runLocalAgent } from "../lib/agent-local.js";
import { requireKey } from "../lib/api.js";
import { BASE_URL } from "../lib/config.js";
import {
    ExitSignal,
    getOutputMode,
    printError,
    printInfo,
    printResult,
} from "../lib/output.js";

export const run = new Command("run")
    .description(
        "Run a code agent locally with your own key and the production limits",
    )
    .argument("<file>", "Path to agent.ts (or a plain .js/.mjs agent)")
    .argument("<prompt...>", "Prompt to send to the agent")
    .option("--stream", "Request a streamed (SSE) response", false)
    .addHelpText(
        "after",
        `
Limits match production: ${AGENT_LIMITS.mcpToolCalls} mcp.tools calls, ${AGENT_LIMITS.defaultSteps} steps by default,
${AGENT_LIMITS.outgoingRequests} outgoing requests. The agent runs with your key (polli auth login).

Example:
  polli agents run ./agent.ts "What is the Pollinations model catalog?"`,
    )
    .action(
        async (
            file: string,
            promptParts: string[],
            opts: { stream?: boolean },
        ) => {
            const key = requireKey();
            const prompt = promptParts.join(" ");
            if (!prompt.trim()) {
                printError(
                    'Provide a prompt: polli agents run ./agent.ts "your prompt"',
                );
                throw new ExitSignal(1);
            }
            try {
                const result = await runLocalAgent({
                    file,
                    prompt,
                    apiKey: key,
                    baseUrl: BASE_URL,
                    stream: opts.stream === true,
                });
                if (getOutputMode() === "json") {
                    printResult({
                        text: result.text,
                        response: result.payload,
                        stats: result.stats,
                    });
                } else {
                    if (result.text) console.log(result.text);
                    printInfo(
                        `Local run: ${result.stats.outgoingRequests} outgoing request(s), ` +
                            `${result.stats.mcpToolCalls} MCP tool call(s). ` +
                            `Limits: ${AGENT_LIMITS.mcpToolCalls} tool calls, ${AGENT_LIMITS.defaultSteps} steps by default, ${AGENT_LIMITS.outgoingRequests} outgoing requests.`,
                    );
                }
            } catch (error) {
                printError(
                    `Agent run failed: ${error instanceof Error ? error.message : "unknown"}`,
                );
                throw new ExitSignal(1);
            }
        },
    );
