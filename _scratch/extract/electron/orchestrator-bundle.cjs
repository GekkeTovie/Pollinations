'use strict'

/**
 * Orchestrator hot bundles: a signed orchestrator.js and the ui/ it serves, replacing the shipped
 * ones without a full app update. The two travel together because the orchestrator serves its own
 * renderer: a new server beside an old ui/ is a pairing no release ever tested, and ui/ (fonts,
 * shared CSS, model constants) changes in nearly every release.
 *
 * Electron main downloads a bundle into `<userData>/orchestrator-bundles/<version>/` and offers its
 * folder to the orchestrator launch. The launch runs orchestrator-loader.mjs (shipped in the signed
 * app beside orchestrator.js), which verifies the signed manifest again and runs the verified bytes
 * of the bundle's orchestrator.js in place of the shipped file. userData is writable by any process
 * running as the user, and both the orchestrator and its renderer act with the app's privileges, so
 * nothing from a bundle is used unverified: orchestrator.js is hashed over the bytes that run, and
 * every ui/ file over the bytes served (src/server/http/spa.ts, `verifiedFiles`). A file swapped
 * after a check is never the file used.
 *
 * Shared by both sides: main requires it from the asar, and build-orchestrator.ts copies it beside
 * the loader. It may require only Node built-ins.
 *
 * Main drops a bundle when a launch it was offered to fails or the loader refuses it
 * (`createBundleTrial`), or when it is stale (`candidate`). A dropped bundle is never offered again;
 * the next start runs the shipped orchestrator.
 */

const crypto = require('node:crypto')
const path = require('node:path')

/**
 * What a bundle may assume about the shell that runs it. Raise it whenever a bundle built from the
 * new source would break on an older shell: the env vars and stdin bootstrap line main passes, the
 * `[orchestrator-ready]` line, what the loader hands the orchestrator, the Bun version, or the
 * shipped files a bundle still uses (wasm/, vendor/ripgrep, claude-elevation-hook.js). A shell runs
 * only bundles built for its own value.
 */
const ORCHESTRATOR_SHELL_ABI = 1

/**
 * ECDSA P-256 public keys (base64 SPKI DER) whose signatures a bundle may carry: the KMS keys of
 * infra/aws-account/desktop-bundle-signing.tf, from its `desktop_bundle_signing_keys` output,
 * primary and standby (`aws kms get-public-key`). Trusting a key, or ceasing to, takes a full release.
 * Empty would mean no bundle is trusted, nothing is downloaded and every launch runs the shipped
 * orchestrator. These are verification keys, not credentials.
 */
const TRUSTED_BUNDLE_KEYS = Object.freeze([
  // alias/desktop-bundle-signing (primary)
  'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEbwH++x9tEWTCsjsBHUUxAuC0Rvid3fZwY8dNg+EZGwvltibQ1oGuzeOZlRFZRWo8OwjobcdbTKL/c8moIzI4ww==',
  // alias/desktop-bundle-signing-standby
  'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAElEsEnwE4i+YymSOFcQ1xuSH8HVleZxUcMMEOpc/Wj3pXZyQtCaylIPtke4A3+KAUIAe7bqXzDiv4qNd2NgwBAg==',
])

const ENTRY_FILE = 'orchestrator.js'
const MANIFEST_FILE = 'manifest.json'
const SIGNATURE_FILE = 'manifest.sig'
const STATE_FILE = 'state.json'
const MAX_FILE_BYTES = 64 * 1024 * 1024
const VERSION_PATTERN = /^[0-9A-Za-z][0-9A-Za-z.+_-]{0,63}$/
// orchestrator.js, or a path under ui/ whose segments never start with a dot (so never `..`), with
// no backslash and no drive letter
const FILE_PATTERN = /^(orchestrator\.js|ui(\/[0-9A-Za-z_@-][0-9A-Za-z._@-]*)+)$/

/**
 * The manifest a bundle's signature covers, or the reason it is not one. `files` names every file
 * with its sha256 and size; `builtAt` orders bundles, so one no newer than the shipped orchestrator
 * is never run and an old signed bundle cannot roll a newer app back.
 */
function parseManifest(text) {
  let value
  try {
    value = JSON.parse(text)
  } catch {
    return { ok: false, reason: 'manifest_not_json' }
  }
  const { format, version, shellAbi, builtAt, files } = value ?? {}
  if (format !== 1) return { ok: false, reason: 'manifest_format' }
  if (typeof version !== 'string' || !VERSION_PATTERN.test(version)) return { ok: false, reason: 'manifest_version' }
  if (!Number.isInteger(shellAbi)) return { ok: false, reason: 'manifest_shell_abi' }
  if (typeof builtAt !== 'string' || !Number.isFinite(Date.parse(builtAt))) return { ok: false, reason: 'manifest_built_at' }
  if (!files || typeof files !== 'object' || !files[ENTRY_FILE] || !files['ui/index.html']) {
    return { ok: false, reason: 'manifest_files' }
  }
  for (const [name, entry] of Object.entries(files)) {
    if (!FILE_PATTERN.test(name)) return { ok: false, reason: 'manifest_file_name' }
    if (typeof entry?.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(entry.sha256)) return { ok: false, reason: 'manifest_sha256' }
    if (!Number.isInteger(entry.size) || entry.size < 0 || entry.size > MAX_FILE_BYTES) return { ok: false, reason: 'manifest_size' }
  }
  return { ok: true, manifest: { format, version, shellAbi, builtAt, files } }
}

/**
 * Whether one of `publicKeys` signed the manifest: ECDSA P-256 over its SHA-256, DER-encoded, which is
 * what KMS's ECDSA_SHA_256 returns for that digest (MessageType DIGEST). Any other key type verifies
 * nothing.
 */
function signatureValid(manifestBytes, signature, publicKeys) {
  return publicKeys.some((key) => {
    try {
      const publicKey = crypto.createPublicKey({ key: Buffer.from(key, 'base64'), format: 'der', type: 'spki' })
      if (publicKey.asymmetricKeyType !== 'ec' || publicKey.asymmetricKeyDetails?.namedCurve !== 'prime256v1') return false
      return crypto.verify('sha256', manifestBytes, { key: publicKey, dsaEncoding: 'der' }, signature)
    } catch {
      return false // a malformed key or signature verifies nothing
    }
  })
}

/** Whether the manifest is signed by a trusted key, built for this shell, and newer than the shipped orchestrator. */
function verifyManifest({ manifestBytes, signature, publicKeys, shellAbi, shippedBuiltAt }) {
  if (!publicKeys.length) return { ok: false, reason: 'no_trusted_keys' }
  if (!signatureValid(manifestBytes, signature, publicKeys)) return { ok: false, reason: 'signature' }
  const parsed = parseManifest(manifestBytes.toString('utf8'))
  if (!parsed.ok) return parsed
  const { manifest } = parsed
  if (manifest.shellAbi !== shellAbi) return { ok: false, reason: 'shell_abi', manifest }
  const shipped = Date.parse(shippedBuiltAt ?? '')
  if (!Number.isFinite(shipped)) return { ok: false, reason: 'shipped_built_at_unknown', manifest }
  if (Date.parse(manifest.builtAt) <= shipped) return { ok: false, reason: 'not_newer', manifest }
  return { ok: true, manifest }
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

/** Whether `bytes` are exactly the file a verified manifest names. */
function fileMatches(entry, bytes) {
  return Boolean(entry) && bytes.length === entry.size && sha256(bytes) === entry.sha256
}

/**
 * Reads the bundle in `dir` for a launch: the manifest, orchestrator.js (verified over the bytes
 * returned, which are the bytes to run) and the size of every ui/ file, so a partial bundle is
 * refused here. ui/ contents are verified as they are served, against `uiFiles` (path → sha256,
 * relative to ui/).
 */
function readVerifiedBundle({ dir, fs, publicKeys, shellAbi, shippedBuiltAt }) {
  let manifestBytes, signature, bytes
  try {
    manifestBytes = fs.readFileSync(path.join(dir, MANIFEST_FILE))
    signature = Buffer.from(fs.readFileSync(path.join(dir, SIGNATURE_FILE), 'utf8').trim(), 'base64')
    bytes = fs.readFileSync(path.join(dir, ENTRY_FILE))
  } catch {
    return { ok: false, reason: 'missing_files' }
  }
  const verified = verifyManifest({ manifestBytes, signature, publicKeys, shellAbi, shippedBuiltAt })
  if (!verified.ok) return verified
  const { manifest } = verified
  if (!fileMatches(manifest.files[ENTRY_FILE], bytes)) return { ok: false, reason: 'entry_mismatch', manifest }
  const uiFiles = new Map()
  for (const [name, entry] of Object.entries(manifest.files)) {
    if (name === ENTRY_FILE) continue
    let size
    try {
      size = fs.statSync(path.join(dir, ...name.split('/'))).size
    } catch {
      size = -1
    }
    if (size !== entry.size) return { ok: false, reason: 'ui_incomplete', manifest }
    uiFiles.set(name.slice('ui/'.length), entry.sha256)
  }
  return { ok: true, manifest, bytes, uiFiles }
}

/** The `builtAt` the shipped orchestrator's build-info.json records, or null. */
function readShippedBuiltAt(fs, orchestratorDir) {
  try {
    const info = JSON.parse(fs.readFileSync(path.join(orchestratorDir, 'build-info.json'), 'utf8'))
    return typeof info.builtAt === 'string' ? info.builtAt : null
  } catch {
    return null
  }
}

/**
 * The bundles on disk and what launches have made of them. State is small and rewritten whole; a
 * torn or missing state file reads as no bundle, which only means the shipped orchestrator runs.
 */
function createBundleStore({ dir, fs, publicKeys = TRUSTED_BUNDLE_KEYS, shellAbi = ORCHESTRATOR_SHELL_ABI }) {
  const statePath = path.join(dir, STATE_FILE)
  function readState() {
    try {
      const state = JSON.parse(fs.readFileSync(statePath, 'utf8'))
      return {
        current: VERSION_PATTERN.test(state.current) ? state.current : null,
        bad: Array.isArray(state.bad) ? state.bad.filter((v) => typeof v === 'string') : [],
      }
    } catch {
      return { current: null, bad: [] }
    }
  }

  function update(change) {
    const state = readState()
    const result = change(state)
    fs.mkdirSync(dir, { recursive: true })
    const tmp = `${statePath}.${process.pid}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(state))
    fs.renameSync(tmp, statePath)
    return result
  }

  /**
   * The bundle failed a launch, is stale, or was revoked: it is never offered or installed again.
   * Returns whether it was not dropped already. Its files go at the next `candidate()`, before a
   * spawn: a revoked bundle may still be the one running, serving its ui/.
   */
  function drop(version) {
    return update((state) => {
      if (state.bad.includes(version)) return false
      state.bad.push(version)
      if (state.current === version) state.current = null
      return true
    })
  }

  return {
    /** The bundle to offer the next launch, as `{ version, dir }`, or null for the shipped one. */
    candidate({ shippedBuiltAt }) {
      if (!publicKeys.length) return null
      const { current, bad } = readState()
      for (const version of bad) fs.rmSync(path.join(dir, version), { recursive: true, force: true })
      if (!current) return null
      const bundleDir = path.join(dir, current)
      // Unverified, so only ever a reason to say no: the loader verifies whatever is offered. A full
      // app update leaves the old bundle behind, no newer than the new shipped orchestrator or built
      // for its old shell; dropping it here spares every later launch a rejection.
      let parsed
      try {
        parsed = parseManifest(fs.readFileSync(path.join(bundleDir, MANIFEST_FILE), 'utf8'))
      } catch {
        parsed = { ok: false }
      }
      const { manifest } = parsed
      if (!parsed.ok || manifest.shellAbi !== shellAbi || !(Date.parse(manifest.builtAt) > Date.parse(shippedBuiltAt ?? ''))) {
        drop(current)
        return null
      }
      return { version: current, dir: bundleDir }
    },

    /** Whether this version is already installed or was dropped. */
    known(version) {
      const { current, bad } = readState()
      return current === version || bad.includes(version)
    },

    drop,

    /**
     * Verifies a downloaded bundle (`files`: manifest name → bytes) and makes it the one offered
     * next. Files land in a scratch folder renamed into place, so a crash mid-write leaves no half
     * bundle behind `current`. Keeps only this bundle and the one offered before it.
     */
    install({ manifestBytes, signature, files, shippedBuiltAt }) {
      const verified = verifyManifest({ manifestBytes, signature, publicKeys, shellAbi, shippedBuiltAt })
      if (!verified.ok) return verified
      const { manifest } = verified
      if (readState().bad.includes(manifest.version)) return { ok: false, reason: 'known_bad', manifest }
      for (const [name, entry] of Object.entries(manifest.files)) {
        if (!fileMatches(entry, files.get(name) ?? Buffer.alloc(0))) return { ok: false, reason: 'file_mismatch', manifest }
      }
      const scratch = path.join(dir, `.incoming-${process.pid}`)
      fs.rmSync(scratch, { recursive: true, force: true })
      for (const name of Object.keys(manifest.files)) {
        const target = path.join(scratch, ...name.split('/'))
        fs.mkdirSync(path.dirname(target), { recursive: true })
        fs.writeFileSync(target, files.get(name))
      }
      fs.writeFileSync(path.join(scratch, MANIFEST_FILE), manifestBytes)
      fs.writeFileSync(path.join(scratch, SIGNATURE_FILE), signature.toString('base64'))
      const finalDir = path.join(dir, manifest.version)
      fs.rmSync(finalDir, { recursive: true, force: true })
      fs.renameSync(scratch, finalDir)
      const previous = update((state) => {
        const before = state.current
        state.current = manifest.version
        return before
      })
      for (const entry of fs.readdirSync(dir)) {
        if (entry !== STATE_FILE && entry !== manifest.version && entry !== previous) {
          fs.rmSync(path.join(dir, entry), { recursive: true, force: true })
        }
      }
      return { ok: true, manifest }
    },
  }
}

/**
 * One launch's verdict on the bundle it was offered (main.cjs). A failure before the launch has
 * stayed up `trialMs` past ready drops the bundle, whether the loader ran it or refused it: either
 * way the next start runs the shipped orchestrator, which is the safe answer to any doubt. After
 * that the bundle has passed and later failures are not held against it.
 */
function createBundleTrial({ store, bundle, trialMs = 60_000, timers = globalThis, report = () => {} }) {
  let atRisk = Boolean(bundle)
  let timer = null
  return {
    ready() {
      if (!atRisk) return
      timer = timers.setTimeout(() => {
        atRisk = false
        report('passed')
      }, trialMs)
      timer?.unref?.()
    },
    /** Returns whether this dropped the bundle, so the caller can retry on the shipped orchestrator. */
    failed(reason) {
      if (!atRisk) return false
      atRisk = false
      timers.clearTimeout(timer)
      store.drop(bundle.version)
      report('dropped', reason)
      return true
    },
  }
}

/**
 * Asks the feed for the newest bundle for this shell and installs it if it is new. The feed answers
 * JSON `{ revoked?, manifest?, signature?, baseUrl? }`: `revoked` lists versions to drop, the kill
 * switch for a bundle that boots but misbehaves (unsigned, since it can only send a client back to
 * the shipped orchestrator, at its next start); the rest offers a bundle (manifest and signature in
 * base64, each file at `baseUrl` + its manifest name). 204 or 404 means nothing to do. Never
 * throws: a failed check changes nothing.
 */
async function checkForBundle({ store, fetch, feedUrl, appVersion, platform, arch, installId = null, shippedBuiltAt }) {
  try {
    const url = new URL(feedUrl)
    url.searchParams.set('shellAbi', String(ORCHESTRATOR_SHELL_ABI))
    url.searchParams.set('appVersion', appVersion)
    url.searchParams.set('platform', `${platform}-${arch}`)
    // the stable per-install id the feed buckets a staged rollout by; a fresh install has none yet
    if (installId) url.searchParams.set('installId', installId)
    const res = await fetch(url, { headers: { accept: 'application/json' } })
    if (res.status === 204 || res.status === 404) return { status: 'none', revoked: [] }
    if (!res.ok) return { status: 'error', reason: `feed_${res.status}`, revoked: [] }
    const offer = (await res.json()) ?? {}
    const revoked = (Array.isArray(offer.revoked) ? offer.revoked : [])
      .filter((version) => typeof version === 'string' && VERSION_PATTERN.test(version) && store.drop(version))
    return { ...(offer.manifest ? await installOffer({ store, fetch, offer, url, shippedBuiltAt }) : { status: 'none' }), revoked }
  } catch (error) {
    return { status: 'error', reason: error?.message ?? String(error), revoked: [] }
  }
}

async function installOffer({ store, fetch, offer, url, shippedBuiltAt }) {
  const manifestBytes = Buffer.from(String(offer.manifest), 'base64')
  const parsed = parseManifest(manifestBytes.toString('utf8'))
  if (!parsed.ok) return { status: 'error', reason: parsed.reason }
  const { version, files: entries } = parsed.manifest
  if (store.known(version)) return { status: 'current', version }
  const baseUrl = new URL(String(offer.baseUrl), url)
  const files = new Map()
  for (const name of Object.keys(entries)) {
    const download = await fetch(new URL(name.split('/').map(encodeURIComponent).join('/'), baseUrl))
    if (!download.ok) return { status: 'error', reason: `download_${download.status}` }
    files.set(name, Buffer.from(await download.arrayBuffer()))
  }
  const signature = Buffer.from(String(offer.signature ?? ''), 'base64')
  const result = store.install({ manifestBytes, signature, files, shippedBuiltAt })
  return result.ok ? { status: 'installed', version } : { status: 'error', reason: result.reason }
}

/** The reason in the loader's line for a bundle it refused (orchestrator-loader.mjs), or null. */
function parseRejectedLine(line) {
  return /^\[orchestrator-bundle\] rejected .* \(([a-z_]+)\); running the shipped orchestrator$/.exec(line)?.[1] ?? null
}

module.exports = {
  ENTRY_FILE,
  MANIFEST_FILE,
  ORCHESTRATOR_SHELL_ABI,
  SIGNATURE_FILE,
  TRUSTED_BUNDLE_KEYS,
  checkForBundle,
  createBundleStore,
  createBundleTrial,
  parseRejectedLine,
  parseManifest,
  readShippedBuiltAt,
  readVerifiedBundle,
  verifyManifest,
}
