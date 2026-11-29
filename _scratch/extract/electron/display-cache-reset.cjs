'use strict'

const path = require('node:path')

// Settings > General > Diagnose > Clear display caches. Chromium keeps its compiled shaders and
// GPU state in these folders while the app runs, so they cannot be moved now: the repair marks
// them, the next launch moves them into a backup folder before Chromium opens them, and Chromium
// rebuilds them. The web and code caches of the open sessions are cleared at once through
// Electron. Undo before the restart cancels the mark; after it, undo puts the backup back on the
// following launch.
const GRAPHICS_CACHE_DIRS = ['GPUCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'GrShaderCache', 'ShaderCache']
const UNDO_REF = 'native:display-caches'
const AUTOMATIC_INTERVAL_MS = 24 * 60 * 60 * 1000

function createDisplayCacheReset({ userData, fs }) {
  const resetMarker = path.join(userData, 'display-cache-reset.json')
  const restoreMarker = path.join(userData, 'display-cache-restore.json')
  const backupDir = path.join(userData, 'display-cache-backup')
  const automaticMarker = path.join(userData, 'display-cache-automatic.json')

  async function clear(sessions) {
    try {
      fs.rmSync(restoreMarker, { force: true })
      fs.writeFileSync(resetMarker, JSON.stringify({ requestedAt: Date.now() }))
    } catch {
      return { ok: false, message: 'Freebuff could not save the request. Nothing was changed.' }
    }
    for (const session of sessions) {
      try {
        await session.clearCache()
        await session.clearCodeCaches({})
      } catch { /* a session that closed meanwhile has nothing to clear */ }
    }
    return {
      ok: true,
      message: 'Web and code caches are cleared. Graphics caches are moved to a backup folder the next time Freebuff starts, so restart it to finish.',
      undoRef: UNDO_REF,
    }
  }

  function undo() {
    try {
      if (fs.existsSync(resetMarker)) {
        fs.rmSync(resetMarker, { force: true })
        return { ok: true, message: 'Cancelled. The graphics caches stay as they are.' }
      }
      if (fs.existsSync(backupDir)) {
        fs.writeFileSync(restoreMarker, JSON.stringify({ requestedAt: Date.now() }))
        return { ok: true, message: 'The previous graphics caches come back the next time Freebuff starts.' }
      }
    } catch { /* fall through */ }
    return { ok: false, message: 'There is nothing left to undo.' }
  }

  /**
   * The same reset, asked for by the app itself when the GPU process crashes: a damaged shader or
   * graphics cache is the cause of that it can fix, and clearing one costs a slower first paint.
   * At most once a day, so a GPU that crashes for another reason (a driver) does not clear its
   * caches on every launch. Never throws.
   */
  function scheduleAfterGpuCrash(now = Date.now()) {
    try {
      if (fs.existsSync(resetMarker)) return false
      let last = null
      try { last = Number(JSON.parse(fs.readFileSync(automaticMarker, 'utf8')).at) } catch { /* never */ }
      if (Number.isFinite(last) && now - last < AUTOMATIC_INTERVAL_MS) return false
      fs.writeFileSync(automaticMarker, JSON.stringify({ at: now }))
      fs.rmSync(restoreMarker, { force: true })
      fs.writeFileSync(resetMarker, JSON.stringify({ requestedAt: now, automatic: true }))
      return true
    } catch {
      return false
    }
  }

  /** Runs before the app is ready, so Chromium has not opened these folders yet. Never throws. */
  function applyAtStartup() {
    try {
      if (fs.existsSync(resetMarker)) {
        fs.rmSync(backupDir, { recursive: true, force: true })
        fs.mkdirSync(backupDir, { recursive: true })
        for (const name of GRAPHICS_CACHE_DIRS) {
          const from = path.join(userData, name)
          if (fs.existsSync(from)) fs.renameSync(from, path.join(backupDir, name))
        }
        fs.rmSync(resetMarker, { force: true })
        return 'reset'
      }
      if (fs.existsSync(restoreMarker)) {
        for (const name of GRAPHICS_CACHE_DIRS) {
          const from = path.join(backupDir, name)
          if (!fs.existsSync(from)) continue
          fs.rmSync(path.join(userData, name), { recursive: true, force: true })
          fs.renameSync(from, path.join(userData, name))
        }
        fs.rmSync(restoreMarker, { force: true })
        return 'restored'
      }
    } catch { /* a cache the app cannot move is rebuilt or kept; never block startup */ }
    return null
  }

  return { clear, undo, applyAtStartup, scheduleAfterGpuCrash, UNDO_REF }
}

module.exports = { createDisplayCacheReset, GRAPHICS_CACHE_DIRS }
