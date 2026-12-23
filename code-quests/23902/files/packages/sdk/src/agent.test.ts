import { execFileSync } from "node:child_process";
import {
    existsSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { AGENT_LIMITS, AGENT_SDK_VERSIONS } from "./agent.js";

const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
const read = (path: string) => readFileSync(join(repoRoot, path), "utf8");

describe("agent contract drift checks", () => {
    // The production runtime is the source of truth. If a maintainer changes a
    // limit there, these tests fail until AGENT_LIMITS follows.
    const runtimeAi = read(
        "enter.pollinations.ai/src/services/code-agent-ai.ts",
    );
    const runtimeWorker = read(
        "enter.pollinations.ai/src/services/code-agent-runtime.js",
    );
    const guide = read("BUILD_YOUR_OWN_AGENT.md");

    it("matches the runtime MCP tool-call limit", () => {
        expect(runtimeAi).toMatch(/mcp_call \?\? 0\) >= 16/);
        expect(runtimeAi).toContain("maximum of 16 tool calls");
        expect(AGENT_LIMITS.mcpToolCalls).toBe(16);
    });

    it("matches the runtime default step limit", () => {
        expect(runtimeAi).toContain("stepCountIs(8)");
        expect(AGENT_LIMITS.defaultSteps).toBe(8);
    });

    it("matches the AI SDK pins the runtime bundles", () => {
        expect(guide).toContain(`\`ai\` version \`${AGENT_SDK_VERSIONS.ai}\``);
        expect(guide).toContain(
            `\`@ai-sdk/openai-compatible\` version \`${AGENT_SDK_VERSIONS.openaiCompatible}\``,
        );
        const sdkPackage = JSON.parse(read("packages/sdk/package.json")) as {
            devDependencies: Record<string, string>;
        };
        expect(sdkPackage.devDependencies.ai).toBe(AGENT_SDK_VERSIONS.ai);
    });

    it("keeps the documented limits in the agent guide", () => {
        expect(guide).toContain("defaults to eight steps");
        expect(guide).toContain("limited to sixteen calls per request");
        expect(AGENT_LIMITS.outgoingRequests).toBe(64);
    });

    it("keeps the runtime contract shape", () => {
        // The callback receives these names. Check the runtime builds them.
        for (const key of ["request", "pollinations", "mcp", "respond"]) {
            expect(runtimeWorker + runtimeAi).toContain(key);
        }
        expect(runtimeWorker).toContain("Code agent must return a Response");
    });
});

describe("agent types", () => {
    it("an example agent type-checks against @pollinations/sdk/agent", () => {
        const directory = mkdtempSync(join(tmpdir(), "sdk-agent-types-"));
        try {
            const tsconfig = join(directory, "tsconfig.json");
            writeFileSync(
                tsconfig,
                JSON.stringify({
                    compilerOptions: {
                        target: "ES2022",
                        module: "ESNext",
                        moduleResolution: "bundler",
                        strict: true,
                        noEmit: true,
                        skipLibCheck: true,
                        paths: {
                            "@pollinations/sdk/agent": [
                                join(repoRoot, "packages/sdk/src/agent.ts"),
                            ],
                        },
                    },
                    include: [join(repoRoot, "packages/sdk/examples/agent.ts")],
                }),
            );
            const tsc = [
                "packages/sdk/node_modules/typescript/bin/tsc",
                "node_modules/typescript/bin/tsc",
                "packages/polli-cli/node_modules/typescript/bin/tsc",
            ]
                .map((path) => join(repoRoot, path))
                .find((path) => existsSync(path));
            if (!tsc) {
                throw new Error(
                    "TypeScript is not installed. Run npm install in packages/sdk.",
                );
            }
            execFileSync(process.execPath, [tsc, "-p", tsconfig], {
                stdio: "pipe",
            });
        } finally {
            rmSync(directory, { recursive: true, force: true });
        }
    });

    it("the example agent imports types only (deploy resolves ai only)", () => {
        const example = read("packages/sdk/examples/agent.ts");
        expect(example).toContain(
            'import type { AgentContext } from "@pollinations/sdk/agent"',
        );
        expect(example).not.toMatch(
            /import\s+(?!type\b)\{[^}]*\}\s+from\s+"@pollinations\/sdk\/agent"/,
        );
    });
});
