'use strict'
/**
 * Chromium's rebuildable caches, cleared on the first launch of a new app version.
 *
 * Shader and compiled-code caches written by the previous Electron/Chromium build can outlive an
 * update and leave a blank or white window, flicker, or an old interface. Chromium rebuilds each
 * of these on demand, so dropping them costs one slower first paint. Only these four names are
 * ever touched: never `Local Storage`, `IndexedDB`, `Preferences`, cookies or anything else in
 * the profile, which hold chats, sign-in and settings.
 *
 * Each cache is renamed aside first, which is atomic and fails cleanly if something still holds
 * it, then removed in the background so startup does not wait on a large delete. Runs before any
 * window exists and after the single-instance lock, so no process of ours has them open.
 */
const fs = require('node:fs')
const path = require('node:path')

const REBUILDABLE_CACHES = ['GPUCache', 'Code Cache', 'DawnGraphiteCache', 'DawnWebGPUCache']
const ASIDE_SUFFIX = '.freebuff-stale'

/** Whether this launch runs a different version than the last one recorded for the profile. */
function versionChanged(previousRecord, currentVersion) {
  return !!currentVersion && previousRecord?.currentVersion !== currentVersion
}

/**
 * Moves each cache aside and removes it. Resolves to the names cleared; never throws.
 * `log` gets one line saying what was cleared (or that nothing was there).
 */
function clearStaleCaches({ userData, fsImpl = fs, log = (line) => console.info(line) }) {
  const cleared = []
  for (const name of REBUILDABLE_CACHES) {
    const dir = path.join(userData, name)
    const aside = dir + ASIDE_SUFFIX
    try {
      // what an earlier launch could not finish removing, which the rename below needs gone
      if (fsImpl.existsSync(aside)) fsImpl.rmSync(aside, { recursive: true, force: true })
      if (!fsImpl.existsSync(dir)) continue
      fsImpl.renameSync(dir, aside)
      cleared.push(name)
    } catch (error) {
      log(`[caches] could not clear ${name}: ${error?.code || error?.message || error}`)
    }
  }
  log(
    cleared.length
      ? `[caches] new app version: cleared ${cleared.join(', ')}`
      : '[caches] new app version: no rebuildable caches to clear',
  )
  const removals = cleared.map((name) =>
    fsImpl.promises.rm(path.join(userData, name) + ASIDE_SUFFIX, { recursive: true, force: true }),
  )
  return Promise.allSettled(removals).then(() => cleared)
}

module.exports = { ASIDE_SUFFIX, REBUILDABLE_CACHES, clearStaleCaches, versionChanged }
