import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// What Electron main hands the orchestrator, read from where each part is defined. A hot bundle
// built from today's source runs on shells already installed (docs/desktop/hot-bundles.md), so a
// change here under the same ORCHESTRATOR_SHELL_ABI would break those shells: raise the ABI in
// electron/orchestrator-bundle.cjs and pin the new contract under the new number below.

const { ORCHESTRATOR_SHELL_ABI } = require('./orchestrator-bundle.cjs') as { ORCHESTRATOR_SHELL_ABI: number }
const { launchBootstrapLine } = require('./launch-bootstrap.cjs') as { launchBootstrapLine: (o: object) => string }
const { bunLaunchArgs } = require('./bun-runtime.cjs') as { bunLaunchArgs: (entry: string) => string[] }

const DESKTOP = join(import.meta.dir, '..')
const read = (path: string) => readFileSync(join(DESKTOP, path), 'utf8')

const CONTRACTS: Record<number, ReturnType<typeof currentContract>> = {
  1: {
    env: [
      'CODEBUFF_TREE_SITTER_WASM_PATH',
      'CODEBUFF_WASM_DIR',
      'FREEBUFF_APP_VERSION',
      'FREEBUFF_CDP_BRIDGE_PORT',
      'FREEBUFF_DESKTOP_STATE_PATH',
      'FREEBUFF_DESKTOP_UI_ORIGIN',
      'FREEBUFF_GIT_DIR',
      'FREEBUFF_MCP_CONSENT_PORT',
      'FREEBUFF_ORCHESTRATOR_BUNDLE_DIR',
      'FREEBUFF_PROFILE_LOCK_WAIT_MS',
      'FREEBUFF_SHELL_LIFETIME_PORT',
      'FREEBUFF_SIGNING_STATE',
      'FREEBUFF_SIGNING_TEAM',
      'FREEBUFF_UI_DIR',
      'PORT',
    ],
    bootstrapLine: ['cdpBridgeToken', 'launchId', 'mcpConsentToken', 'shellLifetimeToken'],
    bunFlags: ['--use-system-ca'],
    readyLine: ['launchId', 'pid', 'port'],
    bundleGlobal: { symbol: 'freebuff.orchestrator-bundle', fields: ['uiDir', 'uiFiles'] },
    shippedFiles: ['build-info.json', 'claude-elevation-hook.js', 'orchestrator.js', 'ui', 'vendor', 'wasm', 'windows-command.exe'],
    bunVersion: '1.4.2',
  },
}

function currentContract() {
  const main = read('electron/main.cjs')
  // startOrchestrator's environment: the literal's keys and every `env.X =` after it, not reads of process.env
  const envBlock = main.slice(main.indexOf('    const env = {'), main.indexOf('lastSpawnAt = Date.now()'))
  const env = new Set([
    ...[...envBlock.matchAll(/^\s+([A-Z][A-Z0-9_]+):/gm)].map((m) => m[1]!),
    ...[...envBlock.matchAll(/(?<!process\.)\benv\.([A-Z][A-Z0-9_]+)\s*=/g)].map((m) => m[1]!),
  ])

  const bootstrapLine = Object.keys(
    JSON.parse(launchBootstrapLine({ shellLifetimeToken: 't', launchId: 'l', cdpBridgeToken: 'c', mcpConsentToken: 'm' })),
  )

  const server = read('src/server/main.ts')
  const ready = /\[orchestrator-ready\] \$\{JSON\.stringify\(\{([^}]*)\}\)\}/.exec(server)?.[1] ?? ''
  const readyLine = [...ready.matchAll(/(\w+):/g)].map((m) => m[1]!)

  const loader = read('electron/orchestrator-loader.mjs')
  const symbol = /Symbol\.for\('([^']+)'\)/.exec(loader)?.[1] ?? ''
  const handed = /globalThis\[BUNDLE_GLOBAL\] = Object\.freeze\(\{([^}]*)\}\)/.exec(loader)?.[1] ?? ''

  const build = read('scripts/build-orchestrator.ts') + read('scripts/build-windows-command.ts')
  const staged = new Set([
    ...[...build.matchAll(/join\((?:OUT_DIR|out), '([^']+)'/g)].map((m) => m[1]!),
    ...[...build.matchAll(/naming: \{ entry: '([^']+)' \}/g)].map((m) => m[1]!),
  ])

  return {
    env: [...env].sort(),
    bootstrapLine: bootstrapLine.sort(),
    bunFlags: bunLaunchArgs('entry').slice(0, -1),
    readyLine: readyLine.sort(),
    bundleGlobal: { symbol, fields: [...handed.matchAll(/(\w+):/g)].map((m) => m[1]!).sort() },
    // build intermediates the Windows command build deletes again
    shippedFiles: [...staged].filter((name) => !/\.(cmd|obj)$/.test(name)).sort(),
    bunVersion: read('.bun-version').trim(),
  }
}

test('what main hands the orchestrator changes only with a new ORCHESTRATOR_SHELL_ABI', () => {
  const pinned = CONTRACTS[ORCHESTRATOR_SHELL_ABI]
  if (!pinned) throw new Error(`ORCHESTRATOR_SHELL_ABI is ${ORCHESTRATOR_SHELL_ABI}: pin its contract in CONTRACTS`)
  // A failure here means the shell contract changed. Raise ORCHESTRATOR_SHELL_ABI and pin the
  // new contract under it; never edit an existing entry, which describes shells already shipped.
  expect(currentContract()).toEqual(pinned)
})

test('every part of the contract is still found where this test reads it', () => {
  const contract = currentContract()
  expect(contract.env).toContain('PORT')
  expect(contract.readyLine.length).toBeGreaterThan(0)
  expect(contract.bundleGlobal.fields.length).toBeGreaterThan(0)
  expect(contract.shippedFiles).toContain('orchestrator.js')
  // the orchestrator reads the global the loader sets
  expect(read('src/server/main.ts')).toContain(`Symbol.for('${contract.bundleGlobal.symbol}')`)
})
