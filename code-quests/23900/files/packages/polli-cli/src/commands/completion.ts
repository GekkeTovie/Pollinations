import chalk from "chalk";
import { Argument, Command } from "commander";
import {
    type CompletionResult,
    completeWords,
    completionScript,
    formatCompletion,
    installLines,
    SUPPORTED_SHELLS,
    type SupportedShell,
} from "../lib/completion.js";
import { fail } from "../lib/output.js";

/**
 * `polli __complete <cword> -- <words...>`
 *
 * Internal protocol used by the shell scripts: one suggestion per line and a
 * final directive line (`:0` plain, `:4` no space). Exits 0 silently when
 * there is nothing to suggest, so the shell falls back to file names.
 */
export function completeCommand(root: Command): Command {
    const command = new Command("__complete")
        .description("Internal: print completion suggestions")
        .argument("<cword>", "Zero-based index of the word being completed")
        .argument("[words...]", "Words typed so far, including the current one")
        .allowUnknownOption(true)
        .allowExcessArguments(true)
        .action(async (cwordArg: string, wordsArg: string[] = []) => {
            const cword = Number.parseInt(cwordArg, 10);
            // Word 0 is the program name (`polli`). When the caller did not
            // pass words (or cword is 0), keep the current word as word 0.
            const words = wordsArg.length > 0 ? wordsArg : ["polli", ""];
            const index = Number.isNaN(cword)
                ? words.length - 1
                : Math.min(Math.max(cword, 0), words.length - 1);
            const result = await completeWords(root, words, index);
            process.stdout.write(`${formatCompletion(result)}\n`);
        });
    // Hidden from help: this is an internal protocol, not a user command.
    (command as unknown as { _hidden: boolean })._hidden = true;
    return command;
}

/**
 * `polli completion bash|zsh|fish`
 *
 * Prints a small completion script. The script asks `polli __complete` for
 * suggestions on every Tab, so commands, options and live model names stay
 * current after upgrades without reinstalling it.
 */
export function completionCommand(root: Command): Command {
    const command = new Command("completion")
        .description("Print a tab-completion script for bash, zsh or fish")
        .addArgument(
            new Argument(
                "[shell]",
                "Shell to print a completion script for",
            ).choices([...SUPPORTED_SHELLS]),
        )
        .addHelpText("after", `\n${chalk.dim(installLines())}`)
        .action((shell: string | undefined) => {
            if (!shell) {
                command.help();
                return;
            }
            if (!SUPPORTED_SHELLS.includes(shell as SupportedShell)) {
                fail(
                    `Unsupported shell: ${shell}. Choose one of: ${SUPPORTED_SHELLS.join(", ")}`,
                );
            }
            process.stdout.write(completionScript(shell as SupportedShell));
        });
    // Keep a reference so the engine can walk the live tree in tests and in
    // the hidden __complete command.
    void root;
    return command;
}

/** Exposed for tests: the protocol body without writing to stdout. */
export async function completeForTest(
    root: Command,
    argv: string[],
): Promise<CompletionResult> {
    const cword = Number.parseInt(argv[0] ?? "", 10);
    const words = argv.length > 1 ? argv.slice(1) : ["polli", ""];
    const index = Number.isNaN(cword)
        ? words.length - 1
        : Math.min(Math.max(cword, 0), words.length - 1);
    return completeWords(root, words, index);
}
