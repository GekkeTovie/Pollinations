import type { Command, Option } from "commander";
import { gen } from "./api.js";

/**
 * Completion engine for the polli CLI.
 *
 * The shell scripts printed by `polli completion <shell>` stay tiny: they
 * forward the words typed so far to `polli __complete` and read back one
 * suggestion per line plus a final directive line (`:0` plain, `:4` no space
 * after the match). All logic lives here, so completions follow the live
 * command tree and live model list after every upgrade without reinstalling
 * the script.
 */

export interface ModelInfo {
    name: string;
    category?: string;
    paid_only?: boolean;
    supported_endpoints?: string[];
}

export interface CompleteOptions {
    /** Fetch the live model catalog. Defaults to GET /models on the Pollinations API. */
    fetchModels?: () => Promise<ModelInfo[]>;
}

export const NOSPACE_DIRECTIVE = ":4";
export const PLAIN_DIRECTIVE = ":0";

/** Command names under `gen`, mapped to the model category their --model uses. */
const GEN_MODALITY: Record<string, string> = {
    text: "text",
    chat: "text",
    image: "image",
    audio: "audio",
    video: "video",
    "3d": "3d",
    embeddings: "embedding",
    decide: "decision",
    transcribe: "audio",
    "audio-isolate": "audio",
    isolate: "audio",
    "audio-stems": "audio",
    "audio-voice-change": "audio",
    "voice-change": "audio",
};

function isHidden(command: Command): boolean {
    return (command as unknown as { _hidden?: boolean })._hidden === true;
}

function findOption(command: Command, name: string): Option | undefined {
    return command.options.find(
        (option) => option.long === name || option.short === name,
    );
}

function findOptionAnywhere(
    root: Command,
    command: Command,
    name: string,
): Option | undefined {
    return findOption(command, name) ?? findOption(root, name);
}

/** True for the gen command whose --model takes speech-to-text models. */
export function isTranscribeCommand(commandName: string): boolean {
    return commandName === "transcribe";
}

/** The model category for `--model` on a command path such as ["gen", "image"]. */
export function modalityFor(path: readonly string[]): string | null {
    if (path.length < 2) return null;
    return GEN_MODALITY[path[path.length - 1]] ?? null;
}

/** Model names that fit a gen command, in catalog order. */
export function modelNamesFor(
    commandName: string,
    modality: string,
    models: readonly ModelInfo[],
): string[] {
    const byCategory = models.filter(
        (model) =>
            typeof model.name === "string" &&
            model.name.length > 0 &&
            model.category === modality,
    );
    if (isTranscribeCommand(commandName)) {
        const stt = byCategory.filter((model) =>
            model.supported_endpoints?.includes("/v1/audio/transcriptions"),
        );
        // Older catalog responses omit supported_endpoints; then any audio
        // model is a better hint than nothing.
        if (stt.length > 0) return stt.map((model) => model.name);
    }
    return byCategory.map((model) => model.name);
}

/** Match a full model id or just its name after the publisher slash (`gpt` -> `openai/gpt-...`). */
export function modelMatches(name: string, prefix: string): boolean {
    if (name.startsWith(prefix)) return true;
    if (prefix.length === 0) return true;
    const slash = name.indexOf("/");
    return slash >= 0 && name.slice(slash + 1).startsWith(prefix);
}

function uniqueSorted(values: string[]): string[] {
    return [...new Set(values)].sort((a, b) => a.localeCompare(b));
}

interface ResolvedContext {
    command: Command;
    path: string[];
    /** Option whose value is the current word (set when the previous word expects one). */
    valueOption: Option | null;
    usedOptions: Set<string>;
}

function resolveContext(
    root: Command,
    words: readonly string[],
    cword: number,
): ResolvedContext {
    let command = root;
    const path: string[] = [];
    const usedOptions = new Set<string>();
    let pendingValue: Option | null = null;
    let valueOption: Option | null = null;

    for (let index = 1; index < cword; index += 1) {
        const token = words[index];
        if (valueOption) {
            valueOption = null;
            continue;
        }
        if (pendingValue) {
            pendingValue = null;
            continue;
        }
        if (token === undefined) continue;
        if (token === "--") break;
        if (token.startsWith("-") && token !== "-") {
            const eq = token.indexOf("=");
            const name = eq >= 0 ? token.slice(0, eq) : token;
            const option = findOptionAnywhere(root, command, name);
            if (option) usedOptions.add(option.long ?? option.short ?? name);
            if (
                option &&
                (option.required || option.optional) &&
                eq < 0 &&
                index + 1 === cword
            ) {
                // The word being completed is this option's value.
                valueOption = option;
            }
            continue;
        }
        const subcommand = command.commands.find(
            (candidate) =>
                candidate.name() === token ||
                candidate.aliases().includes(token),
        );
        if (subcommand) {
            command = subcommand;
            path.push(subcommand.name());
        }
    }

    return { command, path, valueOption, usedOptions };
}

async function fetchModelNames(options: CompleteOptions): Promise<ModelInfo[]> {
    const fetcher =
        options.fetchModels ??
        (() =>
            gen<ModelInfo[]>("/models").then((models) =>
                Array.isArray(models) ? models : [],
            ));
    try {
        const models = await fetcher();
        return Array.isArray(models) ? models : [];
    } catch {
        // Completions must never break the prompt when offline or slow.
        return [];
    }
}

async function optionValues(
    option: Option,
    context: ResolvedContext,
    prefix: string,
    options: CompleteOptions,
): Promise<string[]> {
    if (option.argChoices?.length) {
        return option.argChoices.filter((choice) => choice.startsWith(prefix));
    }
    if (option.long === "--model") {
        const modality = modalityFor(context.path);
        if (!modality) return [];
        const models = await fetchModelNames(options);
        return modelNamesFor(context.command.name(), modality, models).filter(
            (name) => modelMatches(name, prefix),
        );
    }
    return [];
}

function commandSuggestions(command: Command, prefix: string): string[] {
    return uniqueSorted(
        command.commands
            .filter((candidate) => !isHidden(candidate))
            .flatMap((candidate) => [candidate.name(), ...candidate.aliases()])
            .filter((name) => name.startsWith(prefix)),
    );
}

function argumentSuggestions(command: Command, prefix: string): string[] {
    const argument = command.registeredArguments[0];
    if (!argument?.argChoices?.length) return [];
    return argument.argChoices.filter((choice) => choice.startsWith(prefix));
}

function optionSuggestions(
    root: Command,
    context: ResolvedContext,
    prefix: string,
): string[] {
    const all = [
        ...context.command.options,
        ...(context.command === root ? [] : root.options),
    ].filter(
        (option) =>
            !(option as unknown as { hidden?: boolean }).hidden &&
            option.long !== undefined &&
            option.long.startsWith(prefix),
    );
    const names = all
        .map((option) => option.long ?? "")
        .filter(
            (name) =>
                name.length > 0 &&
                name.startsWith(prefix) &&
                !isUsedBoolean(root, context, name),
        );
    const suggestions = [...names];
    if ("--help".startsWith(prefix)) suggestions.push("--help");
    if ("-h".startsWith(prefix)) suggestions.push("-h");
    return uniqueSorted(suggestions);
}

function isUsedBoolean(
    root: Command,
    context: ResolvedContext,
    name: string,
): boolean {
    const option = findOptionAnywhere(root, context.command, name);
    if (!option) return false;
    // Boolean switches have no reason to appear twice. Value options can
    // repeat (for example --image, --model), so keep them.
    if (option.required || option.optional) return false;
    return context.usedOptions.has(option.long ?? option.short ?? name);
}

export interface CompletionResult {
    suggestions: string[];
    /** `:0` = plain completion, `:4` = do not append a space. */
    directive: string;
}

/**
 * Suggest completions for the word at `cword` in `words` (word 0 is `polli`).
 * Pure apart from the optional live model fetch.
 */
export async function completeWords(
    root: Command,
    words: readonly string[],
    cword: number,
    options: CompleteOptions = {},
): Promise<CompletionResult> {
    const index =
        Number.isInteger(cword) && cword >= 0
            ? Math.min(cword, Math.max(words.length - 1, 0))
            : words.length - 1;
    const context = resolveContext(root, words, index);
    const current = words[index] ?? "";
    let suggestions: string[] = [];

    const inline = /^(--?[^=]+)=(.*)$/.exec(current);
    if (inline) {
        const option = findOptionAnywhere(root, context.command, inline[1]);
        if (option) {
            const values = await optionValues(
                option,
                context,
                inline[2],
                options,
            );
            suggestions = values.map((value) => `${inline[1]}=${value}`);
        }
    } else if (context.valueOption) {
        suggestions = await optionValues(
            context.valueOption,
            context,
            current,
            options,
        );
    } else if (current.startsWith("-")) {
        suggestions = optionSuggestions(root, context, current);
    } else {
        const commands = commandSuggestions(context.command, current);
        const args = argumentSuggestions(context.command, current);
        suggestions = [...commands, ...args];
    }

    return {
        suggestions: uniqueSorted(suggestions),
        directive: PLAIN_DIRECTIVE,
    };
}

/** Render the `polli __complete` protocol: one suggestion per line, then `:0`. */
export function formatCompletion(result: CompletionResult): string {
    return [...result.suggestions, result.directive].join("\n");
}

export type SupportedShell = "bash" | "zsh" | "fish";
export const SUPPORTED_SHELLS: readonly SupportedShell[] = [
    "bash",
    "zsh",
    "fish",
];

/** Install lines shown under `polli completion --help`. */
export function installLines(): string {
    return [
        "Install tab completion:",
        "  bash:  echo 'source <(polli completion bash)' >> ~/.bashrc && source ~/.bashrc",
        "  zsh:   echo 'source <(polli completion zsh)' >> ~/.zshrc && source ~/.zshrc",
        '  zsh (fpath):  polli completion zsh > "' +
            "$" +
            '{fpath[1]}/_polli"   # then restart zsh',
        "  fish:  polli completion fish > ~/.config/fish/completions/polli.fish",
        "  The scripts call `polli __complete` on every Tab, so commands, options",
        "  and live model names stay current after `polli` upgrades.",
    ].join("\n");
}

/** The completion script for a shell. Each script forwards words to `polli __complete`. */
export function completionScript(shell: SupportedShell): string {
    if (shell === "bash") {
        return `# polli bash completion
# Install: echo 'source <(polli completion bash)' >> ~/.bashrc

_polli_completion() {
    local cur cword out line directive
    local -a lines
    COMPREPLY=()
    cur="\${COMP_WORDS[COMP_CWORD]}"
    cword=\${COMP_CWORD}
    out=$(command polli __complete "\${cword}" -- "\${COMP_WORDS[@]:0:\${cword}}" "\${cur}" 2>/dev/null) || return 0
    lines=()
    while IFS= read -r line; do
        lines+=("\${line}")
    done <<< "\${out}"
    if [ "\${#lines[@]}" -lt 2 ]; then
        return 0
    fi
    directive="\${lines[\${#lines[@]}-1]}"
    unset 'lines[\${#lines[@]}-1]'
    COMPREPLY=("\${lines[@]}")
    if [ "\${directive}" = ":4" ]; then
        compopt -o nospace 2>/dev/null || true
    fi
    return 0
}

complete -o default -F _polli_completion polli
`;
    }
    if (shell === "zsh") {
        return `#compdef polli
# polli zsh completion
# Install: echo 'source <(polli completion zsh)' >> ~/.zshrc
#    or:  polli completion zsh > "\${fpath[1]}/_polli"   (then restart zsh)

_polli_completion() {
    local -a lines
    local directive
    lines=("\${(@f)$(command polli __complete $((CURRENT - 1)) -- "\${words[@]}" 2>/dev/null)}")
    directive="\${lines[-1]}"
    if [[ "\${directive}" != ":0" && "\${directive}" != ":4" ]]; then
        return 1
    fi
    lines[-1]=()
    if (( \${#lines} == 0 )); then
        return 1
    fi
    if [[ "\${directive}" == ":4" ]]; then
        compadd -S '' -- "\${lines[@]}"
    else
        compadd -- "\${lines[@]}"
    fi
}

if [[ -n "\${ZSH_VERSION:-}" ]]; then
    if (( \${+functions[compdef]} )); then
        compdef _polli_completion polli 2>/dev/null || true
    fi
fi
`;
    }
    return `# polli fish completion
# Install: polli completion fish > ~/.config/fish/completions/polli.fish

function __polli_complete
    set -l tokens (commandline -opc)
    set -l cur (commandline -ct)
    set -l out (command polli __complete (count $tokens) -- $tokens "$cur" 2>/dev/null)
    set -l lines (string split \\n -- $out)
    if test (count $lines) -lt 2
        return 0
    end
    set -l directive $lines[-1]
    if test "$directive" != ":0" -a "$directive" != ":4"
        return 0
    end
    set -e lines[-1]
    for line in $lines
        printf '%s\\n' $line
    end
end

complete -c polli -f -a '(__polli_complete)'
`;
}
