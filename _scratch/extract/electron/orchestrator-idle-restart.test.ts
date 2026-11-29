import { describe, expect, test } from 'bun:test'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { createOrchestratorIdleRestart, MIN_UPTIME_MS, RETRY_MS } = require('./orchestrator-idle-restart.cjs') as {
  createOrchestratorIdleRestart: (deps: Record<string, unknown>) => {
    arm: (reason: 'installed' | 'revoked', version: string) => void
    tick: () => Promise<void>
    due: () => { reason: string; version: string } | null
    stop: () => void
  }
  MIN_UPTIME_MS: number
  RETRY_MS: number
}

type Result = { status: 'restarted' } | { status: 'skipped'; reason: string }

function harness(overrides: { enabled?: boolean; idle?: boolean; uptime?: number; results?: Result[] } = {}) {
  let clock = 1_000_000
  const state = {
    enabled: overrides.enabled ?? true,
    idle: overrides.idle ?? true,
    uptime: overrides.uptime ?? MIN_UPTIME_MS,
    results: [...(overrides.results ?? [{ status: 'restarted' } as Result])],
    restarts: 0,
    idleAsks: 0,
    reports: [] as unknown[][],
    intervals: [] as { run: () => void; ms: number; cleared: boolean }[],
  }
  const restarter = createOrchestratorIdleRestart({
    enabled: () => state.enabled,
    idle: async () => {
      state.idleAsks++
      return state.idle
    },
    uptimeMs: () => state.uptime,
    restart: async () => {
      state.restarts++
      return state.results.shift() ?? { status: 'restarted' }
    },
    report: (...args: unknown[]) => void state.reports.push(args),
    now: () => clock,
    setInterval: (run: () => void, ms: number) => {
      const handle = { run, ms, cleared: false, unref: () => {} }
      state.intervals.push(handle)
      return handle
    },
    clearInterval: (handle: { cleared: boolean }) => {
      handle.cleared = true
    },
  })
  return { restarter, state, advance: (ms: number) => void (clock += ms) }
}

describe('orchestrator idle restart', () => {
  test('applies an installed bundle at the first idle tick, once, and stops ticking', async () => {
    const { restarter, state } = harness()
    restarter.arm('installed', '0.0.203-b4.1')
    expect(state.intervals).toHaveLength(1)
    await restarter.tick()
    expect(state.restarts).toBe(1)
    expect(state.reports).toEqual([['applied_idle', '0.0.203-b4.1', 'installed']])
    expect(restarter.due()).toBeNull()
    expect(state.intervals[0].cleared).toBe(true)
    await restarter.tick()
    expect(state.restarts).toBe(1)
  })

  test('nothing to apply, or turned off, never restarts', async () => {
    const idle = harness()
    await idle.restarter.tick()
    expect(idle.state.restarts).toBe(0)
    expect(idle.state.idleAsks).toBe(0)

    const off = harness({ enabled: false })
    off.restarter.arm('installed', 'v')
    expect(off.restarter.due()).toBeNull()
    expect(off.state.intervals).toHaveLength(0)
  })

  test('waits while the app is busy, asking again each tick', async () => {
    const { restarter, state } = harness({ idle: false })
    restarter.arm('installed', 'v')
    await restarter.tick()
    await restarter.tick()
    expect(state.idleAsks).toBe(2)
    expect(state.restarts).toBe(0)
    state.idle = true
    await restarter.tick()
    expect(state.restarts).toBe(1)
  })

  test('never restarts an orchestrator younger than the minimum uptime (its trial, or a fresh launch)', async () => {
    const { restarter, state } = harness({ uptime: MIN_UPTIME_MS - 1 })
    restarter.arm('installed', 'v')
    await restarter.tick()
    expect(state.idleAsks).toBe(0)
    expect(state.restarts).toBe(0)
    state.uptime = MIN_UPTIME_MS
    await restarter.tick()
    expect(state.restarts).toBe(1)
  })

  test('a busy answer keeps it armed and retries only after RETRY_MS', async () => {
    const { restarter, state, advance } = harness({ results: [{ status: 'skipped', reason: 'busy' }] })
    restarter.arm('installed', 'v')
    await restarter.tick()
    expect(state.restarts).toBe(1)
    expect(restarter.due()).toEqual({ reason: 'installed', version: 'v' })
    expect(state.reports).toEqual([])
    await restarter.tick()
    expect(state.restarts).toBe(1)
    advance(RETRY_MS)
    await restarter.tick()
    expect(state.restarts).toBe(2)
    expect(state.reports).toEqual([['applied_idle', 'v', 'installed']])
  })

  test('an orchestrator without the route is left alone: reported, disarmed, applied at the next launch', async () => {
    const { restarter, state } = harness({ results: [{ status: 'skipped', reason: 'route_missing' }] })
    restarter.arm('installed', 'v')
    await restarter.tick()
    expect(state.reports).toEqual([['skipped', 'v', 'route_missing']])
    expect(restarter.due()).toBeNull()
    expect(state.intervals[0].cleared).toBe(true)
  })

  test('a revoked running bundle restarts onto the shipped orchestrator the same way', async () => {
    const { restarter, state } = harness()
    restarter.arm('revoked', '0.0.203-b4.1')
    await restarter.tick()
    expect(state.reports).toEqual([['applied_idle', '0.0.203-b4.1', 'revoked']])
  })

  test('a newer install while armed replaces what is due, with one timer', async () => {
    const { restarter, state } = harness({ idle: false })
    restarter.arm('installed', 'v1')
    restarter.arm('installed', 'v2')
    expect(state.intervals).toHaveLength(1)
    expect(restarter.due()).toEqual({ reason: 'installed', version: 'v2' })
    state.idle = true
    await restarter.tick()
    expect(state.reports).toEqual([['applied_idle', 'v2', 'installed']])
  })

  test('overlapping ticks restart once', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    let restarts = 0
    const slow = createOrchestratorIdleRestart({
      enabled: () => true,
      idle: async () => {
        await gate
        return true
      },
      uptimeMs: () => MIN_UPTIME_MS,
      restart: async () => {
        restarts++
        return { status: 'restarted' }
      },
      report: () => {},
      setInterval: () => ({ unref: () => {} }),
      clearInterval: () => {},
    })
    slow.arm('installed', 'v')
    const first = slow.tick()
    const second = slow.tick()
    release()
    await Promise.all([first, second])
    expect(restarts).toBe(1)
  })
})
