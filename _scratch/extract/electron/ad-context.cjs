'use strict'

/**
 * Raw window, display and power state for the ad request's `clientContext`
 * (common/src/types/ad-client-context.ts). Electron main is the only process
 * that can read any of this; the renderer asks over `ads:context`, buckets the
 * values with the helpers in that contract, and only the buckets leave the
 * machine. Raw values cross IPC and nothing else.
 *
 * Every field is OPTIONAL in practice. Each one is read on its own and dropped
 * when its read throws or returns something of the wrong type, so a destroyed
 * window, a pre-ready `screen`, or an OS that cannot answer a power query costs
 * that one field and never the reply. Absent means unknown, never false/zero:
 * the contract reads it the same way. `read` never throws, so nothing crosses
 * IPC as a rejection.
 *
 * Cheap by construction: every read is an in-memory Electron getter except
 * editor detection, which stats the filesystem and is therefore cached for
 * EDITOR_CACHE_TTL_MS.
 *
 * No top-level `require('electron')`: the Electron objects and the clock are
 * injected, so this unit-tests under Bun.
 *
 * @typedef {'vscode' | 'cursor' | 'zed'} AdEditorId
 * @typedef {{
 *   focused?: boolean,
 *   maximized?: boolean,
 *   fullscreen?: boolean,
 *   widthDip?: number,
 *   displays?: number,
 *   onPrimary?: boolean,
 *   idleSeconds?: number,
 *   locked?: boolean,
 *   onBattery?: boolean,
 *   editors?: AdEditorId[],
 *   minimized?: boolean,
 *   scaleFactor?: number,
 *   zoomPercent?: number,
 *   thermal?: 'nominal' | 'fair' | 'serious' | 'critical',
 *   gpu?: string,
 *   launchAtLogin?: boolean,
 *   appUptimeSeconds?: number,
 *   resumedSecondsAgo?: number | null,
 *   channel?: 'stable' | 'dev',
 *   installMethod?: 'dmg' | 'exe' | 'appimage' | 'deb' | 'other',
 *   electronVersion?: string,
 *   tray?: boolean,
 *   themeSource?: 'system' | 'light' | 'dark',
 * }} RawAdWindowContext
 *
 * Wave 2 (COD-757) adds window minimized/scale/zoom, the thermal state, the GPU VENDOR id (never
 * the device or renderer string), the login item, app uptime, time since the last resume from
 * sleep, and the install facts. `gpu` is the active device's PCI vendor id plus Electron's
 * vendor string, which the renderer reduces to a vendor class with `gpuVendorOf`; it never leaves
 * the machine as-is.
 */

/** Same closed vocabulary, same order, as `EDITORS` in the contract. */
const AD_EDITOR_IDS = Object.freeze(['vscode', 'cursor', 'zed'])

/** Editor detection stats the filesystem; recompute it at most this often. */
const EDITOR_CACHE_TTL_MS = 10 * 60_000

/** The thermal states the contract's `THERMAL_STATES` accepts; macOS's 'unknown' (and anything else) is absent. */
const THERMAL_STATES = Object.freeze(['nominal', 'fair', 'serious', 'critical'])

/** Platforms where Electron's login item settings mean anything. */
const LOGIN_ITEM_PLATFORMS = Object.freeze(['darwin', 'win32'])

/** Platforms whose `detectOpenTargets` editors reach the ad context. Linux's fixed-path detection stays out of it. */
const EDITOR_DETECTION_PLATFORMS = Object.freeze(['darwin', 'win32'])

function attempt(read) {
  try {
    return read()
  } catch {
    return undefined
  }
}

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value)
}

/**
 * The closed editor list from a `detectOpenTargets()` result: canonical order,
 * deduped, everything that is not one of the three editors dropped.
 *
 * @param {unknown} targets
 * @returns {AdEditorId[] | undefined} undefined when `targets` is not an array
 */
function editorIdsFromTargets(targets) {
  if (!Array.isArray(targets)) return undefined
  const found = new Set()
  for (const target of targets) {
    const id = typeof target === 'string' ? target : target?.id
    if (typeof id === 'string') found.add(id)
  }
  return AD_EDITOR_IDS.filter((id) => found.has(id))
}

/**
 * A `detectEditors` for main: `undefined` (unknown) outside
 * EDITOR_DETECTION_PLATFORMS, so Linux reports "no editors field" rather than
 * a partial list from a few fixed install paths.
 *
 * @param {{ platform?: string, detectOpenTargets: () => unknown }} deps
 * @returns {() => AdEditorId[] | undefined}
 */
function installedEditorDetector({ platform = process.platform, detectOpenTargets }) {
  return () =>
    EDITOR_DETECTION_PLATFORMS.includes(platform) ? editorIdsFromTargets(detectOpenTargets()) : undefined
}

/**
 * Remembers the last detection for `ttlMs`. A failed or unknown detection is
 * remembered too, so a detector that throws is retried once per TTL rather
 * than on every ad request; a failure after a success keeps serving the last
 * good answer until the next retry.
 *
 * @param {() => unknown} detectEditors
 * @param {number} [ttlMs]
 */
function createEditorCache(detectEditors, ttlMs = EDITOR_CACHE_TTL_MS) {
  /** @type {AdEditorId[] | undefined} */
  let value
  let checked = false
  let checkedAt = Number.NEGATIVE_INFINITY

  return {
    /** @param {number | undefined} now a broken clock keeps the cached answer rather than re-detecting per call */
    get(now) {
      // A clock that went backwards counts as stale, so a wall-clock jump cannot pin the cache for good.
      const fresh = checked && (!isFiniteNumber(now) || (now >= checkedAt && now - checkedAt < ttlMs))
      if (!fresh) {
        const detected = attempt(() => editorIdsFromTargets(detectEditors()))
        if (detected !== undefined) value = detected
        checked = true
        if (isFiniteNumber(now)) checkedAt = now
      }
      return value ? [...value] : undefined
    },
  }
}

/**
 * The active GPU's vendor id as `0x106b Apple`, from `app.getGPUInfo('basic')`. The GPU process
 * answers asynchronously, so this is read ONCE, lazily, on the first ad context request and the
 * answer (or its failure) is kept for the life of the process: the first request goes without
 * and every later one carries it. Only the vendor id and vendor string are kept; the device id
 * and the device/driver strings are never read out of the reply.
 *
 * @param {() => Promise<any> | any} getGpuInfo
 */
function createGpuVendorCache(getGpuInfo) {
  /** @type {string | undefined} */
  let value
  let started = false
  return {
    get() {
      if (!started) {
        started = true
        try {
          Promise.resolve(getGpuInfo())
            .then((info) => {
              const devices = Array.isArray(info?.gpuDevice) ? info.gpuDevice : []
              const device = devices.find((d) => d?.active) ?? devices[0]
              const id = device?.vendorId
              const vendorString = typeof device?.vendorString === 'string' ? device.vendorString.slice(0, 32) : ''
              if (isFiniteNumber(id) && id > 0) value = `0x${id.toString(16)} ${vendorString}`.trim()
              else if (vendorString) value = vendorString
            })
            .catch(() => {})
        } catch {
          // no GPU info on this platform: unknown for good
        }
      }
      return value
    },
  }
}

/**
 * When the machine last woke from sleep. Installed at boot (after ready), so a resume before the
 * first ad request still counts; `null` is a known "has not slept since launch".
 *
 * @param {{ powerMonitor?: any, now?: () => number }} deps
 */
function createResumeClock({ powerMonitor, now = Date.now } = {}) {
  /** @type {number | null} */
  let lastResumeAt = null
  let watching = false
  try {
    if (typeof powerMonitor?.on === 'function') {
      powerMonitor.on('resume', () => {
        const at = attempt(now)
        if (isFiniteNumber(at)) lastResumeAt = at
      })
      watching = true
    }
  } catch {
    watching = false
  }
  return {
    /** @returns {number | null | undefined} seconds since the last resume; null never; undefined unknown */
    secondsAgo() {
      if (!watching) return undefined
      if (lastResumeAt === null) return null
      const at = attempt(now)
      return isFiniteNumber(at) ? Math.max(0, (at - lastResumeAt) / 1000) : undefined
    },
  }
}

/**
 * How this copy of the app was installed, from where it runs. Only a packaged build has an
 * installer; an unpackaged (dev) launch is absent.
 *
 * @param {{ isPackaged: boolean, platform: string, env: Record<string, string | undefined>, resourcesPath?: string }} facts
 * @returns {'dmg' | 'exe' | 'appimage' | 'deb' | 'other' | undefined}
 */
function installMethodOf({ isPackaged, platform, env, resourcesPath }) {
  if (!isPackaged) return undefined
  if (platform === 'darwin') return 'dmg'
  if (platform === 'win32') return 'exe'
  if (platform === 'linux') {
    if (env.APPIMAGE) return 'appimage'
    if (typeof resourcesPath === 'string' && /^\/(opt|usr)\//.test(resourcesPath)) return 'deb'
  }
  return 'other'
}

/**
 * @param {{
 *   screen?: any,
 *   powerMonitor?: any,
 *   detectEditors?: () => unknown,
 *   now?: () => number,
 *   editorTtlMs?: number,
 *   getGpuInfo?: () => Promise<any> | any,
 *   getLoginItemSettings?: () => any,
 *   platform?: string,
 *   processUptime?: () => number,
 *   resumeClock?: { secondsAgo(): number | null | undefined },
 *   nativeTheme?: any,
 *   appFacts?: {
 *     channel?: 'stable' | 'dev',
 *     installMethod?: 'dmg' | 'exe' | 'appimage' | 'deb' | 'other',
 *     electronVersion?: string,
 *     tray?: boolean,
 *   },
 * }} deps
 */
function createAdContextReader({
  screen,
  powerMonitor,
  detectEditors,
  now = Date.now,
  editorTtlMs,
  getGpuInfo,
  getLoginItemSettings,
  platform = process.platform,
  processUptime,
  resumeClock,
  nativeTheme,
  appFacts = {},
} = {}) {
  const editors = typeof detectEditors === 'function' ? createEditorCache(detectEditors, editorTtlMs) : null
  const gpu = typeof getGpuInfo === 'function' ? createGpuVendorCache(getGpuInfo) : null

  /**
   * @param {any} win the BrowserWindow that sent the request; may be null or destroyed
   * @returns {RawAdWindowContext}
   */
  function read(win) {
    /** @type {RawAdWindowContext} */
    const context = {}
    const setBoolean = (key, value) => {
      if (typeof value === 'boolean') context[key] = value
    }
    const setNumber = (key, value) => {
      if (isFiniteNumber(value) && value >= 0) context[key] = value
    }

    try {
      const usable = win != null && attempt(() => win.isDestroyed()) !== true
      if (usable) {
        setBoolean('minimized', attempt(() => win.isMinimized()))
        setNumber('scaleFactor', attempt(() => screen.getDisplayMatching(win.getBounds())?.scaleFactor))
        setNumber('zoomPercent', attempt(() => win.webContents.getZoomFactor() * 100))
        setBoolean('focused', attempt(() => win.isFocused()))
        setBoolean('maximized', attempt(() => win.isMaximized()))
        setBoolean('fullscreen', attempt(() => win.isFullScreen()))
        setNumber('widthDip', attempt(() => win.getContentSize()[0]))
        setBoolean(
          'onPrimary',
          attempt(() => {
            const matching = screen.getDisplayMatching(win.getBounds())
            const primary = screen.getPrimaryDisplay()
            if (matching?.id == null || primary?.id == null) return undefined
            return matching.id === primary.id
          }),
        )
      }

      setNumber(
        'displays',
        attempt(() => {
          const all = screen.getAllDisplays()
          return Array.isArray(all) ? all.length : undefined
        }),
      )
      setNumber('idleSeconds', attempt(() => powerMonitor.getSystemIdleTime()))
      setBoolean(
        'locked',
        attempt(() => {
          // 'unknown' (some Linux desktops) is not "unlocked": leave the field out.
          const state = powerMonitor.getSystemIdleState(1)
          if (state === 'locked') return true
          if (state === 'active' || state === 'idle') return false
          return undefined
        }),
      )
      setBoolean(
        'onBattery',
        attempt(() =>
          typeof powerMonitor.isOnBatteryPower === 'function'
            ? powerMonitor.isOnBatteryPower()
            : powerMonitor.onBatteryPower,
        ),
      )

      if (editors) {
        const installed = editors.get(attempt(now))
        if (installed) context.editors = installed
      }

      const thermal = attempt(() => powerMonitor.getCurrentThermalState())
      if (THERMAL_STATES.includes(thermal)) context.thermal = thermal
      const gpuId = gpu ? attempt(() => gpu.get()) : undefined
      if (typeof gpuId === 'string' && gpuId) context.gpu = gpuId
      if (LOGIN_ITEM_PLATFORMS.includes(platform) && typeof getLoginItemSettings === 'function') {
        setBoolean('launchAtLogin', attempt(() => getLoginItemSettings()?.openAtLogin))
      }
      if (typeof processUptime === 'function') setNumber('appUptimeSeconds', attempt(processUptime))
      if (resumeClock) {
        const ago = attempt(() => resumeClock.secondsAgo())
        if (ago === null) context.resumedSecondsAgo = null
        else setNumber('resumedSecondsAgo', ago)
      }
      const themeSource = attempt(() => nativeTheme.themeSource)
      if (themeSource === 'system' || themeSource === 'light' || themeSource === 'dark') context.themeSource = themeSource
      if (appFacts.channel) context.channel = appFacts.channel
      if (appFacts.installMethod) context.installMethod = appFacts.installMethod
      if (typeof appFacts.electronVersion === 'string') context.electronVersion = appFacts.electronVersion
      if (typeof appFacts.tray === 'boolean') context.tray = appFacts.tray
    } catch {
      // Unreachable in practice (every read is guarded); whatever was read so far still goes back.
    }
    return context
  }

  return { read }
}

module.exports = {
  AD_EDITOR_IDS,
  EDITOR_CACHE_TTL_MS,
  createAdContextReader,
  createResumeClock,
  installMethodOf,
  editorIdsFromTargets,
  installedEditorDetector,
}
