// Preload for scripts/mcp-tools/generate.mjs:
//   node --import ./scripts/mcp-tools/hooks.mjs scripts/mcp-tools/generate.mjs
//
// 1. Redirects MCP SDK imports to recorder.mjs so servers can be imported in
//    plain Node to read their tool registrations.
// 2. Replaces bare imports that are only installed inside an app's own
//    node_modules (e2b, fast-xml-parser, ...) with inert stubs. Registration
//    code never calls them; they only sit in tool handlers.
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";

const recorder = new URL("./recorder.mjs", import.meta.url).href;
const redirects = new Map([
    ["@modelcontextprotocol/server", recorder],
    ["@modelcontextprotocol/sdk/server/mcp.js", recorder],
    ["@modelcontextprotocol/sdk/server/index.js", recorder],
]);

function isBare(specifier) {
    return (
        !specifier.startsWith(".") &&
        !specifier.startsWith("node:") &&
        !specifier.startsWith("/") &&
        !specifier.startsWith("data:") &&
        !specifier.startsWith("file:")
    );
}

/** Build a module that exports inert placeholders for the names the parent file imports. */
function stubModule(specifier, parentURL) {
    const names = new Set();
    let source = "";
    try {
        source = readFileSync(fileURLToPath(parentURL), "utf8");
    } catch {
        // The name list is best effort; callers only need import bindings to exist.
    }
    const escaped = specifier.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(
        `import\\s+(?:type\\s+)?([^;]*?)\\s+from\\s+["']${escaped}["']`,
        "g",
    );
    for (const match of source.matchAll(pattern)) {
        const braces = match[1].match(/\{([\s\S]*?)\}/);
        if (!braces) continue;
        for (const part of braces[1].split(",")) {
            const name = part
                .trim()
                .split(/\s+as\s+/)
                .pop()
                ?.trim();
            if (name && /^[A-Za-z_$][\w$]*$/.test(name)) names.add(name);
        }
    }
    const code = [
        "const P = new Proxy(function () {}, {",
        "  get(_t, key) {",
        "    if (key === 'then') return undefined;",
        "    if (key === Symbol.toPrimitive || key === 'toString' || key === 'valueOf') return () => '';",
        "    if (key === Symbol.iterator) return function* () {};",
        "    if (key === 'length') return 0;",
        "    return P;",
        "  },",
        "  apply() { return P; },",
        "  construct() { return {}; },",
        "  has() { return true; },",
        "});",
        ...[...names].map((name) => `export const ${name} = P;`),
        "export default P;",
    ].join("\n");
    return `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`;
}

registerHooks({
    resolve(specifier, context, nextResolve) {
        const redirected = redirects.get(specifier);
        if (redirected) return { url: redirected, shortCircuit: true };
        try {
            return nextResolve(specifier, context);
        } catch (error) {
            if (isBare(specifier) && context.parentURL?.startsWith("file:")) {
                return {
                    url: stubModule(specifier, context.parentURL),
                    shortCircuit: true,
                };
            }
            throw error;
        }
    },
});
