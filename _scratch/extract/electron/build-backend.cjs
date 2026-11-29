'use strict'

// The backend a packaged test build was made for, when it is not production.
//
// The Desktop Test Build workflow's `backend` input runs scripts/stage-backend.ts, which writes
// build-backend.json beside this file; a release build never has one. The orchestrator's hosts are
// baked into its bundle at build time, but Electron main reads its own from the environment when it
// runs, and an installed app has none. Without this file a staging build's main would send its
// diagnostics, and look for hot bundles, on production while its orchestrator talks to staging.
//
// Only a packaged app reads it (main.cjs). A malformed file throws: a test build that cannot say
// where it points must not fall back to production.
const fs = require('node:fs')
const path = require('node:path')

const BUILD_BACKEND_FILE = path.join(__dirname, 'build-backend.json')
const BUILD_BACKEND_KEYS = ['NEXT_PUBLIC_CODEBUFF_APP_URL', 'NEXT_PUBLIC_FREEBUFF_APP_URL', 'FREEBUFF_AUTH_HOST']

/** @returns {{ name: string, env: Record<string, string> }} */
function parseBuildBackend(text) {
  const value = JSON.parse(text)
  if (typeof value?.name !== 'string' || !/^staging(?:-[1-9][0-9]?)?$/.test(value.name))
    throw new Error('build-backend.json names no staging backend')
  /** @type {Record<string, string>} */
  const env = {}
  for (const key of BUILD_BACKEND_KEYS) {
    const raw = value.env?.[key]
    let url
    try { url = new URL(raw) } catch { url = null }
    if (!url || url.protocol !== 'https:' || url.origin !== raw)
      throw new Error(`build-backend.json: ${key} must be an https origin`)
    env[key] = raw
  }
  return { name: value.name, env }
}

/** @returns {{ name: string, env: Record<string, string> } | null} null for a production build. */
function readBuildBackend(file = BUILD_BACKEND_FILE, readFile = fs.readFileSync) {
  let text
  try {
    text = readFile(file, 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') return null
    throw error
  }
  return parseBuildBackend(text)
}

module.exports = { BUILD_BACKEND_FILE, BUILD_BACKEND_KEYS, parseBuildBackend, readBuildBackend }
