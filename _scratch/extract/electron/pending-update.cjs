/**
 * The Windows update this install has downloaded, and how far installing it got.
 *
 * On Windows nothing installs on quit (updater.cjs explains why). A downloaded update installs when
 * the app drives it: the in-app restart, or the next launch, before any window or the orchestrator
 * exists. This record is what that launch reads. It lives in userData, so it survives the install
 * it describes.
 *
 * `{ version, from, launchAttempts, started?: { via, at } }`:
 *   - `version` is on disk, downloaded while `from` was running;
 *   - `launchAttempts` counts the launches that tried to install it. One is the limit: an install
 *     that fails at launch would otherwise fail again at every launch, and the app would never open;
 *   - `started` is set as an installer is handed the update (`via` 'restart' or 'launch'), and read
 *     at the next launch to report whether it took.
 */

const fs = require('node:fs')

const FILE_NAME = 'pending-update.json'
const MAX_LAUNCH_ATTEMPTS = 1
const VIAS = new Set(['restart', 'launch'])

/** x.y.z, optionally -tag.N. Null for anything else. */
function parseVersion(value) {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(String(value ?? ''))
  if (!match) return null
  return { core: match.slice(1, 4).map(Number), pre: match[4] ?? null }
}

/** Semver order for the versions Desktop ships: a prerelease sorts before its release. */
function compareVersions(a, b) {
  const x = parseVersion(a)
  const y = parseVersion(b)
  if (!x || !y) return null
  for (let i = 0; i < 3; i++) if (x.core[i] !== y.core[i]) return x.core[i] < y.core[i] ? -1 : 1
  if (x.pre === y.pre) return 0
  if (x.pre === null) return 1
  if (y.pre === null) return -1
  const p = x.pre.split('.')
  const q = y.pre.split('.')
  for (let i = 0; i < Math.max(p.length, q.length); i++) {
    if (p[i] === undefined) return -1
    if (q[i] === undefined) return 1
    if (p[i] === q[i]) continue
    const [m, n] = [Number(p[i]), Number(q[i])]
    const numeric = /^\d+$/.test(p[i]) && /^\d+$/.test(q[i])
    if (numeric) return m < n ? -1 : 1
    return p[i] < q[i] ? -1 : 1
  }
  return 0
}

/** The record, or null if there is none or it is not one this build wrote. */
function readPending(file, fsImpl = fs) {
  let value
  try {
    value = JSON.parse(fsImpl.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
  if (!value || typeof value !== 'object' || !parseVersion(value.version)) return null
  const started =
    value.started && VIAS.has(value.started.via) && Number.isFinite(value.started.at)
      ? { via: value.started.via, at: value.started.at }
      : null
  return {
    version: value.version,
    from: parseVersion(value.from) ? value.from : null,
    launchAttempts: Number.isInteger(value.launchAttempts) && value.launchAttempts > 0 ? value.launchAttempts : 0,
    ...(started ? { started } : {}),
  }
}

/** Best effort: a record that cannot be written costs one launch install, never the app. */
function writePending(file, record, fsImpl = fs) {
  try {
    if (record) fsImpl.writeFileSync(file, JSON.stringify(record))
    else fsImpl.rmSync(file, { force: true })
  } catch (error) {
    console.warn('[updater] could not record the pending update:', error?.message || error)
  }
}

/** `version` finished downloading while `from` runs. The same version keeps its attempts. */
function downloaded(previous, { version, from }) {
  const same = previous?.version === version
  return { version, from, launchAttempts: same ? previous.launchAttempts : 0 }
}

/** An installer is being handed the update. */
function installStarted(previous, { via, at }) {
  return previous ? { ...previous, started: { via, at } } : null
}

/**
 * What a launch running `currentVersion` does with the record:
 *   - `next`: the record to keep (null removes it);
 *   - `install`: hand the downloaded update to its installer before anything else starts;
 *   - `report`: how the last install it started went, once per start.
 */
function atLaunch(record, currentVersion, now = Date.now()) {
  if (!record) return { next: null, install: false, report: null }
  const order = compareVersions(record.version, currentVersion)
  const installed = order === null || order <= 0
  const report = record.started
    ? {
        outcome: installed && order === 0 ? 'installed' : installed ? 'superseded' : 'not_installed',
        via: record.started.via,
        from_version: record.from,
        to_version: record.version,
        minutes: Math.max(0, Math.round((now - record.started.at) / 60_000)),
      }
    : null
  // done, or replaced by something at least as new (a download from the website)
  if (installed) return { next: null, install: false, report }
  const { started: _reported, ...rest } = record
  if (record.launchAttempts >= MAX_LAUNCH_ATTEMPTS) return { next: rest, install: false, report }
  return { next: { ...rest, launchAttempts: record.launchAttempts + 1 }, install: true, report }
}

module.exports = {
  FILE_NAME,
  MAX_LAUNCH_ATTEMPTS,
  atLaunch,
  compareVersions,
  downloaded,
  installStarted,
  readPending,
  writePending,
}
