'use strict'

/**
 * Why each app window's page loaded, for the renderer's boot report (src/ui/boot-report.ts).
 *
 * A page that boots from scratch mid-session looks the same on screen whichever way it happened:
 * a `location.reload()` in the page, the Reload App menu item, the crash dialog's reload, or the
 * main window closing and a new one opening in its place. Only main can tell those apart, because
 * it is the one that creates windows and starts its own loads, so it keeps the record and the
 * renderer asks for it once it is up. Nothing here leaves the machine on its own.
 *
 * Keyed by webContents in a WeakMap, so a destroyed window's record goes with it. No
 * `require('electron')`: the clock is injected and callers pass plain webContents, so this
 * unit-tests under Bun.
 *
 * @typedef {'main' | 'main-reopened' | 'thread'} WindowKind
 * @typedef {'first-load' | 'page' | 'menu-reload' | 'crash-dialog-reload'} LoadInitiator
 *   `page` is any load main did not start: the page reloading itself, or Chromium doing it.
 */

/** @param {{ now?: () => number }} [deps] */
function createWindowLoads({ now = Date.now } = {}) {
  /** @type {WeakMap<object, { kind: WindowKind, createdAt: number, appLoads: number, pending: LoadInitiator | null, lastLoadAt: number | null, previousLoadAt: number | null, initiator: LoadInitiator | null }>} */
  const windows = new WeakMap()
  /** @type {{ at: number, source: 'app' | 'native' } | null} */
  let lastMainClosed = null

  return {
    /** @param {object} webContents @param {WindowKind} kind */
    track(webContents, kind) {
      windows.set(webContents, {
        kind,
        createdAt: now(),
        appLoads: 0,
        pending: null,
        lastLoadAt: null,
        previousLoadAt: null,
        initiator: null,
      })
    },

    /** Main is about to load this window's page itself. @param {object} webContents @param {LoadInitiator} initiator */
    initiating(webContents, initiator) {
      const record = windows.get(webContents)
      if (record) record.pending = initiator
    },

    /** A main-frame, cross-document navigation to the app's own page started. @param {object} webContents */
    appNavigationStarted(webContents) {
      const record = windows.get(webContents)
      if (!record) return
      record.appLoads += 1
      record.previousLoadAt = record.lastLoadAt
      record.lastLoadAt = now()
      record.initiator = record.pending ?? (record.appLoads === 1 ? 'first-load' : 'page')
      record.pending = null
    },

    /** The main window closed without the app quitting. @param {'app' | 'native'} source */
    mainClosed(source) {
      lastMainClosed = { at: now(), source }
    },

    /** What the renderer reports alongside its own view of the boot; null for an untracked window. */
    info(webContents) {
      const record = windows.get(webContents)
      if (!record) return null
      const at = now()
      return {
        windowKind: record.kind,
        windowAgeMs: Math.max(0, at - record.createdAt),
        appLoads: record.appLoads,
        ...(record.initiator ? { loadInitiator: record.initiator } : {}),
        ...(record.previousLoadAt === null ? {} : { previousLoadAgeMs: Math.max(0, at - record.previousLoadAt) }),
        ...(record.kind === 'main-reopened' && lastMainClosed
          ? { mainClosedAgoMs: Math.max(0, at - lastMainClosed.at), mainCloseSource: lastMainClosed.source }
          : {}),
      }
    },
  }
}

module.exports = { createWindowLoads }
