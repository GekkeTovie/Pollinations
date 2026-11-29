import { expect, test } from 'bun:test'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'

const require_ = createRequire(import.meta.url)
const { createBootTelemetry } = require_('./boot-telemetry.cjs') as {
  createBootTelemetry: (launch: Record<string, unknown>) => {
    started: () => void
    failed: (error?: unknown) => Promise<unknown>
  }
}
const { realStatePath } = require_('./desktop-profile.cjs') as { realStatePath: () => string }

const RESOURCES = path.resolve('resources')
const RUNTIME = path.join(RESOURCES, 'bun', process.platform === 'win32' ? 'bun.exe' : 'bun')

/** A launch on a machine holding only `files` (and `state` as its state file); its rows land in `rows`. */
function launch({
  files = [RUNTIME],
  state = null as string | null,
  isPackaged = true,
  statePath = realStatePath(),
  bootCompleted = () => false,
} = {}) {
  const rows: any[] = []
  const telemetry = createBootTelemetry({
    isPackaged,
    statePath,
    version: '0.0.180',
    resourcesPath: RESOURCES,
    bootCompleted,
    ship: async (row: unknown) => rows.push(row),
    fsImpl: {
      existsSync: (p: string) => files.includes(p) || (p === statePath && state !== null),
      readFileSync: (p: string) => {
        if (p === statePath && state !== null) return state
        throw new Error('ENOENT')
      },
    },
  })
  return { telemetry, rows }
}

const machine = {
  surface: 'desktop',
  version: '0.0.180',
  platform: process.platform,
  arch: process.arch,
  os_release: os.release(),
  time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
}

test('a new install reports its first launch once, as boot begins; an existing one does not', () => {
  const fresh = launch()
  fresh.telemetry.started()
  fresh.telemetry.started()
  expect(fresh.rows).toEqual([{ level: 'info', event: 'desktop.first_launch', data: machine }])

  const existing = launch({ state: '{}' })
  existing.telemetry.started()
  expect(existing.rows).toEqual([])
})

/** A first launch whose n-th send settles as `arrives(n)` says. */
function firstLaunch(arrives: (n: number) => unknown, retryDelaysMs: number[]) {
  const sends: { event: string; options?: unknown }[] = []
  const telemetry = createBootTelemetry({
    isPackaged: true,
    statePath: realStatePath(),
    version: '0.0.180',
    resourcesPath: RESOURCES,
    bootCompleted: () => false,
    retryDelaysMs,
    ship: async (row: { event: string }, options?: unknown) => {
      sends.push({ event: row.event, options })
      return arrives(sends.length)
    },
    fsImpl: { existsSync: () => false, readFileSync: () => { throw new Error('ENOENT') } },
  })
  return { telemetry, sends }
}

test('a first-launch row gets 30 s a try, and only a try that fails is sent again, until one arrives', async () => {
  const { telemetry, sends } = firstLaunch((n) => n === 3, [0, 0, 0])
  telemetry.started()
  await new Promise((resolve) => setTimeout(resolve, 20))
  // the first try too: at 4 s, a slow answer to a row that did arrive was taken for a failure and resent
  const send = { event: 'desktop.first_launch', options: { timeoutMs: 30_000 } }
  expect(sends).toEqual([send, send, send])
})

test('a failed launch waits for its own row only, never for a first-launch send still out', async () => {
  const { telemetry, sends } = firstLaunch((n) => (n === 1 ? new Promise(() => {}) : true), [60_000])
  telemetry.started()
  await telemetry.failed(new Error('boom'))
  expect(sends.map((s) => s.event)).toEqual(['desktop.first_launch', 'desktop.boot_failed'])
}, 1_000)

test('a runtime gone after install reports the quarantine signature, after the first-launch row', async () => {
  const { telemetry, rows } = launch({ files: [] })
  telemetry.started()
  await telemetry.failed({ orchestratorFailure: { kind: 'spawn', errorCode: 'ENOENT', platform: 'win32' } })
  expect(rows[1]).toEqual({
    level: 'error',
    event: 'desktop.boot_failed',
    client_session_id: null,
    data: {
      ...machine,
      cause: 'spawn_failed',
      error_code: 'ENOENT',
      exit_code: null,
      exit_signal: null,
      runtime_present: false,
      first_run: true,
      boot_ms: expect.any(Number),
    },
  })
})

test('a spawn failure says which file it could not find, as yes/no answers only', async () => {
  const { telemetry, rows } = launch({ files: [] })
  telemetry.started()
  await telemetry.failed({
    orchestratorFailure: {
      kind: 'spawn',
      errorCode: 'ENOENT',
      platform: 'win32',
      spawnCheck: { cwdPresent: false, runtimePresent: true, missingIsRuntime: false },
    },
  })
  expect(rows[1]!.data).toMatchObject({
    error_code: 'ENOENT',
    spawn_cwd_present: false,
    spawn_runtime_present: true,
    spawn_missing_is_runtime: false,
  })
  expect(JSON.stringify(rows[1])).not.toMatch(/[\\/]/)
})

test('a failure carries codes and the install id, never the paths or messages its diagnostic holds', async () => {
  const { telemetry, rows } = launch({ state: '{"analyticsId":"anon_1"}' })
  telemetry.started()
  await telemetry.failed({
    orchestratorFailure: {
      kind: 'exit',
      code: 1,
      platform: 'win32',
      bunPath: 'C:\\Users\\me\\AppData\\Local\\Programs\\Freebuff\\resources\\bun\\bun.exe',
      stderrTail: 'Error: EPERM: operation not permitted, open "C:\\Users\\me\\.config\\freebuff-desktop\\state.json"',
      errorMessage: 'something under /home/me/',
    },
  })
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({ client_session_id: 'anon_1', data: { cause: 'exit', exit_code: 1, first_run: false } })
  expect(JSON.stringify(rows)).not.toMatch(/[A-Za-z]:\\|\/Users\/|\/home\/|EPERM/)
})

test('a child that ran reports how far it got: the ready line, its output and its last boot step', async () => {
  const { telemetry, rows } = launch({ state: '{}' })
  telemetry.started()
  await telemetry.failed({
    orchestratorFailure: {
      kind: 'timeout',
      platform: 'win32',
      readyLineSeen: true,
      lastPhase: 'projects_boot_start',
      childOutput: { stdout: 412, stderr: 96 },
      stderrTail: 'something under C:\\Users\\me\\',
    },
  })
  expect(rows[0]!.data).toMatchObject({
    cause: 'timeout',
    ready_line_seen: true,
    last_phase: 'projects_boot_start',
    child_stdout_bytes: 412,
    child_stderr_bytes: 96,
  })
  expect(JSON.stringify(rows)).not.toMatch(/Users/)

  // a child that never got as far as a phase line, and one whose fields are missing altogether
  const silent = launch({ state: '{}' })
  silent.telemetry.started()
  await silent.telemetry.failed({ orchestratorFailure: { kind: 'exit', code: 1, platform: 'win32' } })
  expect(silent.rows[0]!.data).toMatchObject({
    ready_line_seen: false,
    last_phase: null,
    child_stdout_bytes: null,
    child_stderr_bytes: null,
  })
})

test('once per launch, and only between boot beginning and completing', async () => {
  const { telemetry, rows } = launch({ state: '{}' })
  await telemetry.failed() // a second instance quitting: it handed off and never booted
  telemetry.started()
  await telemetry.failed({ orchestratorFailure: { kind: 'timeout', platform: 'win32' } })
  await telemetry.failed() // the quit that follows the failure dialog
  expect(rows.map((row) => row.data.cause)).toEqual(['timeout'])

  const up = launch({ state: '{}', bootCompleted: () => true })
  up.telemetry.started()
  await up.telemetry.failed() // an ordinary quit once the app is up
  await up.telemetry.failed(new Error('a later re-boot failed'))
  expect(up.rows).toEqual([])
})

test('only a real install reports: never a source build or a packaged run on a throwaway profile', async () => {
  for (const options of [{ isPackaged: false }, { statePath: path.join(os.tmpdir(), 'e2e', 'state.json') }]) {
    const { telemetry, rows } = launch(options)
    telemetry.started()
    await telemetry.failed()
    expect(rows).toEqual([])
  }
})

test.each([
  [{ orchestratorFailure: { kind: 'exit', code: 75, platform: 'win32' } }, 'profile_busy', 'warn', null],
  [
    { orchestratorFailure: { kind: 'exit', code: 3, platform: 'win32', stderrTail: 'panic(main thread): Segmentation fault at address 0x0\n' } },
    'bun_crash',
    'error',
    null,
  ],
  [{ orchestratorFailure: { kind: 'exit', code: 3221225794, platform: 'win32' } }, 'os_crash', 'error', null],
  [{ orchestratorFailure: { kind: 'exit', code: -1, platform: 'win32' } }, 'os_kill', 'error', null],
  [{ orchestratorFailure: { kind: 'spawn', errorCode: 'EPERM', platform: 'win32' } }, 'spawn_failed', 'error', 'EPERM'],
  [{ orchestratorFailure: { kind: 'timeout', platform: 'win32' } }, 'timeout', 'error', null],
  [{ orchestratorFailure: { kind: 'cleanup', platform: 'win32' } }, 'cleanup', 'error', null],
  [{ orchestratorFailure: { kind: 'exit', code: 1, platform: 'darwin' } }, 'exit', 'error', null],
  [Object.assign(new Error('load failed'), { code: 'ERR_CONNECTION_REFUSED' }), 'shell_error', 'error', 'ERR_CONNECTION_REFUSED'],
  [undefined, 'quit', 'warn', null],
])('%o ends the launch as %s (%s)', async (error, cause, level, errorCode) => {
  const { telemetry, rows } = launch({ state: '{}' })
  telemetry.started()
  await telemetry.failed(error)
  expect(rows[0]).toMatchObject({ level, data: { cause, error_code: errorCode } })
})
