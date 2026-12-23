import { execFileSync } from "node:child_process";
import { Command } from "commander";
import { afterEach, describe, expect, it, vi } from "vitest";
import { completeCommand, completionCommand } from "../commands/completion.js";
import { createGenCommand } from "../commands/gen/index.js";
import { modelsCommand } from "../commands/models.js";
import {
    completeWords,
    completionScript,
    formatCompletion,
    installLines,
    modalityFor,
    modelMatches,
    modelNamesFor,
    PLAIN_DIRECTIVE,
    SUPPORTED_SHELLS,
} from "./completion.js";
import { setOutputMode } from "./output.js";

const MODELS = [
    { name: "black-forest-labs/flux.2-klein", category: "image" },
    { name: "openai/gpt-image-1-mini", category: "image", paid_only: true },
    { name: "openai/gpt-5.4-nano", category: "text" },
    { name: "openai/gpt-6-luna", category: "text", paid_only: false },
    { name: "mistralai/mistral-large-4", category: "text" },
    { name: "openai/gpt-audio", category: "text" },
    { name: "openai/tts-1", category: "audio" },
    {
        name: "openai/whisper-large-v3",
        category: "audio",
        supported_endpoints: ["/v1/audio/transcriptions"],
    },
    {
        name: "microsoft/mai-transcribe-2.5",
        category: "audio",
        supported_endpoints: ["/v1/audio/transcriptions"],
    },
    { name: "alibaba/wan-2.7", category: "video" },
    { name: "openai/text-embedding-3-small", category: "embedding" },
    { name: "sandflow/sand3d-instant-v1", category: "3d" },
];

function buildTree() {
    const program = new Command("polli")
        .option("--json", "Output as JSON")
        .option("--key <key>", "Override stored API key");
    program.addCommand(createGenCommand());
    program.addCommand(modelsCommand);
    program.addCommand(completionCommand(program));
    program.addCommand(completeCommand(program));
    return program;
}

const tree = buildTree();
const suggest = (words: string[], cword = words.length - 1, models = MODELS) =>
    completeWords(tree, words, cword, { fetchModels: async () => models });

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    setOutputMode("human");
});

describe("completeWords", () => {
    it("lists top-level commands and hides the internal __complete", async () => {
        const result = await suggest(["polli", ""]);
        expect(result.directive).toBe(PLAIN_DIRECTIVE);
        expect(result.suggestions).toEqual(["completion", "gen", "models"]);
        expect(result.suggestions).not.toContain("__complete");
    });

    it("completes gen subcommands and filters by prefix", async () => {
        expect((await suggest(["polli", "gen", "im"])).suggestions).toEqual([
            "image",
        ]);
        expect((await suggest(["polli", "gen", ""])).suggestions).toEqual(
            expect.arrayContaining([
                "text",
                "chat",
                "image",
                "audio",
                "video",
                "3d",
                "embeddings",
                "decide",
                "transcribe",
                "isolate",
                "audio-stems",
                "voice-change",
            ]),
        );
    });

    it("completes command aliases too", async () => {
        expect((await suggest(["polli", "gen", "iso"])).suggestions).toContain(
            "isolate",
        );
    });

    it("completes long options and keeps global options on subcommands", async () => {
        const models = await suggest(["polli", "models", "--"]);
        expect(models.suggestions).toEqual(
            expect.arrayContaining([
                "--quest-credit",
                "--type",
                "--json",
                "--key",
                "--help",
            ]),
        );
        const gen = await suggest(["polli", "gen", "image", "--"]);
        expect(gen.suggestions).toEqual(
            expect.arrayContaining(["--model", "--output", "--json", "--key"]),
        );
    });

    it("drops a boolean switch that is already on the line but keeps value options", async () => {
        const result = await suggest(["polli", "models", "--json", "--"]);
        expect(result.suggestions).not.toContain("--json");
        expect(result.suggestions).toContain("--key");
        const typed = await suggest([
            "polli",
            "models",
            "--type",
            "image",
            "--",
        ]);
        expect(typed.suggestions).toContain("--type");
    });

    it("completes fixed option values from the command tree", async () => {
        const typeChoices = [
            ...(modelsCommand.options.find((o) => o.long === "--type")
                ?.argChoices ?? []),
        ].sort((a, b) => a.localeCompare(b));
        expect(typeChoices.length).toBeGreaterThanOrEqual(9);
        const type = await suggest(["polli", "models", "--type", ""]);
        expect(type.suggestions).toEqual(typeChoices);
        expect(
            (await suggest(["polli", "models", "--type", "im"])).suggestions,
        ).toEqual(["image"]);
        expect(
            (await suggest(["polli", "models", "--source", "com"])).suggestions,
        ).toEqual(["community"]);
    });

    it("completes --option=value inline", async () => {
        expect(
            (await suggest(["polli", "models", "--type=im"])).suggestions,
        ).toEqual(["--type=image"]);
        expect(
            (await suggest(["polli", "gen", "image", "--model=flux"]))
                .suggestions,
        ).toEqual(["--model=black-forest-labs/flux.2-klein"]);
    });

    it("completes the shell argument of polli completion", async () => {
        expect(
            (await suggest(["polli", "completion", ""])).suggestions,
        ).toEqual(["bash", "fish", "zsh"]);
        expect(
            (await suggest(["polli", "completion", "z"])).suggestions,
        ).toEqual(["zsh"]);
    });

    it("completes live --model names by the gen command modality", async () => {
        const image = await suggest(["polli", "gen", "image", "--model", ""]);
        expect(image.suggestions).toEqual([
            "black-forest-labs/flux.2-klein",
            "openai/gpt-image-1-mini",
        ]);
        const text = await suggest(["polli", "gen", "text", "--model", ""]);
        expect(text.suggestions).toEqual([
            "mistralai/mistral-large-4",
            "openai/gpt-5.4-nano",
            "openai/gpt-6-luna",
            "openai/gpt-audio",
        ]);
        const video = await suggest(["polli", "gen", "video", "--model", ""]);
        expect(video.suggestions).toEqual(["alibaba/wan-2.7"]);
        const embed = await suggest([
            "polli",
            "gen",
            "embeddings",
            "--model",
            "",
        ]);
        expect(embed.suggestions).toEqual(["openai/text-embedding-3-small"]);
    });

    it("works after other options and after a value option has been used", async () => {
        const result = await suggest([
            "polli",
            "gen",
            "image",
            "--json",
            "--model",
            "flux",
        ]);
        expect(result.suggestions).toEqual(["black-forest-labs/flux.2-klein"]);
        const used = await suggest([
            "polli",
            "gen",
            "image",
            "--model",
            "zimage",
            "--output",
            "",
        ]);
        expect(used.suggestions).toEqual([]);
    });

    it("matches the model name after the publisher slash", async () => {
        expect(modelMatches("openai/gpt-5.4-nano", "gpt")).toBe(true);
        expect(modelMatches("openai/gpt-5.4-nano", "openai")).toBe(true);
        expect(modelMatches("openai/gpt-5.4-nano", "flux")).toBe(false);
        const result = await suggest(["polli", "gen", "text", "--model=gpt-6"]);
        expect(result.suggestions).toEqual(["--model=openai/gpt-6-luna"]);
    });

    it("offers speech-to-text models for gen transcribe and falls back to audio without endpoint data", async () => {
        const stt = await suggest([
            "polli",
            "gen",
            "transcribe",
            "--model",
            "",
        ]);
        expect(stt.suggestions).toEqual([
            "microsoft/mai-transcribe-2.5",
            "openai/whisper-large-v3",
        ]);
        expect(
            modelNamesFor("transcribe", "audio", [
                { name: "openai/tts-1", category: "audio" },
            ]),
        ).toEqual(["openai/tts-1"]);
        expect(modelNamesFor("image", "image", [])).toEqual([]);
    });

    it("returns no suggestions when the catalog is offline, without throwing", async () => {
        const result = await completeWords(
            tree,
            ["polli", "gen", "image", "--model", ""],
            4,
            {
                fetchModels: async () => {
                    throw new Error("offline");
                },
            },
        );
        expect(result).toEqual({ suggestions: [], directive: PLAIN_DIRECTIVE });
    });

    it("ignores an out-of-range cword by clamping to the words it has", async () => {
        expect((await suggest(["polli", "gen", "im"], 9)).suggestions).toEqual([
            "image",
        ]);
        expect((await suggest(["polli", ""], 9)).suggestions).toContain(
            "models",
        );
    });

    it("formats the protocol as one suggestion per line and a final directive", () => {
        expect(
            formatCompletion({ suggestions: ["a", "b"], directive: ":0" }),
        ).toBe("a\nb\n:0");
        expect(formatCompletion({ suggestions: [], directive: ":0" })).toBe(
            ":0",
        );
    });

    it("maps gen command names to model categories", () => {
        expect(modalityFor(["gen", "image"])).toBe("image");
        expect(modalityFor(["gen", "chat"])).toBe("text");
        expect(modalityFor(["gen", "3d"])).toBe("3d");
        expect(modalityFor(["gen", "embeddings"])).toBe("embedding");
        expect(modalityFor(["models"])).toBeNull();
    });
});

describe("command wiring", () => {
    it("polli completion <shell> prints a script that passes a syntax check", () => {
        for (const shell of SUPPORTED_SHELLS) {
            const script = completionScript(shell);
            expect(script).toContain("__complete");
            if (shell === "bash") {
                expect(script).toContain(
                    "complete -o default -F _polli_completion polli",
                );
                expect(script).toContain(
                    'cur="' + "$" + '{COMP_WORDS[COMP_CWORD]}"',
                );
                expect(() =>
                    execFileSync("bash", ["-n"], { input: script }),
                ).not.toThrow();
            }
            if (shell === "zsh") {
                expect(script.startsWith("#compdef polli")).toBe(true);
                expect(script).toContain("compdef _polli_completion polli");
                expect(script).toContain("compadd --");
            }
            if (shell === "fish") {
                expect(script).toContain(
                    "complete -c polli -f -a '(__polli_complete)'",
                );
                expect(script).toContain("commandline -opc");
                expect(script).toContain("commandline -ct");
            }
        }
    });

    it("polli completion --help shows an install line for each shell", () => {
        const command = tree.commands.find((c) => c.name() === "completion");
        let help = "";
        command?.configureOutput({
            writeOut: (str) => {
                help += str;
            },
        });
        command?.outputHelp();
        expect(help).toContain("polli completion bash");
        expect(help).toContain("polli completion zsh");
        expect(help).toContain("polli completion fish");
        expect(help).toContain("~/.config/fish/completions/polli.fish");
        expect(installLines()).toContain("~/.bashrc");
    });

    it("polli completion bash writes the script to stdout", async () => {
        const output: string[] = [];
        vi.spyOn(process.stdout, "write").mockImplementation(
            (chunk: string | Uint8Array) => {
                output.push(String(chunk));
                return true;
            },
        );
        const program = new Command("polli");
        const command = completionCommand(program);
        program.addCommand(command);
        await command.parseAsync(["bash"], { from: "user" });
        expect(output.join("")).toContain(
            "complete -o default -F _polli_completion polli",
        );
    });

    it("polli __complete prints suggestions and the directive for words after --", async () => {
        const output: string[] = [];
        vi.spyOn(process.stdout, "write").mockImplementation(
            (chunk: string | Uint8Array) => {
                output.push(String(chunk));
                return true;
            },
        );
        const program = new Command("polli");
        program.addCommand(createGenCommand());
        program.addCommand(modelsCommand);
        program.addCommand(completeCommand(program));
        const command = program.commands.find((c) => c.name() === "__complete");
        expect(command).toBeDefined();
        await command?.parseAsync(
            ["3", "--", "polli", "models", "--type", ""],
            { from: "user" },
        );
        const typeChoices = [
            ...(modelsCommand.options.find((o) => o.long === "--type")
                ?.argChoices ?? []),
        ].sort((a, b) => a.localeCompare(b));
        expect(output.join("").trim().split("\n")).toEqual([
            ...typeChoices,
            ":0",
        ]);
    });

    it("polli __complete completes live model names through the API", async () => {
        const fetchMock = vi.fn(async (_input: RequestInfo | URL) =>
            Response.json(MODELS),
        );
        vi.stubGlobal("fetch", fetchMock);
        const output: string[] = [];
        vi.spyOn(process.stdout, "write").mockImplementation(
            (chunk: string | Uint8Array) => {
                output.push(String(chunk));
                return true;
            },
        );
        const program = new Command("polli");
        program.addCommand(createGenCommand());
        program.addCommand(completeCommand(program));
        const command = program.commands.find((c) => c.name() === "__complete");
        await command?.parseAsync(
            ["5", "--", "polli", "gen", "text", "--model", "gpt-6"],
            { from: "user" },
        );
        expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(/\/models/);
        expect(output.join("").trim().split("\n")).toEqual([
            "openai/gpt-6-luna",
            ":0",
        ]);
    });
});
