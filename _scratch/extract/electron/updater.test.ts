/**
 * Two gates in here are the difference between a normal test run and one that
 * reaches out to the release server, or worse: `quitAndInstall` in the middle of
 * a developer's session. `isPackaged` and `FREEBUFF_DISABLE_UPDATE_CHECK` both
 * have to hold on their own, so each is pinned separately. The rest of the file
 * is the UX contract around electron-updater: no dismissal survives a restart,
 * a background check must never nag, and
 * every way an install can fail must still end at a manual download rather than
 * silence.
 *
 * The launch path installs on its own, so the tests that pin it are load-bearing in a way the
 * others are not: a regression there swaps a running app's binary, and the only thing standing
 * between a user and that is the Cancel button and the busy check.
 *
 * `init()` reaches for `require('electron')` and `require('electron-updater')`
 * itself, so there is no injection seam — electron is replaced with a plain
 * object (it does not exist under bun at all), while the packaged updater is a
 * REAL file in a temp `resourcesPath`, which is what lets the two require
 * branches be told apart. `init()` also memoizes a module-level singleton, so
 * each boot() re-requires updater.cjs from a cleared require cache.
 */

import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  mock,
  spyOn,
  test,
} from 'bun:test'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const UPDATER = path.join(import.meta.dir, 'updater.cjs')

interface DialogOptions {
  message: string
  detail?: string
  buttons: string[]
  cancelId?: number
}

/** stands in for builder-util-runtime's token; the module only constructs it and cancels it */
class FakeCancellationToken {
  cancelled = false
  cancel() {
    this.cancelled = true
  }
}

class FakeAutoUpdater extends EventEmitter {
  autoDownload?: boolean
  autoInstallOnAppQuit?: boolean
  autoRunAppAfterInstall?: boolean
  disableWebInstaller?: boolean
  requestHeaders?: Record<string, string>
  logger?: unknown
  checks = 0
  downloads = 0
  /** the cancellation token handed to the last downloadUpdate call */
  token: FakeCancellationToken | null = null
  quitArgs: unknown[][] = []
  /** installer handoffs with no quit (installAtLaunch) */
  installArgs: unknown[][] = []
  checkImpl: () => unknown = () => ({ isUpdateAvailable: false })
  downloadImpl: () => Promise<unknown> = async () => ({})
  quitImpl: () => void = () => {}
  installImpl: () => boolean = () => true

  async checkForUpdates() {
    this.checks++
    return this.checkImpl()
  }
  downloadUpdate(token?: FakeCancellationToken) {
    this.downloads++
    this.token = token ?? null
    return this.downloadImpl()
  }
  quitAndInstall(...args: unknown[]) {
    this.quitArgs.push(args)
    this.quitImpl()
  }
  install(...args: unknown[]) {
    this.installArgs.push(args)
    return this.installImpl()
  }
  // bun freezes a mocked module's exports on first require, so these two live for the whole file and
  // are reset per test rather than replaced
  reset() {
    this.removeAllListeners()
    this.autoDownload = undefined
    this.autoInstallOnAppQuit = undefined
    this.autoRunAppAfterInstall = undefined
    this.disableWebInstaller = undefined
    this.requestHeaders = undefined
    this.logger = undefined
    this.checks = 0
    this.downloads = 0
    this.token = null
    this.quitArgs = []
    this.installArgs = []
    this.checkImpl = () => ({ isUpdateAvailable: false })
    this.downloadImpl = async () => ({})
    this.quitImpl = () => {}
    this.installImpl = () => true
  }
}

let dialogs: DialogOptions[] = []
/** which button a native dialog is answered with; unset, its cancel button */
let dialogAnswer: ((options: DialogOptions) => number | Promise<number>) | null = null
let opened: string[] = []
let openExternalImpl: (url: string) => Promise<void> = async (url) =>
  void opened.push(url)
let userData = ''

type IpcFn = (event: unknown, ...args: unknown[]) => unknown
const handlers = new Map<string, IpcFn>()
const listeners = new Map<string, IpcFn>()
const powerListeners = new Map<string, (() => void)[]>()
/** seconds since the last keyboard/mouse input, as powerMonitor reports it */
let systemIdleSeconds = Number.POSITIVE_INFINITY

// electron does not exist under bun and init() requires it directly, so this stands in for it. The
// objects are stable for the whole file (bun freezes a mocked module's exports on first require);
// each method reads the per-test state above.
mock.module('electron', () => ({
  app: {
    getPath: (name: string) =>
      name === 'userData' ? userData : path.join(userData, name),
  },
  dialog: {
    // (parent, options) or (options)
    showMessageBox: async (first: unknown, second?: DialogOptions) => {
      const options = second ?? (first as DialogOptions)
      dialogs.push(options)
      return { response: dialogAnswer ? await dialogAnswer(options) : (options.cancelId ?? 0) }
    },
  },
  shell: { openExternal: (url: string) => openExternalImpl(url) },
  ipcMain: {
    handle: (channel: string, fn: IpcFn) => void handlers.set(channel, fn),
    on: (channel: string, fn: IpcFn) => void listeners.set(channel, fn),
  },
  powerMonitor: {
    getSystemIdleTime: () => systemIdleSeconds,
    on: (event: string, fn: () => void) =>
      void powerListeners.set(event, [
        ...(powerListeners.get(event) ?? []),
        fn,
      ]),
  },
}))

/** what the renderer would invoke over the preload bridge */
const action = (name: string): unknown =>
  handlers.get('update:action')!(null, name)
/** what the renderer's busy heartbeat sends */
const reportBusy = (busy: boolean, sessionOpen = false): void =>
  void listeners.get('update:busy')!(null, busy, sessionOpen)
const wake = (): void => powerListeners.get('resume')?.forEach((fn) => fn())

/** the dev branch: `require('electron-updater')` out of node_modules */
const devUpdater = new FakeAutoUpdater()
mock.module('electron-updater', () => ({
  autoUpdater: devUpdater,
  CancellationToken: FakeCancellationToken,
}))

/** the packaged branch: a REAL file at `resourcesPath/electron-updater.cjs`, so the two require
 *  branches can be told apart by which fake ends up configured. It re-exports CancellationToken
 *  too — scripts/electron-updater-entry.ts has to keep doing the same, or downloads stop being
 *  cancellable in packaged builds only */
const packagedUpdater = new FakeAutoUpdater()
const resourcesDir = fs.mkdtempSync(
  path.join(os.tmpdir(), 'freebuff-resources-'),
)
fs.writeFileSync(
  path.join(resourcesDir, 'electron-updater.cjs'),
  'module.exports = {\n' +
    '  get autoUpdater() { return globalThis.__freebuffPackagedAutoUpdater },\n' +
    '  get CancellationToken() { return globalThis.__freebuffCancellationToken },\n' +
    '}\n',
)

/** let every already-queued continuation run — a real macrotask, not a guessed number of ticks */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

interface ArmedTimer {
  delay: number
  /** fire it, as the event loop would */
  run: () => void
  /** what setTimeout handed back, which is what clearTimeout is passed to disarm it */
  handle: object
}

/**
 * The timers armed after init() — the install watchdog — which `boot`'s own spy
 * stops watching once init returns. `run` has to be synchronous: `flush` is a
 * setTimeout too, so an awaited one in here would be captured and never fire.
 */
function armedTimers(run: () => void): ArmedTimer[] {
  const timers: ArmedTimer[] = []
  const real = globalThis.setTimeout
  const spy = spyOn(globalThis, 'setTimeout').mockImplementation(((
    fn: () => void,
    delay: number,
  ) => {
    // A genuine handle, unref'd and far enough out never to fire, so the
    // module's own clearTimeout has something real to disarm; the captured
    // callback is fired by the test instead.
    const handle = real(() => {}, 2 ** 30)
    handle.unref?.()
    timers.push({ delay, run: fn, handle })
    return handle
  }) as never)
  try {
    run()
  } finally {
    spy.mockRestore()
  }
  return timers
}

/** the handles clearTimeout was passed while `run` ran; synchronous, as above */
function clearedTimers(run: () => void): unknown[] {
  const cleared: unknown[] = []
  const spy = spyOn(globalThis, 'clearTimeout').mockImplementation(((
    handle: unknown,
  ) => void cleared.push(handle)) as never)
  try {
    run()
  } finally {
    spy.mockRestore()
  }
  return cleared
}

function deferred<T = void>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const restores: (() => void)[] = []

/** process.platform / arch / execPath / resourcesPath are read at init and at install time */
function stubProcess(prop: string, value: string) {
  const previous = Object.getOwnPropertyDescriptor(process, prop)
  Object.defineProperty(process, prop, {
    value,
    configurable: true,
    writable: true,
  })
  restores.push(() => {
    if (previous) Object.defineProperty(process, prop, previous)
    else delete (process as unknown as Record<string, unknown>)[prop]
  })
}

interface Booted {
  updater: FakeAutoUpdater
  /** what the module scheduled: [delay, callback] pairs */
  timeouts: { delay: number; run: () => void }[]
  intervals: { delay: number; run: () => void }[]
  checkNow: (mode?: 'launch' | 'session' | 'interactive') => Promise<void>
  handle: unknown
  /** the launch check, which downloads and installs on its own */
  launch: () => void
  /** the wall-clock ticker, which decides for itself whether anything is due */
  tick: () => void
}

interface BootOptions {
  isPackaged?: boolean
  currentVersion?: string
  disableCheck?: boolean
  releaseFlavor?: 'standard' | 'baseline'
  /** simulates the window having gone away mid-install */
  window?: { setProgressBar: (fraction: number) => void } | null
  /** the shared busy signal main.cjs also reads; omitted, init makes its own */
  busy?: unknown
  /** the hosted workspace's update surface (hosted-workspace.cjs) */
  hosted?: unknown
}

const progress: number[] = []

interface CardState {
  phase: string
  version?: string
  currentVersion: string
  fraction?: number
  notes?: string
}
/** every card state main pushed to the renderer, oldest first */
let pushed: (CardState | null)[] = []
/** the phases the card moved through, ignoring repeated progress frames */
const phases = (): string[] =>
  pushed
    .map((c) => c?.phase ?? 'gone')
    .filter((phase, i, all) => phase !== all[i - 1])
const shown = (): CardState | null =>
  pushed.length ? pushed[pushed.length - 1] : null

// the module reads the wall clock to decide when a check is due, so tests own it
let now = 1_700_000_000_000
const advance = (ms: number): void => void (now += ms)
const MINUTE = 60 * 1000
const reportSettledIdle = (): void => {
  reportBusy(false)
  advance(MINUTE + 1)
}

function boot(options: BootOptions = {}): Booted {
  const {
    isPackaged = true,
    currentVersion = '1.0.0',
    disableCheck = false,
    releaseFlavor = 'standard',
    busy,
    hosted,
  } = options
  const window =
    options.window === undefined
      ? {
          setProgressBar: (fraction: number) => progress.push(fraction),
          isDestroyed: () => false,
          webContents: {
            send: (_channel: string, payload: CardState | null) =>
              pushed.push(payload),
          },
        }
      : options.window

  if (disableCheck) process.env.FREEBUFF_DISABLE_UPDATE_CHECK = '1'
  else delete process.env.FREEBUFF_DISABLE_UPDATE_CHECK

  const timeouts: { delay: number; run: () => void }[] = []
  const intervals: { delay: number; run: () => void }[] = []
  const timer = spyOn(globalThis, 'setTimeout').mockImplementation(((
    run: () => void,
    delay: number,
  ) => {
    timeouts.push({ run, delay })
    return { unref: () => {} }
  }) as never)
  const interval = spyOn(globalThis, 'setInterval').mockImplementation(((
    run: () => void,
    delay: number,
  ) => {
    intervals.push({ run, delay })
    return { unref: () => {} }
  }) as never)

  let handle: {
    checkNow: (mode?: 'launch' | 'session' | 'interactive') => Promise<void>
  }
  try {
    delete require.cache[UPDATER]
    handle = require(UPDATER).init({
      currentVersion,
      isPackaged,
      releaseFlavor,
      getWindow: () => window,
      ...(busy === undefined ? {} : { busy }),
      ...(hosted === undefined ? {} : { hosted }),
    })
  } finally {
    timer.mockRestore()
    interval.mockRestore()
  }

  return {
    updater: isPackaged ? packagedUpdater : devUpdater,
    timeouts,
    intervals,
    checkNow: (mode) => handle.checkNow(mode),
    handle,
    launch: () => timeouts[0].run(),
    tick: () => intervals[0].run(),
  }
}

/** an update is waiting; the returned boot is one `checkNow` away from the prompt */
function bootWithUpdate(version = '2.0.0', options: BootOptions = {}): Booted {
  const booted = boot(options)
  booted.updater.checkImpl = () => ({
    isUpdateAvailable: true,
    updateInfo: { version },
  })
  return booted
}

function stateFile(): string {
  return path.join(userData, 'update-state.json')
}

beforeEach(() => {
  const inheritedGate = process.env.FREEBUFF_DISABLE_UPDATE_CHECK
  restores.push(() => {
    if (inheritedGate === undefined)
      delete process.env.FREEBUFF_DISABLE_UPDATE_CHECK
    else process.env.FREEBUFF_DISABLE_UPDATE_CHECK = inheritedGate
  })
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'freebuff-userdata-'))
  dialogs = []
  dialogAnswer = null
  opened = []
  openExternalImpl = async (url) => void opened.push(url)
  pushed = []
  progress.length = 0
  handlers.clear()
  listeners.clear()
  // each boot registers its own resume listener; a leaked one would fire a
  // previous test's closure
  powerListeners.clear()
  systemIdleSeconds = Number.POSITIVE_INFINITY
  now = 1_700_000_000_000
  const clock = spyOn(Date, 'now').mockImplementation(() => now)
  restores.push(() => clock.mockRestore())
  devUpdater.reset()
  packagedUpdater.reset()
  ;(globalThis as Record<string, unknown>).__freebuffPackagedAutoUpdater =
    packagedUpdater
  ;(globalThis as Record<string, unknown>).__freebuffCancellationToken =
    FakeCancellationToken
  stubProcess('resourcesPath', resourcesDir)
  // the module logs through console; keep the suite output readable
  for (const level of ['debug', 'info', 'warn', 'error'] as const) {
    const spy = spyOn(console, level).mockImplementation(() => {})
    restores.push(() => spy.mockRestore())
  }
})

afterEach(() => {
  // LIFO: a test that re-stubs a property it already stubbed (execPath, below) records two
  // restores, and unwinding them in order would leave the stub installed for every later FILE
  for (const restore of restores.splice(0).reverse()) restore()
  delete (globalThis as Record<string, unknown>).__freebuffPackagedAutoUpdater
  delete (globalThis as Record<string, unknown>).__freebuffCancellationToken
  fs.rmSync(userData, { recursive: true, force: true })
  delete require.cache[UPDATER]
})

afterAll(() => {
  fs.rmSync(resourcesDir, { recursive: true, force: true })
})

describe('the dev gate', () => {
  test('an unpackaged app schedules nothing and checks nothing', async () => {
    // every `bun test` run and every `bun run app` is this branch: a check here talks to the release
    // server, and an accepted prompt would quitAndInstall over the developer's checkout
    const b = boot({ isPackaged: false })
    expect(b.timeouts).toEqual([])
    expect(b.intervals).toEqual([])

    await b.checkNow()
    expect(b.updater.checks).toBe(0)
    expect(dialogs).toEqual([])
  })

  test('an explicit check in dev says why instead of doing nothing', async () => {
    // the menu item is always enabled; silence would read as "checked, nothing found"
    const b = boot({ isPackaged: false })
    await b.checkNow('interactive')
    expect(b.updater.checks).toBe(0)
    expect(shown()).toEqual({ phase: 'unavailable', currentVersion: '1.0.0' })
    expect(dialogs).toEqual([])
  })
})

describe('the FREEBUFF_DISABLE_UPDATE_CHECK gate', () => {
  test('a packaged build with the env var set never schedules a check', async () => {
    // the e2e harness runs the packaged app; a background prompt there steals focus mid-test, and an
    // accepted one replaces the binary under test
    const b = boot({ disableCheck: true })
    expect(b.timeouts).toEqual([])
    expect(b.intervals).toEqual([])
    expect(b.updater.checks).toBe(0)
  })

  test('it disables the schedule, not the menu item', async () => {
    // the var means "do not check on your own", so an explicit user request still works
    const b = bootWithUpdate('2.0.0', { disableCheck: true })
    await b.checkNow('interactive')
    expect(b.updater.checks).toBe(1)
  })
})

describe('the feed User-Agent', () => {
  // Names the build that is ASKING, so the feed measures what is installed
  // instead of inferring it from download volume. The shape is fixed by
  // `parseUpdaterUserAgent` in web's api/desktop/updates/[target]/[file] — read
  // its docstring before changing it. These are the two shapes route.test.ts
  // proves that parser accepts, so asserting them here closes the loop.
  for (const [platform, arch, flavour, expected] of [
    ['darwin', 'arm64', 'standard', 'Freebuff/0.0.84 (darwin; arm64; standard)'],
    // baseline is its own Windows artifact — a rollout that cannot tell the two
    // apart cannot tell whether either landed
    ['win32', 'x64', 'baseline', 'Freebuff/0.0.84 (win32; x64; baseline)'],
  ] as const) {
    test(`a ${flavour} ${platform}/${arch} build announces itself`, () => {
      stubProcess('platform', platform)
      stubProcess('arch', arch)
      const b = boot({ currentVersion: '0.0.84', releaseFlavor: flavour })
      expect(b.updater.requestHeaders?.['User-Agent']).toBe(expected)
    })
  }
})

describe('scheduling', () => {
  test('a packaged build checks immediately at launch and then ticks every minute', async () => {
    // no waiting period: the launch check downloads on its own now, so there is nothing to hold
    // back for a half-drawn window
    const b = boot()
    expect(b.timeouts.map((t) => t.delay)).toEqual([0])
    // the timer only TICKS on the minute; whether a check is due is re-derived from the wall clock
    expect(b.intervals.map((t) => t.delay)).toEqual([MINUTE])
  })

  test('both scheduled checks are background ones — no dialog when there is nothing to install', async () => {
    // these fire with no user waiting on them; an "up to date" box would be a popup out of nowhere
    // at launch and then again every couple of hours, forever
    const b = boot()
    b.launch()
    await flush()
    expect(b.updater.checks).toBe(1)

    advance(2 * 60 * MINUTE)
    b.tick()
    await flush()
    expect(b.updater.checks).toBe(2)
    expect(dialogs).toEqual([])
  })

  test('a tick before the interval is up checks nothing', async () => {
    // it fires 60x an hour; without the wall-clock gate that would be 60 requests an hour
    const b = boot()
    b.launch()
    await flush()

    advance(30 * MINUTE)
    b.tick()
    await flush()
    expect(b.updater.checks).toBe(1)

    advance(90 * MINUTE + 1000)
    b.tick()
    await flush()
    expect(b.updater.checks).toBe(2)
  })

  test('an app left open across a sleep checks as soon as the machine wakes', async () => {
    // THE bug the wall-clock derivation exists for: timers do not run while the machine sleeps, so
    // a laptop that is closed every night never reaches the next interval and never sees a release
    const b = boot()
    b.launch()
    await flush()

    advance(18 * 60 * MINUTE) // slept through the whole interval
    wake()
    await flush()
    expect(b.updater.checks).toBe(2)
  })

  test('a failed check retries in minutes, not hours', async () => {
    // being offline for the launch check must not mean no updates for the rest of the session
    const b = boot()
    b.updater.checkImpl = () => {
      throw new Error('offline')
    }
    b.launch()
    await flush()
    expect(b.updater.checks).toBe(1)

    advance(9 * MINUTE)
    b.tick()
    await flush()
    expect(b.updater.checks).toBe(1)

    advance(2 * MINUTE)
    b.tick()
    await flush()
    expect(b.updater.checks).toBe(2)
  })

  test('init is idempotent, so a dock re-activate cannot double the timers', async () => {
    // main.cjs re-runs boot() when macOS re-activates the app with no window open
    const b = boot()
    const again = require(UPDATER).init({
      currentVersion: '9.9.9',
      isPackaged: true,
      getWindow: () => null,
    })
    expect(again).toBe(b.handle)
    expect(b.timeouts).toHaveLength(1)
    expect(b.intervals).toHaveLength(1)
  })

  test('the packaged build loads the updater bundled into resources, not node_modules', async () => {
    // electron-builder ships no node_modules (`"!**/node_modules/**"`), so a packaged require of
    // 'electron-updater' would throw at startup and there would be no updates at all
    boot({ isPackaged: true })
    expect(packagedUpdater.autoDownload).toBe(false)
    expect(devUpdater.autoDownload).toBeUndefined()

    boot({ isPackaged: false })
    expect(devUpdater.autoDownload).toBe(false)
  })
})

describe('checking', () => {
  test('being up to date is reported only when the user asked', async () => {
    const b = boot()
    await b.checkNow()
    expect(shown()).toBeNull()

    await b.checkNow('interactive')
    expect(phases()).toEqual(['checking', 'current'])
    expect(shown()).toEqual({ phase: 'current', currentVersion: '1.0.0' })
    expect(dialogs).toEqual([])
  })

  test('a failed check is silent in the background and reported when interactive', async () => {
    const b = boot()
    b.updater.checkImpl = () => {
      throw new Error('getaddrinfo ENOTFOUND')
    }
    await b.checkNow()
    expect(shown()).toBeNull()

    await b.checkNow('interactive')
    expect(shown()).toEqual({ phase: 'check-failed', currentVersion: '1.0.0' })
    expect(dialogs).toEqual([])
  })

  test('the settings check answers inline and a release starts downloading in the corner', async () => {
    // the Settings page shows the outcome next to its button, so a "checking" or "current"
    // sheet on top of it would say the same thing twice
    pinInstalledMac()
    const b = boot()
    const check = () => handlers.get('update:check')!(null)
    expect(handlers.get('update:version')!(null)).toBe('1.0.0')

    expect(await check()).toEqual({ status: 'current' })
    expect(shown()).toBeNull()

    b.updater.checkImpl = () => {
      throw new Error('offline')
    }
    expect(await check()).toEqual({ status: 'failed' })
    expect(shown()).toBeNull()

    b.updater.checkImpl = () => ({
      isUpdateAvailable: true,
      updateInfo: { version: '2.0.0' },
    })
    const finish = deferred()
    b.updater.downloadImpl = () => finish.promise
    expect(await check()).toEqual({ status: 'available', version: '2.0.0' })
    // someone asked, so it is visible from the first byte — but never as a sheet
    expect(shown()).toEqual({
      phase: 'downloading',
      fraction: 0,
      version: '2.0.0',
      currentVersion: '1.0.0',
    })
    // and asking is not agreeing to a restart: it lands on the ready card
    finish.resolve()
    await flush()
    expect(shown()).toEqual({
      phase: 'ready',
      version: '2.0.0',
      currentVersion: '1.0.0',
    })
    expect(b.updater.quitArgs).toEqual([])
  })

  test('the settings check leaves a downloaded update waiting for idle alone', async () => {
    pinInstalledMac()
    const b = bootWithUpdate()
    await b.checkNow('interactive')
    await flush()
    reportBusy(true)
    action('install-when-idle')
    expect(shown()!.phase).toBe('armed')

    expect(await handlers.get('update:check')!(null)).toEqual({ status: 'in-progress' })
    expect(b.updater.checks).toBe(1)
    expect(shown()!.phase).toBe('armed')
  })

  test('the settings check in dev reports unavailable without a sheet', async () => {
    boot({ isPackaged: false })
    expect(await handlers.get('update:check')!(null)).toEqual({ status: 'unavailable' })
    expect(shown()).toBeNull()
  })

  test('a failed check does not wedge the checker', async () => {
    // the in-flight flag is cleared in a `finally`; leaving it set would mean one offline moment
    // disables updates until the app is restarted
    const b = boot()
    b.updater.checkImpl = () => {
      throw new Error('offline')
    }
    await b.checkNow()

    b.updater.checkImpl = () => ({
      isUpdateAvailable: true,
      updateInfo: { version: '2.0.0' },
    })
    await b.checkNow()
    expect(b.updater.checks).toBe(2)
    expect(shown()!.version).toBe('2.0.0')
  })

  test('a check that arrives while one is running is dropped', async () => {
    // the 6-hourly timer and the menu item can land together; two in-flight checks means two prompts
    // for the same version
    const b = boot()
    const gate = deferred<{ isUpdateAvailable: boolean }>()
    b.updater.checkImpl = () => gate.promise

    const first = b.checkNow()
    await Promise.resolve()
    await b.checkNow('interactive')
    expect(b.updater.checks).toBe(1)

    gate.resolve({ isUpdateAvailable: false })
    await first
  })

  test.each([null, undefined, {}])('a skipped or malformed check (%j) never claims the app is current', async (result) => {
    // An extracted Linux app has no APPIMAGE, so electron-updater returns null
    // without checking. Preserve the existing failure and manual recovery paths.
    stubProcess('platform', 'linux')
    stubProcess('arch', 'x64')
    const b = boot()
    b.updater.checkImpl = () => result
    expect(await b.checkNow()).toEqual({ status: 'failed' })
    expect(shown()).toBeNull()

    expect(await handlers.get('update:check')!(null)).toEqual({ status: 'failed' })
    expect(shown()).toBeNull()

    expect(await b.checkNow('interactive')).toEqual({ status: 'failed' })
    expect(shown()).toEqual({ phase: 'check-failed', currentVersion: '1.0.0' })
    expect(b.updater.downloads).toBe(0)
    expect(action('manual-download')).toBe('opened-download')
    await flush()
    expect(opened).toEqual(['https://freebuff.com/api/desktop/download/linux'])
    expect(dialogs).toEqual([])
  })

  test('an update announced with no version is dropped, not downloaded', async () => {
    // the launch path acts on this answer with no user in the loop, so a provider that says
    // "there is an update" and names nothing must not reach downloadUpdate — and must not throw
    // out of a promise nobody is awaiting, which in the main process takes the app with it
    const b = boot()
    b.updater.checkImpl = () => ({ isUpdateAvailable: true, updateInfo: {} })
    b.launch()
    await flush()
    expect(b.updater.downloads).toBe(0)
    expect(shown()).toBeNull()
  })
})

/** an installed bundle on a mac, so the platform the tests run on stops mattering */
function pinInstalledMac() {
  stubProcess('platform', 'darwin')
  stubProcess('arch', 'arm64')
  stubProcess('execPath', '/Applications/Freebuff.app/Contents/MacOS/Freebuff')
}

describe('the launch update', () => {
  beforeEach(pinInstalledMac)

  test('a new version downloads and installs itself, without asking', async () => {
    // the point of the whole flow: a user who never restarts, and a user who does, both end up on
    // the current version without being handed a decision
    const b = bootWithUpdate('2.0.0')
    reportSettledIdle()
    b.launch()
    await flush()

    expect(dialogs).toEqual([])
    expect(b.updater.downloads).toBe(1)
    // (isSilent=false, isForceRunAfter=true): they get the app back after the restart
    expect(b.updater.quitArgs).toEqual([[false, true]])
    expect(phases()).toEqual(['downloading', 'installing'])
  })

  test('a launch download cannot restart before the renderer reports activity', async () => {
    const b = bootWithUpdate('2.0.0')
    b.launch()
    await flush()

    expect(b.updater.quitArgs).toEqual([])
    expect(shown()!.phase).toBe('armed')

    reportBusy(false)
    advance(MINUTE + 1)
    reportBusy(false)
    expect(b.updater.quitArgs).toEqual([[false, true]])
  })

  test('the card shows what is happening while it downloads', async () => {
    // the download is the only warning that the app is about to restart, so it has to be visible
    // from the first byte, not once it finishes
    const b = bootWithUpdate('2.0.0')
    const finish = deferred()
    b.updater.downloadImpl = () => finish.promise
    reportSettledIdle()

    b.launch()
    await flush()
    expect(shown()).toEqual({
      phase: 'downloading',
      fraction: 0,
      version: '2.0.0',
      currentVersion: '1.0.0',
    })

    b.updater.emit('download-progress', { percent: 42 })
    expect(shown()).toEqual({
      phase: 'downloading',
      fraction: 0.42,
      version: '2.0.0',
      currentVersion: '1.0.0',
    })
    expect(progress).toEqual([0.42])

    finish.resolve()
    await flush()
    expect(shown()!.phase).toBe('installing')
  })

  test('Cancel stops the download and leaves the app on the version it has', async () => {
    // the escape hatch. Without a working cancel, "it updates on its own" is a threat rather than a
    // feature: the app would restart under someone mid-thought with no way to stop it
    const b = bootWithUpdate('2.0.0')
    const finish = deferred()
    b.updater.downloadImpl = () => finish.promise

    b.launch()
    await flush()
    expect(action('cancel')).toBe('cancelled')

    expect(b.updater.token!.cancelled).toBe(true)
    expect(shown()).toBeNull()
    expect(progress.at(-1)).toBe(-1) // the taskbar bar is cleared too
    b.updater.emit('download-progress', { percent: 75 })
    expect(progress.at(-1)).toBe(-1)
    expect(shown()).toBeNull()

    // and even if the download resolves anyway, nothing is installed
    finish.resolve()
    await flush()
    expect(b.updater.quitArgs).toEqual([])
  })

  test('a cancelled version is not picked back up for the rest of the session', async () => {
    // the next tick would otherwise start the same download again, minutes later
    const b = bootWithUpdate('2.0.0')
    const finish = deferred()
    b.updater.downloadImpl = () => finish.promise
    b.launch()
    await flush()
    action('cancel')
    finish.resolve()
    await flush()

    b.updater.downloadImpl = async () => ({})
    advance(3 * 60 * MINUTE)
    b.tick()
    await flush()
    expect(b.updater.downloads).toBe(1)
    expect(shown()).toBeNull()

    // but a restart tries again: cancelling is "not now", not "never"
    const restarted = bootWithUpdate('2.0.0')
    restarted.launch()
    await flush()
    expect(restarted.updater.downloads).toBe(2)
  })

  test('a failed cancellation keeps a second update out until the first settles', async () => {
    const b = bootWithUpdate('2.0.0')
    const finish = deferred()
    b.updater.downloadImpl = () => finish.promise
    b.launch()
    await flush()
    b.updater.token!.cancel = () => {
      throw new Error('provider refused cancellation')
    }

    expect(action('cancel')).toBe('cancelled')
    await b.checkNow('interactive')
    expect(b.updater.checks).toBe(1)

    finish.resolve()
    await flush()
    await b.checkNow('interactive')
    expect(b.updater.checks).toBe(2)
  })

  test('a turn already running at launch defers the restart to an idle moment', async () => {
    // a restart auto-resumes the turn that was in flight, so "install as soon as it lands" would
    // routinely kill the work the user came back for
    const b = bootWithUpdate('2.0.0')
    const finish = deferred()
    b.updater.downloadImpl = () => finish.promise
    b.launch()
    await flush()

    reportBusy(true)
    finish.resolve()
    await flush()
    expect(b.updater.quitArgs).toEqual([])
    expect(shown()!.phase).toBe('armed')

    reportBusy(false)
    advance(70 * 1000)
    reportBusy(false)
    await flush()
    expect(b.updater.quitArgs).toEqual([[false, true]])
  })

  test('a launch download that lands while the user is typing waits for them to stop', async () => {
    // no turn runs while a prompt is being written; restarting then kills the turn it starts
    const b = bootWithUpdate('2.0.0')
    reportSettledIdle()
    systemIdleSeconds = 2
    b.launch()
    await flush()
    expect(b.updater.quitArgs).toEqual([])
    expect(shown()!.phase).toBe('armed')

    systemIdleSeconds = 61
    reportBusy(false)
    expect(b.updater.quitArgs).toEqual([[false, true]])
  })

  test('a restart waiting on idle survives the next check', async () => {
    // the card IS the update state, so a scheduled check that replaced it with a fresh offer would
    // quietly drop a download that was already sitting there waiting for a quiet moment
    const b = bootWithUpdate('2.0.0')
    const finish = deferred()
    b.updater.downloadImpl = () => finish.promise
    b.launch()
    await flush()
    reportBusy(true)
    finish.resolve()
    await flush()
    expect(shown()!.phase).toBe('armed')

    advance(3 * 60 * MINUTE)
    b.tick()
    await flush()
    expect(shown()!.phase).toBe('armed')

    reportBusy(false)
    advance(70 * 1000)
    reportBusy(false)
    await flush()
    expect(b.updater.quitArgs).toEqual([[false, true]])
  })

  test('a skip persisted by an older build no longer blocks the install', async () => {
    fs.writeFileSync(stateFile(), JSON.stringify({ skippedVersion: '2.0.0' }))
    const b = bootWithUpdate('2.0.0')
    reportSettledIdle()
    b.launch()
    await flush()
    expect(b.updater.downloads).toBe(1)
    expect(b.updater.quitArgs).toEqual([[false, true]])
  })

  test('a bundle that cannot self-update is offered instead of downloaded', async () => {
    // downloading 150MB that this bundle can never apply is pure waste; the card explains it when
    // they press Install
    stubProcess(
      'execPath',
      '/Volumes/Freebuff 2.0.0/Freebuff.app/Contents/MacOS/Freebuff',
    )
    const b = bootWithUpdate('2.0.0')
    b.launch()
    await flush()
    expect(b.updater.downloads).toBe(0)
    expect(dialogs).toEqual([])
    expect(shown()!.phase).toBe('translocated')
  })

  test('a renderer that mounts mid-download still finds the Cancel button', async () => {
    // the card is pushed once, and the window is very often still loading when the launch check
    // lands — asking for the current state is the only thing that makes cancel reachable
    const b = bootWithUpdate('2.0.0')
    b.updater.downloadImpl = () => deferred().promise
    b.launch()
    await flush()
    expect(handlers.get('update:pending')!(null)).toEqual({
      phase: 'downloading',
      fraction: 0,
      version: '2.0.0',
      currentVersion: '1.0.0',
    })
  })

  test('a failed download leaves the update on the table', async () => {
    const b = bootWithUpdate('2.0.0')
    b.updater.downloadImpl = async () => {
      throw new Error('net::ERR_CONNECTION_RESET')
    }
    b.launch()
    await flush()

    expect(dialogs).toEqual([])
    expect(shown()).toEqual({
      phase: 'failed',
      stage: 'download',
      version: '2.0.0',
      currentVersion: '1.0.0',
    })
  })

  test('a straggling progress event cannot redraw a download that already failed', async () => {
    // A late provider frame must not put the compact progress card back over the
    // recovery sheet after the failed download has already settled.
    const b = bootWithUpdate('2.0.0')
    b.updater.downloadImpl = async () => {
      throw new Error('net::ERR_CONNECTION_RESET')
    }

    b.launch()
    await flush()
    expect(shown()!.phase).toBe('failed')

    b.updater.emit('download-progress', { percent: 80 })
    expect(shown()!.phase).toBe('failed')
    expect(progress.at(-1)).toBe(-1) // and the taskbar stays cleared
  })
})

describe('updates cannot be paused', () => {
  beforeEach(pinInstalledMac)

  test('a pause saved by an older build no longer holds back the launch update', async () => {
    // a critical release has to reach every install; a date picked months ago must not stop it
    fs.writeFileSync(stateFile(), JSON.stringify({ pausedUntil: '2999-01-01' }))
    const b = bootWithUpdate()
    expect(handlers.has('update:set-pause')).toBe(false)
    expect(handlers.has('update:pause-state')).toBe(false)
    b.launch()
    await flush()
    expect(b.updater.checks).toBe(1)
    expect(b.updater.downloads).toBe(1)
  })
})

describe('the mid-session update', () => {
  beforeEach(pinInstalledMac)

  /** the app has been open a while and a release lands */
  async function midSession(version = '2.0.0', options: BootOptions = {}): Promise<Booted> {
    const b = bootWithUpdate(version, options)
    advance(3 * 60 * MINUTE)
    b.tick()
    await flush()
    return b
  }

  test('a release found mid-session downloads quietly, then offers itself in the corner', async () => {
    // the user is in the middle of something: a download they never asked for is not worth a
    // word, a full-window dialog is worse, and an unannounced restart would take their work with it
    const b = bootWithUpdate('2.0.0')
    const finish = deferred()
    b.updater.downloadImpl = () => finish.promise
    advance(3 * 60 * MINUTE)
    b.tick()
    await flush()
    expect(b.updater.downloads).toBe(1)
    b.updater.emit('download-progress', { percent: 50 })
    expect(pushed).toEqual([])
    expect(progress).toEqual([]) // not even the taskbar

    finish.resolve()
    await flush()
    expect(dialogs).toEqual([])
    expect(b.updater.quitArgs).toEqual([])
    expect(pushed).toEqual([
      { phase: 'ready', version: '2.0.0', currentVersion: '1.0.0' },
    ])
  })

  test('a menu check during a quiet download brings it on screen', async () => {
    // "is anything happening?" deserves the true answer, and a second check would start a
    // second download over the first
    const b = bootWithUpdate('2.0.0')
    const finish = deferred()
    b.updater.downloadImpl = () => finish.promise
    advance(3 * 60 * MINUTE)
    b.tick()
    await flush()
    b.updater.emit('download-progress', { percent: 30 })

    expect(await b.checkNow('interactive')).toEqual({ status: 'in-progress' })
    expect(b.updater.checks).toBe(1)
    expect(shown()).toEqual({
      phase: 'downloading',
      fraction: 0.3,
      version: '2.0.0',
      currentVersion: '1.0.0',
    })
    // visible from here on, taskbar included
    b.updater.emit('download-progress', { percent: 60 })
    expect(shown()!.fraction).toBe(0.6)
    expect(progress).toEqual([0.6])

    finish.resolve()
    await flush()
    expect(shown()!.phase).toBe('ready')
  })

  test('once an update is on disk the checker stands down until the restart', async () => {
    // nothing newer can install before this one does, so checking again is pure noise — and a
    // fresh card for the same version would stack a nag on someone who already saw it
    const b = await midSession()
    for (let i = 0; i < 3; i++) {
      advance(3 * 60 * MINUTE)
      b.tick()
      await flush()
    }
    expect(b.updater.checks).toBe(1)
    expect(b.updater.downloads).toBe(1)
    expect(pushed).toHaveLength(1)
  })

  test('a version already downloaded is still installed at the next launch', async () => {
    await midSession()
    const restarted = bootWithUpdate('2.0.0')
    reportSettledIdle()
    restarted.launch()
    await flush()
    expect(restarted.updater.quitArgs).toEqual([[false, true]])
  })

  test('with no window open it still downloads, and the card waits for the renderer', async () => {
    // macOS keeps running with every window closed; the next window to mount asks for the card
    await midSession('2.0.0', { window: null })
    expect(dialogs).toEqual([])
    expect(handlers.get('update:pending')!(null)).toEqual({
      phase: 'ready',
      version: '2.0.0',
      currentVersion: '1.0.0',
    })
  })

  test('"Install now" restarts without downloading again', async () => {
    const b = await midSession()
    expect(action('install')).toBe('installing')
    expect(b.updater.downloads).toBe(1)
    expect(b.updater.quitArgs).toEqual([[false, true]])
  })

  test('dismissing the ready card leaves it to install on quit', async () => {
    // the ✕ is safe because a normal quit installs the download (autoInstallOnAppQuit); what it
    // must not do is throw the download away or bring the card back on the next tick
    const b = await midSession()
    expect(action('later')).toBe('dismissed')
    expect(shown()).toBeNull()
    expect(b.updater.autoInstallOnAppQuit).toBe(true)

    advance(3 * 60 * MINUTE)
    b.tick()
    await flush()
    expect(b.updater.downloads).toBe(1)
    expect(shown()).toBeNull()

    // asking brings it back rather than checking again
    expect(await b.checkNow('interactive')).toEqual({ status: 'in-progress' })
    expect(b.updater.checks).toBe(1)
    expect(shown()!.phase).toBe('ready')
  })

  test('an action with no card left does nothing at all', async () => {
    // a stale renderer (or a double click) must not install a version nobody offered
    const b = boot()
    expect(action('install')).toBe('ignored')
    expect(b.updater.downloads).toBe(0)
  })

  test('an action this build does not know is ignored, not treated as a dismissal', async () => {
    // a renderer from a different version is exactly the situation an updater is in the middle of
    await midSession()
    expect(action('some-future-button')).toBe('ignored')
    expect(shown()!.phase).toBe('ready')
  })

  test('a stale dismissal cannot hide a download already in progress', async () => {
    const b = bootWithUpdate('2.0.0')
    const finish = deferred()
    b.updater.downloadImpl = () => finish.promise
    await b.checkNow('interactive')
    expect(shown()!.phase).toBe('downloading')

    // once main has moved on, a dismissal aimed at the card before must not remove Cancel
    expect(action('later')).toBe('ignored')
    expect(shown()!.phase).toBe('downloading')

    action('cancel')
    finish.resolve()
    await flush()
  })

  test('status-only sheets reject install and download actions', async () => {
    const b = boot()
    await b.checkNow('interactive')
    expect(shown()!.phase).toBe('current')
    expect(action('install')).toBe('ignored')
    expect(action('manual-download')).toBe('ignored')
    expect(b.updater.downloads).toBe(0)
    expect(opened).toEqual([])
  })

  test('a failed background download is a corner card, and waving it off holds until the next launch', async () => {
    const b = bootWithUpdate('2.0.0')
    b.updater.downloadImpl = async () => {
      throw new Error('net::ERR_CONNECTION_RESET')
    }
    advance(3 * 60 * MINUTE)
    b.tick()
    await flush()
    expect(dialogs).toEqual([])
    expect(shown()).toEqual({
      phase: 'failed',
      stage: 'download',
      version: '2.0.0',
      currentVersion: '1.0.0',
    })

    // a ✕ on a problem nobody asked about means "leave it": the next tick must not raise it again
    expect(action('later')).toBe('dismissed')
    b.updater.downloadImpl = async () => ({})
    advance(3 * 60 * MINUTE)
    b.tick()
    await flush()
    expect(b.updater.downloads).toBe(1)
    expect(shown()).toBeNull()

    const restarted = bootWithUpdate('2.0.0')
    restarted.launch()
    await flush()
    expect(restarted.updater.downloads).toBe(2)
  })

  test('Try again after a failed download downloads again and asks, never restarts', async () => {
    const b = bootWithUpdate('2.0.0')
    b.updater.downloadImpl = async () => {
      throw new Error('net::ERR_CONNECTION_RESET')
    }
    advance(3 * 60 * MINUTE)
    b.tick()
    await flush()

    b.updater.downloadImpl = async () => ({})
    expect(action('retry')).toBe('downloading')
    // the user is watching now, so the retry is visible
    expect(shown()!.phase).toBe('downloading')
    await flush()
    expect(b.updater.downloads).toBe(2)
    expect(shown()!.phase).toBe('ready')
    expect(b.updater.quitArgs).toEqual([])
  })

  test('a card waiting on an answer is not swept aside by a background download', async () => {
    // the user left the menu check's failure open; a release found behind it can wait a tick
    const b = boot()
    b.updater.checkImpl = () => {
      throw new Error('offline')
    }
    await b.checkNow('interactive')
    b.updater.checkImpl = () => ({ isUpdateAvailable: true, updateInfo: { version: '2.0.0' } })
    advance(3 * 60 * MINUTE)
    b.tick()
    await flush()
    expect(b.updater.downloads).toBe(0)
    expect(shown()!.phase).toBe('check-failed')
  })

  test('Squirrel refusing the download after it lands shows up now, not as a surprise at quit', async () => {
    // on macOS the zip is handed to Squirrel once it is on disk, and Squirrel reports a bad bundle
    // later, as an event. Left unheard, the card would promise an install that quitting never does
    const b = await midSession()
    b.updater.emit('error', new Error('Code signature did not match'))
    expect(shown()).toEqual({
      phase: 'failed',
      stage: 'download',
      version: '2.0.0',
      currentVersion: '1.0.0',
    })

    expect(action('retry')).toBe('downloading')
    await flush()
    expect(b.updater.downloads).toBe(2)
    expect(shown()!.phase).toBe('ready')
  })

  test('an error from a failing check never turns into an update problem', async () => {
    // checks and downloads report failure through their own promises too; only what happens
    // after a download is heard through the event
    const b = boot()
    b.updater.emit('error', new Error('getaddrinfo ENOTFOUND'))
    await b.checkNow()
    expect(shown()).toBeNull()
  })
})

describe('install on quit', () => {
  test('it is on from the first moment, before any download can finish', () => {
    // electron-updater reads the flag when a download completes — that is when it registers its
    // quit handler (Windows, Linux) or hands the zip to Squirrel (macOS). Turned on any later,
    // the download that is already done would never install on quit
    const b = boot()
    expect(b.updater.autoInstallOnAppQuit).toBe(true)
    expect(b.updater.downloads).toBe(0)
  })
})

describe('install when idle', () => {
  beforeEach(pinInstalledMac)

  /** a ready card — downloaded mid-session — the state every one of these starts from */
  async function offered(): Promise<Booted> {
    const b = bootWithUpdate('2.0.0')
    advance(3 * 60 * MINUTE)
    b.tick()
    await flush()
    expect(shown()!.phase).toBe('ready')
    return b
  }

  test('it is already downloaded, so it installs the moment the app is quiet enough', async () => {
    // the download happened before the card was offered; waiting for idle to START a 150MB
    // download would put the restart minutes past the quiet moment it was promised for
    const b = await offered()
    expect(action('install-when-idle')).toBe('armed')
    await flush()
    expect(b.updater.downloads).toBe(1)
    expect(shown()!.phase).toBe('armed')
    expect(b.updater.quitArgs).toEqual([])

    reportBusy(false)
    advance(30 * 1000)
    reportBusy(false)
    await flush()
    expect(b.updater.quitArgs).toEqual([])

    advance(40 * 1000)
    reportBusy(false)
    await flush()
    expect(b.updater.quitArgs).toEqual([[false, true]])
    // already downloaded: the quiet moment must not be spent downloading again
    expect(b.updater.downloads).toBe(1)
  })

  test('a running turn is never interrupted', async () => {
    // the promise the button makes; swapping the binary out from under a running agent loses work
    const b = await offered()
    action('install-when-idle')
    await flush()

    for (let i = 0; i < 10; i++) {
      advance(30 * 1000)
      reportBusy(true)
      await flush()
    }
    expect(b.updater.quitArgs).toEqual([])

    // and the idle clock starts from the moment work stops, not from when it was armed
    reportBusy(false)
    advance(30 * 1000)
    reportBusy(false)
    await flush()
    expect(b.updater.quitArgs).toEqual([])

    advance(40 * 1000)
    reportBusy(false)
    await flush()
    expect(b.updater.quitArgs).toEqual([[false, true]])
  })

  test('an idle time that is always 0 counts as unknown rather than blocking forever', async () => {
    // Wayland reports no input idleness at all; that must not strand the update
    const b = await offered()
    action('install-when-idle')
    await flush()
    systemIdleSeconds = 0
    reportBusy(false)
    advance(70_000)
    for (let i = 0; i < 5; i++) reportBusy(false)
    expect(b.updater.quitArgs).toEqual([])

    for (let i = 0; i < 10; i++) reportBusy(false)
    expect(b.updater.quitArgs).toEqual([[false, true]])
  })

  test('an idle purchased session blocks restart and starts a fresh settle window when it ends', async () => {
    const b = await offered()
    reportBusy(false, true)
    action('install-when-idle')
    await flush()

    for (let i = 0; i < 5; i++) {
      advance(30_000)
      reportBusy(false, true)
      b.tick()
    }
    expect(b.updater.quitArgs).toEqual([])
    expect(shown()!.phase).toBe('armed')

    reportBusy(false, false)
    advance(30_000)
    reportBusy(false, false)
    expect(b.updater.quitArgs).toEqual([])
    advance(30_000)
    reportBusy(false, false)
    expect(b.updater.quitArgs).toEqual([[false, true]])
  })

  test('a new session resets the settle window even without a running turn', async () => {
    const b = await offered()
    reportBusy(false)
    action('install-when-idle')
    await flush()
    advance(50_000)
    reportBusy(false, true)
    advance(20_000)
    reportBusy(false, false)
    b.tick()
    expect(b.updater.quitArgs).toEqual([])
    advance(60_000)
    reportBusy(false)
    expect(b.updater.quitArgs).toEqual([[false, true]])
  })

  test('explicit restart still installs while a purchased session is open', async () => {
    const b = await offered()
    reportBusy(false, true)
    action('install-when-idle')
    await flush()
    expect(action('install')).toBe('installing')
    expect(b.updater.quitArgs).toEqual([[false, true]])
  })

  test('a renderer that went quiet does not count as idle', async () => {
    // a reloading or crashed renderer reports nothing; "no news" is not "nothing is running"
    const b = await offered()
    action('install-when-idle')
    await flush()
    reportBusy(false)

    advance(10 * MINUTE)
    b.tick()
    await flush()
    expect(b.updater.quitArgs).toEqual([])

    // the stale stretch does not count toward the settle time either
    reportBusy(false)
    await flush()
    expect(b.updater.quitArgs).toEqual([])

    advance(70 * 1000)
    reportBusy(false)
    await flush()
    expect(b.updater.quitArgs).toEqual([[false, true]])
  })

  test('arming while already idle still leaves a beat before the restart', async () => {
    // otherwise "Install when idle" behaves exactly like "Install" for anyone who is not mid-turn,
    // and the app vanishes a second after they chose the gentler option
    const b = await offered()
    reportBusy(false)
    advance(5 * MINUTE)
    reportBusy(false)
    await flush()

    action('install-when-idle')
    await flush()
    advance(30 * 1000)
    reportBusy(false)
    await flush()
    expect(b.updater.quitArgs).toEqual([])

    advance(40 * 1000)
    reportBusy(false)
    await flush()
    expect(b.updater.quitArgs).toEqual([[false, true]])
  })

  test('"Install now" on an armed card does not wait, and does not re-download', async () => {
    const b = await offered()
    action('install-when-idle')
    await flush()
    reportBusy(true)

    expect(action('install')).toBe('installing')
    expect(b.updater.downloads).toBe(1)
    expect(b.updater.quitArgs).toEqual([[false, true]])
  })

  test('cancelling disarms it', async () => {
    const b = await offered()
    action('install-when-idle')
    await flush()
    expect(action('cancel')).toBe('cancelled')
    // back to the choice, not to nothing: the download is still there and still installs on quit
    expect(shown()!.phase).toBe('ready')

    for (let i = 0; i < 10; i++) {
      advance(30 * 1000)
      reportBusy(false)
      await flush()
    }
    expect(b.updater.quitArgs).toEqual([])
  })
})

describe('the explicit check', () => {
  // The menu item answers in a sheet while it checks, because someone is waiting on it; a release
  // it finds downloads in the corner card like any other.
  beforeEach(pinInstalledMac)

  test('a release found by the menu downloads in the corner and waits for an answer', async () => {
    const b = bootWithUpdate('2.0.0')
    const finish = deferred()
    b.updater.downloadImpl = () => finish.promise
    await b.checkNow('interactive')
    expect(phases()).toEqual(['checking', 'downloading'])
    finish.resolve()
    await flush()
    expect(shown()!.phase).toBe('ready')
    expect(b.updater.quitArgs).toEqual([])
  })

  test('the retired "skip" action is ignored, not treated as a dismissal', async () => {
    const b = bootWithUpdate('2.0.0')
    await b.checkNow('interactive')
    await flush()
    expect(action('skip')).toBe('ignored')
    expect(shown()!.phase).toBe('ready')
  })

  test('"Install now" restarts', async () => {
    const b = bootWithUpdate('2.0.0')
    await b.checkNow('interactive')
    await flush()
    expect(action('install')).toBe('installing')
    expect(b.updater.downloads).toBe(1)
    expect(b.updater.quitArgs).toEqual([[false, true]])
  })

  test('a version cancelled earlier is fair game when the user asks for it', async () => {
    const b = bootWithUpdate('2.0.0')
    const finish = deferred()
    b.updater.downloadImpl = () => finish.promise
    b.launch()
    await flush()
    action('cancel')
    finish.resolve()
    await flush()

    b.updater.downloadImpl = async () => ({})
    await b.checkNow('interactive')
    await flush()
    expect(b.updater.downloads).toBe(2)
    expect(shown()!.phase).toBe('ready')
  })

  test('a failed explicit check can be retried from the sheet', async () => {
    const b = boot()
    b.updater.checkImpl = () => {
      throw new Error('offline')
    }
    await b.checkNow('interactive')
    expect(shown()!.phase).toBe('check-failed')

    b.updater.checkImpl = () => ({ isUpdateAvailable: false })
    expect(action('check-again')).toBe('checking')
    await flush()
    expect(b.updater.checks).toBe(2)
    expect(shown()!.phase).toBe('current')
  })
})

describe('installing', () => {
  beforeEach(pinInstalledMac)

  test('Windows hands the downloaded update to NSIS with its window, and relaunches', async () => {
    // A silent NSIS run shows nothing for the minute or more the app is gone; people reopened
    // Freebuff or shut down in that time and were left with no app. With its window the installer
    // says what it is doing, names itself on the shutdown screen and shows its own errors.
    stubProcess('platform', 'win32')
    const b = bootWithUpdate()
    reportSettledIdle()
    b.launch()
    await flush()
    expect(b.updater.quitArgs).toEqual([[false, true]])
  })

  test('only the restart into an update reports itself, so main can keep paid hours held for it', async () => {
    // A quit that ends hosted sessions retires the rest of each paid hour; the update restart
    // relaunches at once, so it must hold them instead (main.cjs before-quit, docs/crash-safety.md)
    const b = bootWithUpdate()
    const restarting = () =>
      (b.handle as { restartingForUpdate: () => boolean }).restartingForUpdate()
    reportBusy(false, true)
    b.launch()
    await flush()
    expect(shown()!.phase).toBe('armed')
    // waiting on an open session is not a restart, nor is the install-on-quit a ready card leaves
    expect(restarting()).toBe(false)
    expect(action('cancel')).toBe('cancelled')
    expect(restarting()).toBe(false)

    expect(action('install')).toBe('installing')
    expect(b.updater.quitArgs).toEqual([[false, true]])
    expect(restarting()).toBe(true)

    // Squirrel refused it: the app stays up, and its next quit is an ordinary one
    b.updater.emit('error', new Error('Code signature did not match'))
    expect(shown()!.phase).toBe('failed')
    expect(restarting()).toBe(false)
  })

  test('Freebuff owns the download, and a finished one installs on quit', async () => {
    // autoDownload would take the download out of Freebuff's hands, and with it the Cancel button.
    // Install-on-quit cannot undo a cancel: a cancelled download never finishes, so there is
    // nothing for it to install
    const b = boot()
    expect(b.updater.autoDownload).toBe(false)
    expect(b.updater.autoInstallOnAppQuit).toBe(true)
    expect(b.updater.disableWebInstaller).toBe(true)
    expect(b.updater.autoRunAppAfterInstall).toBe(true)
  })

  test('download progress drives the taskbar and stops when the download does', async () => {
    const b = bootWithUpdate()
    const started = deferred()
    const finish = deferred()
    b.updater.downloadImpl = () => {
      started.resolve()
      return finish.promise
    }

    b.launch()
    await started.promise
    b.updater.emit('download-progress', { percent: 42 })
    // a provider that reports no total sends percent: NaN — Infinity or NaN on the taskbar is a
    // stuck progress bar
    b.updater.emit('download-progress', { percent: NaN })
    b.updater.emit('download-progress', { percent: -20 })
    b.updater.emit('download-progress', { percent: 180 })
    expect(progress).toEqual([0.42, 0, 0, 1])

    finish.resolve()
    await flush()
    expect(progress).toEqual([0.42, 0, 0, 1, -1]) // -1 clears the bar

    // the listener is per-download; leaking one means a later download drives the bar twice
    b.updater.emit('download-progress', { percent: 90 })
    expect(progress).toEqual([0.42, 0, 0, 1, -1])
  })

  test('a failed download offers a manual download and can be retried', async () => {
    const b = bootWithUpdate()
    b.updater.downloadImpl = async () => {
      throw new Error('net::ERR_CONNECTION_RESET')
    }

    b.launch()
    await flush()
    expect(progress.at(-1)).toBe(-1)
    expect(shown()!.phase).toBe('failed')
    expect(dialogs).toEqual([])

    expect(action('manual-download')).toBe('opened-download')
    await flush()
    expect(opened).toEqual([
      'https://freebuff.com/api/desktop/download/mac-arm64',
    ])

    // A separate failure can be retried without restarting the app; the
    // in-flight flag must have been cleared before the recovery card appeared.
    const retry = bootWithUpdate()
    retry.updater.downloadImpl = async () => {
      throw new Error('first attempt')
    }
    retry.launch()
    await flush()
    retry.updater.downloadImpl = async () => ({})
    const before = retry.updater.downloads
    expect(action('retry')).toBe('downloading')
    await flush()
    expect(retry.updater.downloads).toBe(before + 1)
    expect(shown()!.phase).toBe('ready')
    expect(retry.updater.quitArgs).toEqual([])
  })

  test('Try again after a failed install goes straight back to installing', async () => {
    // the user had already chosen the restart; making them choose it twice is a second failure
    const b = bootWithUpdate()
    reportSettledIdle()
    b.launch()
    await flush()
    b.updater.emit('error', new Error('ditto: Couldn’t posix_spawn'))
    expect(shown()).toMatchObject({ phase: 'failed', stage: 'install' })

    expect(action('retry')).toBe('installing')
    await flush()
    expect(b.updater.downloads).toBe(2)
    expect(b.updater.quitArgs).toHaveLength(2)
    expect(shown()!.phase).toBe('installing')
  })

  test('dismissing a failed update opens nothing', async () => {
    const b = bootWithUpdate()
    b.updater.downloadImpl = async () => {
      throw new Error('boom')
    }
    b.launch()
    await flush()
    expect(action('later')).toBe('dismissed')
    expect(opened).toEqual([])
    expect(shown()).toBeNull()
  })

  test('a failed browser handoff restores the recovery sheet', async () => {
    const b = bootWithUpdate()
    b.updater.downloadImpl = async () => {
      throw new Error('download failed')
    }
    b.launch()
    await flush()
    expect(shown()!.phase).toBe('failed')
    openExternalImpl = async () => {
      throw new Error('no default browser')
    }

    expect(action('manual-download')).toBe('opened-download')
    expect(shown()).toBeNull()
    await flush()
    expect(shown()!.phase).toBe('failed')
    expect(opened).toEqual([])
  })

  test('an install failure that arrives as an event still reaches the manual fallback', async () => {
    // on macOS the verified ZIP is handed to Squirrel after downloadUpdate resolves, and that final
    // native step reports failure by emitting 'error' — nothing rejects
    const b = bootWithUpdate()
    reportSettledIdle()
    b.launch()
    await flush()
    expect(dialogs).toEqual([])

    b.updater.emit('error', new Error('ditto: Couldn’t posix_spawn'))
    await flush()
    expect(shown()!.phase).toBe('failed')
    expect(action('manual-download')).toBe('opened-download')
    await flush()
    expect(opened).toEqual([
      'https://freebuff.com/api/desktop/download/mac-arm64',
    ])
  })

  test('an install that both emits and throws falls back once, not twice', async () => {
    // BaseUpdater reports a failed handoff as an 'error' event, and a native step can throw too;
    // hearing both must not stack a second failure card on the first
    const b = bootWithUpdate()
    b.updater.quitImpl = () => {
      b.updater.emit('error', new Error('EACCES'))
      throw new Error('EACCES')
    }
    reportSettledIdle()
    b.launch()
    await flush()
    expect(pushed.filter((card) => card?.phase === 'failed')).toHaveLength(1)
    b.updater.emit('error', new Error('late'))
    expect(pushed.filter((card) => card?.phase === 'failed')).toHaveLength(1)
  })

  test('a check that fires mid-download is ignored', async () => {
    // a tick during a long download would otherwise start a second download over the first
    const b = bootWithUpdate()
    const started = deferred()
    const finish = deferred()
    b.updater.downloadImpl = () => {
      started.resolve()
      return finish.promise
    }

    b.launch()
    await started.promise
    advance(3 * 60 * MINUTE)
    b.tick()
    await b.checkNow('interactive')
    expect(b.updater.checks).toBe(1)
    expect(b.updater.downloads).toBe(1)

    finish.resolve()
    await flush()
  })

  test('a window that closed mid-install does not break the install', async () => {
    // setProgressBar on a destroyed BrowserWindow throws; the install itself must survive it
    const b = bootWithUpdate('2.0.0', {
      window: {
        setProgressBar: () => {
          throw new Error('Object has been destroyed')
        },
      },
    })
    reportSettledIdle()
    b.launch()
    await flush()
    expect(b.updater.quitArgs).toEqual([[false, true]])
  })

  /** a downloaded update sitting on the ready card, so the install is one synchronous action away */
  async function readyToInstall(version = '2.0.0'): Promise<Booted> {
    const b = bootWithUpdate(version)
    advance(3 * 60 * MINUTE)
    b.tick()
    await flush()
    expect(shown()!.phase).toBe('ready')
    return b
  }

  const INSTALL_TIMEOUT_MS = 5 * 60 * 1000
  /** takes the install, and returns the watchdog it armed on the way */
  const installAndCatchWatchdog = (): ArmedTimer => {
    const timers = armedTimers(() => {
      expect(action('install')).toBe('installing')
    })
    const watchdog = timers.find((timer) => timer.delay === INSTALL_TIMEOUT_MS)
    expect(watchdog).toBeDefined()
    return watchdog!
  }

  test('an install that neither restarts the app nor errors ends at the manual download', async () => {
    // The reported loop: Install now, "Installing Freebuff 2.0.0" in the corner for hours, a
    // manual restart, and the same again. electron-updater has two ways to return from
    // quitAndInstall having done nothing and said nothing — MacUpdater waiting on a Squirrel
    // `update-downloaded` that never arrives, and BaseUpdater refusing a repeat install with a
    // log line and no error — and `installing` used to be the end of the state machine.
    const b = await readyToInstall()
    const watchdog = installAndCatchWatchdog()
    expect(shown()!.phase).toBe('installing')
    expect(b.updater.quitArgs).toEqual([[false, true]])

    watchdog.run()
    // the same recovery card every other post-download failure lands on
    expect(shown()).toEqual({
      phase: 'failed',
      stage: 'install',
      version: '2.0.0',
      currentVersion: '1.0.0',
    })
    expect(action('manual-download')).toBe('opened-download')
  })

  test('a reported install hands the session back to the checker and the quit guard', async () => {
    // `installing` is not just a card: `checkNow` and `updateInFlight` stand down behind it, and
    // main.cjs's before-quit reads `restartingForUpdate` to skip the "Freebuff is still working"
    // confirmation. A phantom install took all three with it for the rest of the session.
    const b = await readyToInstall()
    const restarting = () =>
      (b.handle as { restartingForUpdate: () => boolean }).restartingForUpdate()
    const watchdog = installAndCatchWatchdog()
    expect(restarting()).toBe(true)
    expect(await handlers.get('update:check')!(null)).toEqual({
      status: 'in-progress',
    })

    watchdog.run()
    expect(restarting()).toBe(false)
    expect(await handlers.get('update:check')!(null)).toEqual({
      status: 'available',
      version: '2.0.0',
    })
  })

  test('the watchdog is disarmed as soon as the card leaves installing', async () => {
    // An install that reports itself — the macOS 'error' event — is already handled, and a
    // watchdog left running past it would fail the retry the user chose five minutes in.
    const b = await readyToInstall()
    const watchdog = installAndCatchWatchdog()

    const cleared = clearedTimers(() => {
      b.updater.emit('error', new Error('ditto: Couldn’t posix_spawn'))
    })
    expect(shown()!.phase).toBe('failed')
    expect(cleared).toEqual([watchdog.handle])
  })
})

describe('the manual download link', () => {
  // the wrong link here hands a user a binary that will not run on their machine, and it is only
  // ever exercised on a path where the automatic update has already failed
  // (darwin/arm64 is not repeated here — the install-failure tests above already assert it)
  const cases: { platform: string; arch: string; url: string }[] = [
    {
      platform: 'darwin',
      arch: 'x64',
      url: 'https://freebuff.com/api/desktop/download/mac-intel',
    },
    {
      platform: 'win32',
      arch: 'x64',
      url: 'https://freebuff.com/api/desktop/download/windows',
    },
    {
      platform: 'win32',
      arch: 'arm64',
      url: 'https://freebuff.com/api/desktop/download/windows-arm64',
    },
    {
      platform: 'linux',
      arch: 'x64',
      url: 'https://freebuff.com/api/desktop/download/linux',
    },
    { platform: 'freebsd', arch: 'x64', url: 'https://freebuff.com/desktop' },
  ]

  for (const { platform, arch, url } of cases) {
    test(`${platform}/${arch} is sent to ${url}`, async () => {
      stubProcess('platform', platform)
      stubProcess('arch', arch)
      stubProcess(
        'execPath',
        '/Applications/Freebuff.app/Contents/MacOS/Freebuff',
      )
      const b = bootWithUpdate()
      b.updater.downloadImpl = async () => {
        throw new Error('nope')
      }
      await b.checkNow('interactive')
      await flush()
      expect(shown()!.phase).toBe('failed')
      expect(action('manual-download')).toBe('opened-download')
      await flush()
      expect(opened).toEqual([url])
    })
  }

  test('a baseline Windows build falls back to the compatible installer', async () => {
    stubProcess('platform', 'win32')
    stubProcess('arch', 'x64')
    const b = bootWithUpdate('2.0.0', { releaseFlavor: 'baseline' })
    b.updater.downloadImpl = async () => {
      throw new Error('nope')
    }

    await b.checkNow('interactive')
    await flush()
    expect(action('manual-download')).toBe('opened-download')
    await flush()

    expect(opened).toEqual([
      'https://freebuff.com/api/desktop/download/windows-baseline',
    ])
  })
})

describe('macOS translocation', () => {
  beforeEach(() => {
    stubProcess('platform', 'darwin')
    stubProcess('arch', 'arm64')
  })

  // a bundle running from the DMG or from Gatekeeper's read-only quarantine copy cannot replace
  // itself: Squirrel reports success and the next launch is the same old build
  for (const execPath of [
    '/Volumes/Freebuff 1.0.0/Freebuff.app/Contents/MacOS/Freebuff',
    '/private/var/folders/x/AppTranslocation/ABC/d/Freebuff.app/Contents/MacOS/Freebuff',
  ]) {
    test(`a bundle at ${execPath.split('/')[1]} is sent to the installer instead of self-updating`, async () => {
      stubProcess('execPath', execPath)
      const b = bootWithUpdate()
      await b.checkNow('interactive')
      await flush()

      expect(b.updater.downloads).toBe(0)
      expect(shown()!.phase).toBe('translocated')
      expect(dialogs).toEqual([])
      expect(action('manual-download')).toBe('opened-download')
      await flush()
      expect(opened).toEqual([
        'https://freebuff.com/api/desktop/download/mac-arm64',
      ])
    })
  }

  test('an installed bundle updates itself', async () => {
    stubProcess(
      'execPath',
      '/Applications/Freebuff.app/Contents/MacOS/Freebuff',
    )
    const b = bootWithUpdate()
    await b.checkNow('interactive')
    await flush()
    expect(b.updater.downloads).toBe(1)
    expect(opened).toEqual([])
  })

  test('declining the move leaves the app installable again later', async () => {
    // the guard sets the in-flight flag before it returns; not clearing it would make every later
    // "Install" a no-op for the rest of the session
    stubProcess(
      'execPath',
      '/Volumes/Freebuff/Freebuff.app/Contents/MacOS/Freebuff',
    )
    const b = bootWithUpdate()
    await b.checkNow('interactive')
    await flush()
    expect(shown()!.phase).toBe('translocated')
    expect(action('later')).toBe('dismissed')
    expect(opened).toEqual([])

    stubProcess(
      'execPath',
      '/Applications/Freebuff.app/Contents/MacOS/Freebuff',
    )
    await b.checkNow('interactive')
    await flush()
    expect(b.updater.downloads).toBe(1)
  })
})

/**
 * main.cjs owns the busy signal and hands it in; the updater only listens for the IPC that
 * feeds it. If that wiring ever came apart there would be no error anywhere — the updater
 * would keep working off its own private signal, and the quit guard would see silence
 * forever, which reads exactly like "nothing is running" and abandons the turn.
 */
describe('the busy signal main.cjs shares with the quit guard', () => {
  const signal = () =>
    (
      require('./busy.cjs') as {
        createBusySignal: () => { busy(now: number): boolean; idle(now: number): boolean }
      }
    ).createBusySignal()

  test('the renderer heartbeat lands in the injected signal, not a private one', () => {
    const busy = signal()
    boot({ busy })
    reportBusy(true)
    expect(busy.busy(Date.now())).toBe(true)
    reportBusy(false)
    expect(busy.busy(Date.now())).toBe(false)
    expect(busy.idle(Date.now())).toBe(true)
    reportBusy(false, true)
    // Open paid time only defers the updater: quitting does not gain a work warning.
    expect(busy.busy(Date.now())).toBe(false)
    expect(busy.idle(Date.now())).toBe(true)
  })

  test('the injected signal is the one the idle install reads', () => {
    // both consumers off one state: a busy app must not be restarted under it
    pinInstalledMac()
    const busy = signal()
    const b = bootWithUpdate('2.0.0', { busy })
    return b.checkNow('session').then(async () => {
      expect(shown()!.phase).toBe('ready')
      expect(action('install-when-idle')).toBe('armed')

      reportBusy(true)
      advance(MINUTE + 1)
      b.tick()
      expect(shown()!.phase).toBe('armed')

      reportSettledIdle()
      b.tick()
      await flush()
      expect(shown()!.phase).toBe('installing')
    })
  })
})

describe('release notes', () => {
  beforeEach(pinInstalledMac)

  /** a release lands mid-session carrying whatever electron-updater parsed out of latest.yml */
  async function offeredWith(releaseNotes: unknown): Promise<Booted> {
    const b = boot()
    b.updater.checkImpl = () => ({
      isUpdateAvailable: true,
      updateInfo: { version: '2.0.0', releaseNotes },
    })
    advance(3 * 60 * MINUTE)
    b.tick()
    await flush()
    return b
  }

  test('the ready card carries the notes latest.yml came with', async () => {
    // the card is where a user decides whether to restart, so what changed has to be on it
    await offeredWith('- Fixed the thing.\n- Added the other thing.')
    expect(shown()).toEqual({
      phase: 'ready',
      version: '2.0.0',
      currentVersion: '1.0.0',
      notes: '- Fixed the thing.\n- Added the other thing.',
    })
  })

  test('the notes follow the version through every later card', async () => {
    // a failed install re-offers the same version; its notes must not vanish on the way
    const b = await offeredWith('- One.')
    b.updater.emit('error', new Error('Code signature did not match'))
    expect(shown()).toMatchObject({ phase: 'failed', version: '2.0.0', notes: '- One.' })
    expect(action('install-when-idle')).toBe('ignored')
    b.updater.downloadImpl = () => deferred().promise
    action('retry')
    expect(shown()).toMatchObject({ phase: 'downloading', notes: '- One.' })
  })

  test('the manual check carries them too', async () => {
    const b = boot()
    b.updater.checkImpl = () => ({
      isUpdateAvailable: true,
      updateInfo: { version: '2.0.0', releaseNotes: '- One.' },
    })
    await b.checkNow('interactive')
    await flush()
    expect(shown()).toMatchObject({ phase: 'ready', notes: '- One.' })
  })

  test('the per-version array shape is flattened', async () => {
    await offeredWith([
      { version: '2.0.0', note: '- Two.' },
      { version: '1.9.0', note: '- One.' },
      { version: '1.8.0', note: null },
    ])
    expect(shown()!.notes).toBe('- Two.\n- One.')
  })

  // the renderer keys the list off the key's existence; an empty string would render a box
  for (const junk of [undefined, null, '', '  \n ', 42, { note: 'x' }, []]) {
    test(`no notes, blank notes, or junk (${JSON.stringify(junk)}) means no notes key at all`, async () => {
      await offeredWith(junk)
      expect(shown()!.phase).toBe('ready')
      expect('notes' in shown()!).toBe(false)
    })
  }

  test('a runaway entry is cut off rather than pushed whole', async () => {
    await offeredWith('x'.repeat(10_000))
    expect(shown()!.notes!.length).toBe(4000)
  })
})

/**
 * 0.0.194 and 0.0.195 sent every card to the local window, which the hosted workspace hides, so
 * their installs updated only on a full quit and a menu check looked like it did nothing. While the
 * hosted workspace is open these pin that the update reaches the user anyway: cards go to its page,
 * which then behaves as the local window always has. A page that cannot show them (no subscriber)
 * gets native answers to a menu check, and a mid-session release that installs once the workspace
 * is idle, because nothing on screen can ask.
 */
describe('the hosted workspace', () => {
  beforeEach(pinInstalledMac)

  interface FakeHostedWindow {
    setProgressBar: (fraction: number) => void
  }
  /** hosted-workspace.cjs `updateSurface`, with its state in the test's hands */
  function hostedSurface() {
    const surface = {
      open: true,
      listening: false,
      activityNow: 'idle' as 'idle' | 'busy' | null,
      brokerIdle: true as boolean | Promise<boolean>,
      brokerAsks: 0,
      cards: [] as (CardState | null)[],
      progress: [] as number[],
      win: null as FakeHostedWindow | null,
    }
    surface.win = { setProgressBar: (fraction) => void surface.progress.push(fraction) }
    return Object.assign(surface, {
      api: {
        isOpen: () => surface.open,
        window: () => (surface.open ? surface.win : null),
        activity: () => (surface.open ? surface.activityNow : null),
        listening: () => surface.open && surface.listening,
        send: (card: CardState | null) => void surface.cards.push(card),
        confirmIdle: async () => {
          surface.brokerAsks++
          return surface.brokerIdle
        },
      },
    })
  }
  type Hosted = ReturnType<typeof hostedSurface>
  const noteActivity = (b: Booted, lapsed = false) =>
    (b.handle as { noteActivity: (lapsed?: boolean) => void }).noteActivity(lapsed)

  /** a release found mid-session, with the hosted workspace open and its page reporting idle */
  async function midSession(hosted: Hosted, version = '2.0.0'): Promise<Booted> {
    const b = bootWithUpdate(version, { hosted: hosted.api })
    advance(3 * 60 * MINUTE)
    // the page has just spoken: the settle minute starts now
    noteActivity(b, true)
    b.tick()
    await flush()
    return b
  }

  test('every card reaches the hosted page as well as the hidden local window', async () => {
    const hosted = hostedSurface()
    const b = bootWithUpdate('2.0.0', { hosted: hosted.api })
    hosted.listening = true
    await b.checkNow('interactive')
    await flush()
    expect(hosted.cards.map((c) => c?.phase)).toEqual(phases())
    expect(hosted.cards.at(-1)).toEqual(shown())
    expect(hosted.progress.length).toBeGreaterThan(0)

    hosted.open = false
    action('later')
    expect(hosted.cards.at(-1)?.phase).toBe('ready')
    expect(shown()).toBeNull()
  })

  test('with no page showing cards, a mid-session release installs once the workspace has been idle a minute', async () => {
    const hosted = hostedSurface()
    const b = await midSession(hosted)
    // no ready card to wait on: nobody may ever see it
    expect(shown()!.phase).toBe('armed')
    expect(b.updater.quitArgs).toEqual([])

    advance(MINUTE + 1)
    b.tick()
    await flush()
    expect(hosted.brokerAsks).toBe(1)
    expect(b.updater.quitArgs).toEqual([[false, true]])
    expect(dialogs).toEqual([])
  })

  test('a stale local heartbeat does not hold it back, but a fresh busy one does', async () => {
    // the hidden local renderer can be throttled silent; a fresh word from it still counts
    const hosted = hostedSurface()
    const b = await midSession(hosted)
    reportBusy(true)
    advance(MINUTE + 1)
    b.tick()
    await flush()
    expect(b.updater.quitArgs).toEqual([])

    reportBusy(false)
    noteActivity(b)
    advance(MINUTE + 1)
    b.tick()
    await flush()
    expect(b.updater.quitArgs).toEqual([[false, true]])
  })

  test('idleForRestart (an orchestrator-only restart) waits for the same quiet idle minute and the broker', async () => {
    const hosted = hostedSurface()
    const b = boot({ hosted: hosted.api })
    const idleForRestart = () => (b.handle as { idleForRestart: () => Promise<boolean> }).idleForRestart()
    // the page has just reported idle: the settle minute starts now
    noteActivity(b, true)
    expect(await idleForRestart()).toBe(false)
    advance(MINUTE + 1)
    expect(await idleForRestart()).toBe(true)
    expect(hosted.brokerAsks).toBe(1)

    // the broker says device work is running
    hosted.brokerIdle = false
    expect(await idleForRestart()).toBe(false)
    hosted.brokerIdle = true

    // someone is typing: no input pause
    systemIdleSeconds = 2
    expect(await idleForRestart()).toBe(false)
    systemIdleSeconds = Number.POSITIVE_INFINITY

    // the page reports busy, then goes silent: unknown is busy too
    hosted.activityNow = 'busy'
    noteActivity(b)
    advance(MINUTE + 1)
    expect(await idleForRestart()).toBe(false)
    hosted.activityNow = null
    expect(await idleForRestart()).toBe(false)

    // idle again, but only after a fresh settle minute
    hosted.activityNow = 'idle'
    noteActivity(b, true)
    expect(await idleForRestart()).toBe(false)
    advance(MINUTE + 1)
    expect(await idleForRestart()).toBe(true)
  })

  test('work in the hosted page holds the restart, and the settle minute starts again after it', async () => {
    const hosted = hostedSurface()
    const b = await midSession(hosted)
    hosted.activityNow = 'busy'
    noteActivity(b)
    advance(10 * MINUTE)
    b.tick()
    await flush()
    expect(b.updater.quitArgs).toEqual([])

    hosted.activityNow = 'idle'
    noteActivity(b)
    advance(30 * 1000)
    b.tick()
    await flush()
    expect(b.updater.quitArgs).toEqual([])

    advance(31 * 1000)
    b.tick()
    await flush()
    expect(b.updater.quitArgs).toEqual([[false, true]])
  })

  test('a hosted page that stopped reporting is not idle', async () => {
    const hosted = hostedSurface()
    const b = await midSession(hosted)
    hosted.activityNow = null
    advance(10 * MINUTE)
    b.tick()
    await flush()
    expect(b.updater.quitArgs).toEqual([])
    expect(shown()!.phase).toBe('armed')
  })

  test('device work the broker reports holds the restart', async () => {
    const hosted = hostedSurface()
    const b = await midSession(hosted)
    hosted.brokerIdle = false
    advance(MINUTE + 1)
    b.tick()
    await flush()
    expect(hosted.brokerAsks).toBe(1)
    expect(b.updater.quitArgs).toEqual([])
    expect(shown()!.phase).toBe('armed')

    hosted.brokerIdle = true
    advance(MINUTE)
    b.tick()
    await flush()
    expect(b.updater.quitArgs).toEqual([[false, true]])
  })

  test('Cancel while the broker is answering keeps the app running', async () => {
    const hosted = hostedSurface()
    const b = await midSession(hosted)
    const answer = deferred<boolean>()
    hosted.brokerIdle = answer.promise
    advance(MINUTE + 1)
    b.tick()
    await flush()
    // one question at a time, however many ticks pass
    b.tick()
    expect(hosted.brokerAsks).toBe(1)
    expect(action('cancel')).toBe('cancelled')
    answer.resolve(true)
    await flush()
    expect(b.updater.quitArgs).toEqual([])
    expect(shown()!.phase).toBe('ready')
  })

  test('a page that shows the cards gets the old behaviour: a ready card, and no restart until asked', async () => {
    const hosted = hostedSurface()
    hosted.listening = true
    const b = await midSession(hosted)
    expect(shown()!.phase).toBe('ready')
    expect(hosted.cards.at(-1)).toEqual(shown())
    advance(10 * MINUTE)
    b.tick()
    await flush()
    expect(b.updater.quitArgs).toEqual([])
    expect(dialogs).toEqual([])

    // Install when idle from the page's card waits on the page's own idle
    expect(action('install-when-idle')).toBe('armed')
    advance(MINUTE + 1)
    b.tick()
    await flush()
    expect(b.updater.quitArgs).toEqual([[false, true]])
  })

  test('without the hosted workspace a mid-session release still waits on the ready card', async () => {
    const hosted = hostedSurface()
    hosted.open = false
    const b = await midSession(hosted)
    expect(shown()!.phase).toBe('ready')
    advance(10 * MINUTE)
    b.tick()
    await flush()
    expect(b.updater.quitArgs).toEqual([])
    expect(hosted.brokerAsks).toBe(0)
  })

  describe('a menu check the hosted page cannot show', () => {
    test('says it is up to date in a native dialog', async () => {
      const hosted = hostedSurface()
      const b = boot({ hosted: hosted.api })
      await b.checkNow('interactive')
      expect(dialogs.map((d) => d.message)).toEqual(['Freebuff is up to date.'])
    })

    test('is answered by the page itself once it subscribes, with no dialog', async () => {
      const hosted = hostedSurface()
      hosted.listening = true
      const b = boot({ hosted: hosted.api })
      await b.checkNow('interactive')
      expect(dialogs).toEqual([])
      expect(hosted.cards.at(-1)?.phase).toBe('current')
    })

    test('announces the download once, then offers the restart, and Restart now installs', async () => {
      const hosted = hostedSurface()
      const b = bootWithUpdate('2.0.0', { hosted: hosted.api })
      const finish = deferred()
      b.updater.downloadImpl = () => finish.promise
      dialogAnswer = (options) => (options.buttons[0] === 'Restart now' ? 0 : options.cancelId ?? 0)
      await b.checkNow('interactive')
      await flush()
      for (const percent of [10, 50, 90]) b.updater.emit('download-progress', { percent })
      expect(dialogs.map((d) => d.message)).toEqual(['Downloading Freebuff 2.0.0…'])

      finish.resolve()
      await flush()
      await flush()
      expect(dialogs.map((d) => d.message)).toEqual([
        'Downloading Freebuff 2.0.0…',
        'Freebuff 2.0.0 is ready.',
      ])
      expect(b.updater.quitArgs).toEqual([[false, true]])
    })

    test('Later waits for the workspace to go idle instead of for a quit', async () => {
      // a dismissed update installs only on a full quit, which a macOS window close never is
      const hosted = hostedSurface()
      const b = bootWithUpdate('2.0.0', { hosted: hosted.api })
      await b.checkNow('interactive')
      await flush()
      await flush()
      expect(dialogs.at(-1)!.message).toBe('Freebuff 2.0.0 is ready.')
      expect(shown()!.phase).toBe('armed')
      expect(b.updater.quitArgs).toEqual([])

      noteActivity(b)
      advance(MINUTE + 1)
      b.tick()
      await flush()
      expect(b.updater.quitArgs).toEqual([[false, true]])
      // one answer per menu check: the armed card raised no second dialog
      expect(dialogs.map((d) => d.message)).toEqual(['Downloading Freebuff 2.0.0…', 'Freebuff 2.0.0 is ready.'])
    })

    test('a check made while an update waits for idle offers the restart', async () => {
      // reveal() leaves an armed card alone, so without this the menu item looks dead
      const hosted = hostedSurface()
      const b = await midSession(hosted)
      hosted.activityNow = 'busy'
      noteActivity(b)
      dialogAnswer = () => 0
      await b.checkNow('interactive')
      await flush()
      expect(dialogs.map((d) => d.message)).toEqual(['Freebuff 2.0.0 is ready.'])
      expect(b.updater.quitArgs).toEqual([[false, true]])
    })

    test('a failed check offers Try again, which asks again natively', async () => {
      const hosted = hostedSurface()
      const b = boot({ hosted: hosted.api })
      b.updater.checkImpl = () => {
        throw new Error('offline')
      }
      let answered = 0
      dialogAnswer = (options) => (options.buttons[1] === 'Try again' && answered++ === 0 ? 1 : 0)
      await b.checkNow('interactive')
      await flush()
      await flush()
      expect(dialogs.map((d) => d.message)).toEqual([
        'Couldn’t check for updates.',
        'Couldn’t check for updates.',
      ])
      expect(b.updater.checks).toBe(2)
    })

    test('a dialog answered after its card moved on does nothing', async () => {
      const hosted = hostedSurface()
      const b = bootWithUpdate('2.0.0', { hosted: hosted.api })
      const finish = deferred()
      b.updater.downloadImpl = () => finish.promise
      // the download dialog stays open while the download finishes behind it
      const late = deferred<number>()
      dialogAnswer = (options) => (options.message.startsWith('Downloading') ? late.promise : 1)
      await b.checkNow('interactive')
      await flush()
      finish.resolve()
      await flush()
      expect(shown()?.phase).not.toBe('downloading')
      // "Cancel download", too late to mean anything
      late.resolve(1)
      await flush()
      expect(b.updater.token?.cancelled).toBe(false)
      expect(b.updater.quitArgs).toEqual([])
    })
  })
})

describe('Windows installs only when the app drives it', () => {
  const pendingPath = () => path.join(userData, 'pending-update.json')
  const pending = () => JSON.parse(fs.readFileSync(pendingPath(), 'utf8'))
  const writePending = (record: object) =>
    fs.writeFileSync(pendingPath(), JSON.stringify(record))
  const offer = (version: string) => () => ({
    isUpdateAvailable: true,
    updateInfo: { version },
  })

  /** installAtLaunch from a fresh module, as main.cjs calls it before boot() */
  function launchInstall(
    options: { currentVersion?: string; isPackaged?: boolean; timeoutMs?: number } = {},
  ) {
    const reports: unknown[] = []
    delete require.cache[UPDATER]
    const result = require(UPDATER).installAtLaunch({
      currentVersion: options.currentVersion ?? '1.0.0',
      isPackaged: options.isPackaged ?? true,
      releaseFlavor: 'standard',
      report: (row: unknown) => void reports.push(row),
      ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    }) as Promise<boolean>
    return { result, reports }
  }

  beforeEach(() => {
    stubProcess('platform', 'win32')
    stubProcess('arch', 'x64')
  })

  test('nothing installs on quit; macOS and Linux keep install on quit', () => {
    // electron-updater's quit handler runs NSIS with no window and no relaunch after the app has
    // gone, and a shutdown or a reopen in the minute that takes has left people with no app
    expect(boot().updater.autoInstallOnAppQuit).toBe(false)
    for (const platform of ['darwin', 'linux']) {
      stubProcess('platform', platform)
      expect(boot().updater.autoInstallOnAppQuit).toBe(true)
    }
  })

  test('a finished download is recorded for the next launch, and so is the restart into it', async () => {
    const b = bootWithUpdate('2.0.0')
    reportBusy(false, true)
    b.launch()
    await flush()
    expect(shown()!.phase).toBe('armed')
    expect(pending()).toEqual({ version: '2.0.0', from: '1.0.0', launchAttempts: 0 })

    expect(action('install')).toBe('installing')
    expect(pending()).toEqual({
      version: '2.0.0',
      from: '1.0.0',
      launchAttempts: 0,
      started: { via: 'restart', at: now },
    })
  })

  test('nothing is recorded off Windows', async () => {
    pinInstalledMac()
    const b = bootWithUpdate('2.0.0')
    reportBusy(false, true)
    b.launch()
    await flush()
    expect(shown()!.phase).toBe('armed')
    expect(fs.existsSync(pendingPath())).toBe(false)
  })

  test('the next launch installs the update on disk before anything starts', async () => {
    writePending({ version: '2.0.0', from: '1.0.0', launchAttempts: 0 })
    packagedUpdater.checkImpl = offer('2.0.0')
    const { result } = launchInstall()
    expect(await result).toBe(true)
    expect(packagedUpdater.checks).toBe(1)
    expect(packagedUpdater.downloads).toBe(1)
    // with its window, and it starts the new version when done; main does the quit itself
    expect(packagedUpdater.installArgs).toEqual([[false, true]])
    expect(packagedUpdater.quitArgs).toEqual([])
    expect(packagedUpdater.autoInstallOnAppQuit).toBe(false)
    expect(pending()).toEqual({
      version: '2.0.0',
      from: '1.0.0',
      launchAttempts: 1,
      started: { via: 'launch', at: now },
    })
  })

  test('an install that did not take is reported, and a launch tries it only once', async () => {
    // the installer failed, or was ended: the app is still the old version. Trying again at every
    // launch could keep the app from ever opening, so this launch boots and the launch check offers it
    writePending({
      version: '2.0.0',
      from: '1.0.0',
      launchAttempts: 1,
      started: { via: 'launch', at: now - 3 * MINUTE },
    })
    const { result, reports } = launchInstall()
    expect(await result).toBe(false)
    expect(reports).toEqual([
      { outcome: 'not_installed', via: 'launch', from_version: '1.0.0', to_version: '2.0.0', minutes: 3 },
    ])
    expect(packagedUpdater.checks).toBe(0)
    expect(packagedUpdater.installArgs).toEqual([])
    // reported once; the attempt is kept, so a later download of the same version does not reset it
    expect(pending()).toEqual({ version: '2.0.0', from: '1.0.0', launchAttempts: 1 })
    const again = launchInstall()
    expect(await again.result).toBe(false)
    expect(again.reports).toEqual([])
  })

  test('a failed restart gets one try at the next launch', async () => {
    writePending({
      version: '2.0.0',
      from: '1.0.0',
      launchAttempts: 0,
      started: { via: 'restart', at: now - MINUTE },
    })
    packagedUpdater.checkImpl = offer('2.0.0')
    const { result, reports } = launchInstall()
    expect(await result).toBe(true)
    expect(reports).toEqual([
      { outcome: 'not_installed', via: 'restart', from_version: '1.0.0', to_version: '2.0.0', minutes: 1 },
    ])
    expect(packagedUpdater.installArgs).toEqual([[false, true]])
  })

  test('the installed version reports success and clears the record', async () => {
    writePending({
      version: '2.0.0',
      from: '1.0.0',
      launchAttempts: 1,
      started: { via: 'launch', at: now - 2 * MINUTE },
    })
    const { result, reports } = launchInstall({ currentVersion: '2.0.0' })
    expect(await result).toBe(false)
    expect(reports).toEqual([
      { outcome: 'installed', via: 'launch', from_version: '1.0.0', to_version: '2.0.0', minutes: 2 },
    ])
    expect(fs.existsSync(pendingPath())).toBe(false)
    expect(packagedUpdater.checks).toBe(0)
  })

  test('a different release on the feed is left to the launch check', async () => {
    // a newer one is a full download, which belongs in the open, with its card and Cancel
    writePending({ version: '2.0.0', from: '1.0.0', launchAttempts: 0 })
    packagedUpdater.checkImpl = offer('2.1.0')
    expect(await launchInstall().result).toBe(false)
    expect(packagedUpdater.downloads).toBe(0)
    expect(packagedUpdater.installArgs).toEqual([])
  })

  test('a feed that does not answer in time does not hold the launch', async () => {
    writePending({ version: '2.0.0', from: '1.0.0', launchAttempts: 0 })
    packagedUpdater.checkImpl = () => new Promise(() => {})
    expect(await launchInstall({ timeoutMs: 5 }).result).toBe(false)
    expect(packagedUpdater.installArgs).toEqual([])
    // the attempt is spent, so the next launch does not wait on the feed again
    expect(pending().launchAttempts).toBe(1)
  })

  test('a failed check, or a handoff that does nothing, lets the launch carry on', async () => {
    writePending({ version: '2.0.0', from: '1.0.0', launchAttempts: 0 })
    packagedUpdater.checkImpl = () => {
      throw new Error('offline')
    }
    expect(await launchInstall().result).toBe(false)

    writePending({ version: '2.0.0', from: '1.0.0', launchAttempts: 0 })
    packagedUpdater.checkImpl = offer('2.0.0')
    packagedUpdater.installImpl = () => false
    expect(await launchInstall().result).toBe(false)
    expect(pending()).toEqual({ version: '2.0.0', from: '1.0.0', launchAttempts: 1 })
  })

  test('no record, another platform, a source build or the check gate: nothing is checked', async () => {
    expect(await launchInstall().result).toBe(false)

    writePending({ version: '2.0.0', from: '1.0.0', launchAttempts: 0 })
    expect(await launchInstall({ isPackaged: false }).result).toBe(false)
    process.env.FREEBUFF_DISABLE_UPDATE_CHECK = '1'
    expect(await launchInstall().result).toBe(false)
    delete process.env.FREEBUFF_DISABLE_UPDATE_CHECK
    stubProcess('platform', 'darwin')
    expect(await launchInstall().result).toBe(false)

    expect(packagedUpdater.checks + devUpdater.checks).toBe(0)
    expect(pending().launchAttempts).toBe(0)
  })
})
