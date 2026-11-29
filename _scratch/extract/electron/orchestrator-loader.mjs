/**
 * Bun entry for a launch on an orchestrator hot bundle (orchestrator-bundle.cjs explains them).
 *
 * Shipped in the signed app beside orchestrator.js; main runs it instead of orchestrator.js only
 * when it offers a bundle, in FREEBUFF_ORCHESTRATOR_BUNDLE_DIR. It reads the bundle's
 * orchestrator.js once, verifies those bytes, and serves them as the contents of the shipped
 * orchestrator.js through a Bun runtime plugin. The module keeps the shipped path, so
 * `import.meta.dir` and what is found relative to it (wasm/, vendor/ripgrep) resolve in the shipped
 * folder. The bundle's ui/ and its hashes reach the orchestrator through BUNDLE_GLOBAL, never the
 * environment, which every child process would inherit. A bundle that fails verification is
 * reported and the shipped orchestrator runs.
 *
 * Logs one `[orchestrator-bundle]` line saying which it ran; main reads a refusal from it
 * (`parseRejectedLine`) to drop the bundle.
 */

import { plugin } from 'bun'
import * as fs from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const require = createRequire(import.meta.url)
const bundles = require('./orchestrator-bundle.cjs')

// Read by src/server/main.ts: `{ uiDir, uiFiles }` when running from a bundle.
const BUNDLE_GLOBAL = Symbol.for('freebuff.orchestrator-bundle')

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * The onLoad filter matching exactly the shipped entry. Windows paths match whichever separator and
 * letter case Bun reports them in, since NTFS treats both as the same file.
 */
export function entryFilter(entryPath, platform = process.platform) {
  if (platform !== 'win32') return new RegExp(`^${escape(entryPath)}$`)
  return new RegExp(`^${entryPath.split(/[\\/]+/).map(escape).join('[\\\\/]+')}$`, 'i')
}

/** Verifies the bundle in `bundleDir` and, if it passes, makes `shippedEntry` load its bytes. */
export function prepareOrchestrator({
  shippedEntry,
  bundleDir,
  publicKeys = bundles.TRUSTED_BUNDLE_KEYS,
  shippedBuiltAt = bundles.readShippedBuiltAt(fs, join(shippedEntry, '..')),
}) {
  const result = bundles.readVerifiedBundle({
    dir: bundleDir,
    fs,
    publicKeys,
    shellAbi: bundles.ORCHESTRATOR_SHELL_ABI,
    shippedBuiltAt,
  })
  if (!result.ok) {
    console.log(`[orchestrator-bundle] rejected ${bundleDir} (${result.reason}); running the shipped orchestrator`)
    return false
  }
  const contents = result.bytes.toString('utf8')
  plugin({
    name: 'freebuff-orchestrator-bundle',
    setup(build) {
      build.onLoad({ filter: entryFilter(fs.realpathSync(shippedEntry)) }, () => ({ contents, loader: 'js' }))
    },
  })
  globalThis[BUNDLE_GLOBAL] = Object.freeze({ uiDir: join(bundleDir, 'ui'), uiFiles: result.uiFiles })
  console.log(`[orchestrator-bundle] running ${result.manifest.version}`)
  return true
}

if (import.meta.main) {
  const shippedEntry = join(import.meta.dir, bundles.ENTRY_FILE)
  const bundleDir = process.env.FREEBUFF_ORCHESTRATOR_BUNDLE_DIR
  delete process.env.FREEBUFF_ORCHESTRATOR_BUNDLE_DIR
  if (bundleDir) prepareOrchestrator({ shippedEntry, bundleDir })
  await import(fs.realpathSync(shippedEntry))
}
