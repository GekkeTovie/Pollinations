/**
 * The reader behind `ads:context`. What is worth pinning: every field comes from the Electron
 * getter it is documented to come from, any single failed read drops that field and nothing
 * else (the IPC reply never rejects), and editor detection, the only filesystem work, runs
 * at most once per TTL.
 *
 * The clock is a parameter rather than a real one, so the TTL cases are exact.
 */

import { describe, expect, test } from 'bun:test'
import { createRequire } from 'node:module'

type RawAdWindowContext = {
  focused?: boolean
  maximized?: boolean
  fullscreen?: boolean
  widthDip?: number
  displays?: number
  onPrimary?: boolean
  idleSeconds?: number
  locked?: boolean
  onBattery?: boolean
  editors?: ('vscode' | 'cursor' | 'zed')[]
  minimized?: boolean
  scaleFactor?: number
  zoomPercent?: number
  thermal?: string
  gpu?: string
  launchAtLogin?: boolean
  appUptimeSeconds?: number
  resumedSecondsAgo?: number | null
  channel?: string
  installMethod?: string
  electronVersion?: string
  tray?: boolean
  themeSource?: string
}

const require_ = createRequire(import.meta.url)
const {
  AD_EDITOR_IDS,
  EDITOR_CACHE_TTL_MS,
  createAdContextReader,
  createResumeClock,
  editorIdsFromTargets,
  installMethodOf,
  installedEditorDetector,
} = require_('./ad-context.cjs') as {
  AD_EDITOR_IDS: readonly string[]
  EDITOR_CACHE_TTL_MS: number
  createAdContextReader: (deps?: {
    screen?: unknown
    powerMonitor?: unknown
    detectEditors?: () => unknown
    now?: () => number
    editorTtlMs?: number
    getGpuInfo?: () => unknown
    getLoginItemSettings?: () => unknown
    platform?: string
    processUptime?: () => number
    resumeClock?: { secondsAgo(): number | null | undefined }
    nativeTheme?: unknown
    appFacts?: Record<string, unknown>
  }) => { read(win: unknown): RawAdWindowContext }
  createResumeClock: (deps: { powerMonitor?: unknown; now?: () => number }) => {
    secondsAgo(): number | null | undefined
  }
  installMethodOf: (facts: {
    isPackaged: boolean
    platform: string
    env: Record<string, string | undefined>
    resourcesPath?: string
  }) => string | undefined
  editorIdsFromTargets: (targets: unknown) => string[] | undefined
  installedEditorDetector: (deps: {
    platform?: string
    detectOpenTargets: () => unknown
  }) => () => string[] | undefined
}

const PRIMARY = { id: 1, bounds: { x: 0, y: 0, width: 1728, height: 1117 } }
const SECONDARY = { id: 2, bounds: { x: 1728, y: 0, width: 2560, height: 1440 } }

function fakeWindow(overrides: Record<string, unknown> = {}) {
  return {
    isDestroyed: () => false,
    isFocused: () => true,
    isMaximized: () => false,
    isFullScreen: () => false,
    getContentSize: () => [1440, 872],
    getBounds: () => ({ x: 10, y: 10, width: 1440, height: 900 }),
    ...overrides,
  }
}

function fakeScreen(overrides: Record<string, unknown> = {}) {
  return {
    getAllDisplays: () => [PRIMARY, SECONDARY],
    getPrimaryDisplay: () => PRIMARY,
    getDisplayMatching: () => PRIMARY,
    ...overrides,
  }
}

function fakePowerMonitor(overrides: Record<string, unknown> = {}) {
  return {
    getSystemIdleTime: () => 42,
    getSystemIdleState: () => 'active',
    isOnBatteryPower: () => true,
    ...overrides,
  }
}

const boom = () => {
  throw new Error('boom')
}

function reader(overrides: Parameters<typeof createAdContextReader>[0] = {}) {
  return createAdContextReader({
    screen: fakeScreen(),
    powerMonitor: fakePowerMonitor(),
    detectEditors: () => ['cursor', 'vscode'],
    now: () => 1_000_000,
    ...overrides,
  })
}

describe('every field', () => {
  test('is read from its Electron getter', () => {
    expect(reader().read(fakeWindow())).toEqual({
      focused: true,
      maximized: false,
      fullscreen: false,
      widthDip: 1440,
      displays: 2,
      onPrimary: true,
      idleSeconds: 42,
      locked: false,
      onBattery: true,
      editors: ['vscode', 'cursor'],
    })
  })

  test('reflects the other value of every boolean', () => {
    const context = reader({
      screen: fakeScreen({ getDisplayMatching: () => SECONDARY, getAllDisplays: () => [PRIMARY] }),
      powerMonitor: fakePowerMonitor({
        getSystemIdleState: () => 'locked',
        isOnBatteryPower: () => false,
        getSystemIdleTime: () => 0,
      }),
      detectEditors: () => [],
    }).read(
      fakeWindow({ isFocused: () => false, isMaximized: () => true, isFullScreen: () => true }),
    )
    expect(context).toEqual({
      focused: false,
      maximized: true,
      fullscreen: true,
      widthDip: 1440,
      displays: 1,
      onPrimary: false,
      idleSeconds: 0,
      locked: true,
      onBattery: false,
      editors: [],
    })
  })

  test('asks for the idle state with a 1s threshold', () => {
    const thresholds: unknown[] = []
    reader({
      powerMonitor: fakePowerMonitor({
        getSystemIdleState: (threshold: unknown) => {
          thresholds.push(threshold)
          return 'idle'
        },
      }),
    }).read(fakeWindow())
    expect(thresholds).toEqual([1])
  })

  test('matches the display against the sending window', () => {
    const bounds = { x: 2000, y: 100, width: 800, height: 600 }
    let matched: unknown
    const context = reader({
      screen: fakeScreen({
        getDisplayMatching: (rect: unknown) => {
          matched = rect
          return SECONDARY
        },
      }),
    }).read(fakeWindow({ getBounds: () => bounds }))
    expect(matched).toEqual(bounds)
    expect(context.onPrimary).toBe(false)
  })

  test('reads the onBatteryPower property where the method is absent', () => {
    const context = reader({
      powerMonitor: { ...fakePowerMonitor({ isOnBatteryPower: undefined }), onBatteryPower: false },
    }).read(fakeWindow())
    expect(context.onBattery).toBe(false)
  })
})

describe('partial failure', () => {
  test('a throwing getter drops that field and only that field', () => {
    const context = reader({
      screen: fakeScreen({ getDisplayMatching: boom }),
      powerMonitor: fakePowerMonitor({ getSystemIdleTime: boom }),
    }).read(fakeWindow({ isMaximized: boom, getContentSize: boom }))
    expect(context).toEqual({
      focused: true,
      fullscreen: false,
      displays: 2,
      locked: false,
      onBattery: true,
      editors: ['vscode', 'cursor'],
    })
  })

  test('every read failing still returns, as an empty object', () => {
    const everything = new Proxy({}, { get: () => boom })
    const context = reader({
      screen: everything,
      powerMonitor: everything,
      detectEditors: boom,
      now: boom,
    }).read(everything)
    expect(context).toEqual({})
  })

  test('no window, or a destroyed one, still reports system state', () => {
    for (const win of [null, undefined, fakeWindow({ isDestroyed: () => true })]) {
      expect(reader().read(win)).toEqual({
        displays: 2,
        idleSeconds: 42,
        locked: false,
        onBattery: true,
        editors: ['vscode', 'cursor'],
      })
    }
  })

  test('missing Electron modules (pre-ready) drop their fields', () => {
    const context = createAdContextReader({}).read(fakeWindow())
    expect(context).toEqual({
      focused: true,
      maximized: false,
      fullscreen: false,
      widthDip: 1440,
    })
  })

  test('wrong-typed values are dropped rather than passed on', () => {
    const context = reader({
      screen: fakeScreen({ getAllDisplays: () => 'two', getPrimaryDisplay: () => ({}) }),
      powerMonitor: fakePowerMonitor({
        getSystemIdleTime: () => Number.NaN,
        isOnBatteryPower: () => 'yes',
      }),
      detectEditors: () => 'vscode',
    }).read(fakeWindow({ isFocused: () => 1, getContentSize: () => [-5, 0] }))
    expect(context).toEqual({
      maximized: false,
      fullscreen: false,
      locked: false,
    })
  })

  test("an 'unknown' idle state leaves locked out rather than reporting unlocked", () => {
    const context = reader({
      powerMonitor: fakePowerMonitor({ getSystemIdleState: () => 'unknown' }),
    }).read(fakeWindow())
    expect('locked' in context).toBe(false)
  })
})

describe('editor cache', () => {
  function counting(results: unknown[]) {
    let calls = 0
    return {
      detect: () => {
        const result = results[Math.min(calls, results.length - 1)]
        calls++
        if (result instanceof Error) throw result
        return result
      },
      get calls() {
        return calls
      },
    }
  }

  test('detects once per TTL and recomputes after it', () => {
    let clock = 0
    const detector = counting([['vscode'], ['vscode', 'zed']])
    const { read } = reader({ detectEditors: detector.detect, now: () => clock })

    expect(read(fakeWindow()).editors).toEqual(['vscode'])
    clock = EDITOR_CACHE_TTL_MS - 1
    expect(read(fakeWindow()).editors).toEqual(['vscode'])
    expect(detector.calls).toBe(1)

    clock = EDITOR_CACHE_TTL_MS
    expect(read(fakeWindow()).editors).toEqual(['vscode', 'zed'])
    expect(detector.calls).toBe(2)
  })

  test('the default TTL is ten minutes', () => {
    expect(EDITOR_CACHE_TTL_MS).toBe(10 * 60_000)
  })

  test('a failed detection is retried once per TTL, not per call', () => {
    let clock = 0
    const detector = counting([new Error('EACCES'), ['cursor']])
    const { read } = reader({ detectEditors: detector.detect, now: () => clock })

    expect('editors' in read(fakeWindow())).toBe(false)
    clock = 1_000
    expect('editors' in read(fakeWindow())).toBe(false)
    expect(detector.calls).toBe(1)

    clock = EDITOR_CACHE_TTL_MS
    expect(read(fakeWindow()).editors).toEqual(['cursor'])
  })

  test('a failure after a success keeps serving the last good answer', () => {
    let clock = 0
    const detector = counting([['zed'], new Error('EIO')])
    const { read } = reader({ detectEditors: detector.detect, now: () => clock })

    expect(read(fakeWindow()).editors).toEqual(['zed'])
    clock = EDITOR_CACHE_TTL_MS
    expect(read(fakeWindow()).editors).toEqual(['zed'])
    expect(detector.calls).toBe(2)
  })

  test('a clock that jumps backwards counts as stale', () => {
    let clock = 5_000_000
    const detector = counting([['vscode'], ['cursor']])
    const { read } = reader({ detectEditors: detector.detect, now: () => clock })
    read(fakeWindow())
    clock = 0
    expect(read(fakeWindow()).editors).toEqual(['cursor'])
  })

  test('a broken clock keeps the cache instead of re-detecting every call', () => {
    const detector = counting([['vscode'], ['cursor']])
    const { read } = reader({ detectEditors: detector.detect, now: boom })
    read(fakeWindow())
    read(fakeWindow())
    expect(detector.calls).toBe(1)
  })

  test('callers cannot mutate the cached list', () => {
    const { read } = reader({ detectEditors: () => ['vscode'] })
    read(fakeWindow()).editors!.push('zed')
    expect(read(fakeWindow()).editors).toEqual(['vscode'])
  })

  test('the TTL is injectable', () => {
    let clock = 0
    const detector = counting([['vscode'], ['zed']])
    const { read } = reader({ detectEditors: detector.detect, now: () => clock, editorTtlMs: 10 })
    read(fakeWindow())
    clock = 10
    expect(read(fakeWindow()).editors).toEqual(['zed'])
  })
})

describe('editor ids', () => {
  test('keep only the three editors, deduped, in contract order', () => {
    expect(
      editorIdsFromTargets([
        { id: 'zed', kind: 'editor' },
        { id: 'terminal', kind: 'terminal' },
        { id: 'vscode', kind: 'editor' },
        'zed',
        { id: 'copy-path', kind: 'system' },
        null,
      ]),
    ).toEqual(['vscode', 'zed'])
    expect(AD_EDITOR_IDS).toEqual(['vscode', 'cursor', 'zed'])
  })

  test('a non-array is unknown, not empty', () => {
    expect(editorIdsFromTargets(undefined)).toBeUndefined()
    expect(editorIdsFromTargets({})).toBeUndefined()
  })

  test('platforms the detector does not look on report unknown, not none', () => {
    let looked = false
    const detect = installedEditorDetector({
      platform: 'linux',
      detectOpenTargets: () => {
        looked = true
        return []
      },
    })
    expect(detect()).toBeUndefined()
    expect(looked).toBe(false)
  })

  test('mac and Windows map open targets to editor ids', () => {
    for (const platform of ['darwin', 'win32']) {
      const detect = installedEditorDetector({
        platform,
        detectOpenTargets: () => [
          { id: 'cursor', kind: 'editor' },
          { id: 'file-manager', kind: 'system' },
        ],
      })
      expect(detect()).toEqual(['cursor'])
    }
  })
})

describe('wave 2 (COD-757)', () => {
  const wave2Window = () =>
    fakeWindow({
      isMinimized: () => false,
      webContents: { getZoomFactor: () => 1.25 },
    })
  const wave2Screen = () =>
    fakeScreen({ getDisplayMatching: () => ({ ...PRIMARY, scaleFactor: 2 }) })

  test('reads window, thermal, GPU vendor, login item, uptime, resume and install facts', async () => {
    let gpuCalls = 0
    const r = reader({
      screen: wave2Screen(),
      powerMonitor: fakePowerMonitor({ getCurrentThermalState: () => 'fair' }),
      platform: 'darwin',
      getGpuInfo: async () => {
        gpuCalls++
        return {
          gpuDevice: [
            { active: false, vendorId: 0x8086, deviceId: 1, deviceString: 'Intel UHD 630' },
            { active: true, vendorId: 0x106b, deviceId: 2, vendorString: 'Apple', deviceString: 'Apple M3 Max' },
          ],
        }
      },
      getLoginItemSettings: () => ({ openAtLogin: true }),
      processUptime: () => 7_200,
      resumeClock: { secondsAgo: () => 90 },
      nativeTheme: { themeSource: 'system' },
      appFacts: { channel: 'stable', installMethod: 'dmg', electronVersion: '38.2.1', tray: false },
    })
    const first = r.read(wave2Window())
    // the GPU process answers asynchronously: the first read goes without
    expect(first.gpu).toBeUndefined()
    await Promise.resolve()
    await Promise.resolve()
    const second = r.read(wave2Window())
    expect(second).toMatchObject({
      minimized: false,
      scaleFactor: 2,
      zoomPercent: 125,
      thermal: 'fair',
      gpu: '0x106b Apple',
      launchAtLogin: true,
      appUptimeSeconds: 7_200,
      resumedSecondsAgo: 90,
      channel: 'stable',
      installMethod: 'dmg',
      electronVersion: '38.2.1',
      tray: false,
      themeSource: 'system',
    })
    // only the vendor: the device string never crosses IPC
    expect(JSON.stringify(second)).not.toContain('M3 Max')
    r.read(wave2Window())
    expect(gpuCalls).toBe(1)
  })

  test('a window-less warm read at boot starts the GPU query, so the first real read has it', async () => {
    // main.cjs warmAdContextReader(): the launch's first ad request must not
    // pay the GPU query (or reader construction) inside the 50ms IPC budget.
    let gpuCalls = 0
    const r = reader({
      screen: wave2Screen(),
      powerMonitor: fakePowerMonitor(),
      getGpuInfo: async () => {
        gpuCalls++
        return { gpuDevice: [{ active: true, vendorId: 0x106b, vendorString: 'Apple' }] }
      },
    })
    expect(() => r.read(null)).not.toThrow()
    expect(gpuCalls).toBe(1)
    await Promise.resolve()
    await Promise.resolve()
    expect(r.read(wave2Window()).gpu).toBe('0x106b Apple')
    expect(gpuCalls).toBe(1)
  })

  test('unknowns stay absent: macOS "unknown" thermal, Linux login item, a failed GPU read', async () => {
    const r = reader({
      screen: wave2Screen(),
      powerMonitor: fakePowerMonitor({ getCurrentThermalState: () => 'unknown' }),
      platform: 'linux',
      getGpuInfo: async () => {
        throw new Error('no gpu process')
      },
      getLoginItemSettings: () => ({ openAtLogin: true }),
      resumeClock: { secondsAgo: () => null },
      nativeTheme: { themeSource: 'chartreuse' },
    })
    r.read(wave2Window())
    await Promise.resolve()
    const context = r.read(wave2Window())
    expect(context.thermal).toBeUndefined()
    expect(context.launchAtLogin).toBeUndefined()
    expect(context.gpu).toBeUndefined()
    expect(context.themeSource).toBeUndefined()
    // null is a KNOWN "has not slept since launch"
    expect(context.resumedSecondsAgo).toBeNull()
  })

  test('a throwing wave 2 getter costs only its field', () => {
    const context = reader({
      screen: fakeScreen({ getDisplayMatching: boom }),
      powerMonitor: fakePowerMonitor({ getCurrentThermalState: boom }),
      platform: 'win32',
      getLoginItemSettings: boom,
      processUptime: boom,
      resumeClock: { secondsAgo: boom },
    }).read(fakeWindow({ isMinimized: boom, webContents: { getZoomFactor: boom } }))
    expect(context.focused).toBe(true)
    for (const key of ['minimized', 'scaleFactor', 'zoomPercent', 'thermal', 'launchAtLogin', 'appUptimeSeconds', 'resumedSecondsAgo'])
      expect(key in context).toBe(false)
  })

  test('the resume clock counts from the last resume event', () => {
    let now = 10_000
    const listeners: Record<string, () => void> = {}
    const clock = createResumeClock({
      powerMonitor: { on: (event: string, fn: () => void) => (listeners[event] = fn) },
      now: () => now,
    })
    expect(clock.secondsAgo()).toBeNull()
    listeners.resume!()
    now += 30_000
    expect(clock.secondsAgo()).toBe(30)
    expect(createResumeClock({}).secondsAgo()).toBeUndefined()
  })

  test('install method follows the packaging, and a dev launch has none', () => {
    const env = {}
    expect(installMethodOf({ isPackaged: false, platform: 'darwin', env })).toBeUndefined()
    expect(installMethodOf({ isPackaged: true, platform: 'darwin', env })).toBe('dmg')
    expect(installMethodOf({ isPackaged: true, platform: 'win32', env })).toBe('exe')
    expect(installMethodOf({ isPackaged: true, platform: 'linux', env: { APPIMAGE: '/home/x/F.AppImage' } })).toBe('appimage')
    expect(installMethodOf({ isPackaged: true, platform: 'linux', env, resourcesPath: '/opt/Freebuff/resources' })).toBe('deb')
    expect(installMethodOf({ isPackaged: true, platform: 'linux', env, resourcesPath: '/home/x/f/resources' })).toBe('other')
  })
})
