import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

import { BOOT_PHASES as SERVER_BOOT_PHASES, BOOT_PHASE_PREFIX, bootPhase } from '../src/server/boot-phase'

const require_ = createRequire(import.meta.url)
const {
  BOOT_PHASES,
  HEALTH_BUDGET_MS,
  IDLE_RESTART_READY_LINE_MS,
  IDLE_RESTART_SETTLE_MS,
  READY_LINE_BUDGET_MS,
  createStartupDeadline,
  parsePhaseLine,
  readyLineBudgetMs,
} =
  require_('./orchestrator-startup.cjs') as {
    BOOT_PHASES: Set<string>
    HEALTH_BUDGET_MS: number
    IDLE_RESTART_READY_LINE_MS: number
    IDLE_RESTART_SETTLE_MS: number
    READY_LINE_BUDGET_MS: number
    readyLineBudgetMs: (trigger: string) => number
    parsePhaseLine: (line: string) => string | null
    createStartupDeadline: (options: Record<string, unknown>) => {
      observe: (line: string) => void
      readyLine: () => void
      settle: () => void
      settled: () => boolean
      state: () => { readyLineSeen: boolean; lastPhase: string | null }
    }
  }

/** A clock that only moves when told, so each deadline is pinned to the millisecond. */
function fakeClock() {
  let now = 0
  let nextId = 1
  const timers = new Map<number, { at: number; run: () => void }>()
  return {
    setTimer: (run: () => void, ms: number) => {
      const id = nextId++
      timers.set(id, { at: now + ms, run })
      return id
    },
    clearTimer: (id: number) => void timers.delete(id),
    advance(ms: number) {
      now += ms
      for (const [id, timer] of [...timers]) {
        if (timer.at > now) continue
        timers.delete(id)
        timer.run()
      }
    },
    pending: () => timers.size,
  }
}

function launch() {
  const clock = fakeClock()
  const expired: string[] = []
  const deadline = createStartupDeadline({
    onExpired: (stage: string) => expired.push(stage),
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  })
  return { clock, expired, deadline }
}

test('a child that never prints the ready line is stopped 30 s after spawn', () => {
  const { clock, expired, deadline } = launch()
  clock.advance(READY_LINE_BUDGET_MS - 1)
  expect(expired).toEqual([])
  clock.advance(1)
  expect(expired).toEqual(['ready_line'])
  expect(deadline.settled()).toBe(true)
  expect(deadline.state().readyLineSeen).toBe(false)
})

test('the ready line replaces the spawn deadline with the health one, however late it came', () => {
  const { clock, expired, deadline } = launch()
  clock.advance(29_000)
  deadline.readyLine()
  // past the old 30 s-from-spawn kill: a launch that is progressing is not killed and retried
  clock.advance(HEALTH_BUDGET_MS - 1)
  expect(expired).toEqual([])
  expect(deadline.settled()).toBe(false)
  clock.advance(1)
  expect(expired).toEqual(['health'])
  expect(deadline.state().readyLineSeen).toBe(true)
  // at most once, and nothing left armed
  deadline.readyLine()
  clock.advance(10 * HEALTH_BUDGET_MS)
  expect(expired).toEqual(['health'])
  expect(clock.pending()).toBe(0)
})

test('settling disarms it for good, and a second ready line changes nothing', () => {
  const { clock, expired, deadline } = launch()
  deadline.readyLine()
  deadline.readyLine()
  expect(clock.pending()).toBe(1)
  deadline.settle()
  expect(clock.pending()).toBe(0)
  clock.advance(10 * HEALTH_BUDGET_MS)
  expect(expired).toEqual([])

  // a ready line after the spawn deadline ran out does not revive the launch
  const late = launch()
  late.clock.advance(READY_LINE_BUDGET_MS)
  late.deadline.readyLine()
  expect(late.deadline.state().readyLineSeen).toBe(false)
  expect(late.clock.pending()).toBe(0)
})

test('tracks the last boot step reported, and keeps no other line', () => {
  const { deadline } = launch()
  expect(deadline.state()).toEqual({ readyLineSeen: false, lastPhase: null })
  deadline.observe('[orchestrator-phase] started')
  deadline.observe('[orchestrator-phase] profile_lock')
  // not ours to ship: an unknown step, a path, any other output
  deadline.observe('[orchestrator-phase] C:\\Users\\me\\secret-project')
  deadline.observe('[git] not on PATH; using /home/me/bin/git')
  deadline.observe('[orchestrator-phase]')
  expect(deadline.state().lastPhase).toBe('profile_lock')
  deadline.observe('[orchestrator-phase] listen')
  expect(deadline.state().lastPhase).toBe('listen')
})

test('reads exactly the phase lines the orchestrator prints', () => {
  // the two sides spell the list separately (the shell runs Node and cannot import the server)
  expect([...BOOT_PHASES]).toEqual([...SERVER_BOOT_PHASES])
  for (const phase of SERVER_BOOT_PHASES) {
    const lines: string[] = []
    bootPhase(phase, (line) => lines.push(line))
    expect(lines).toEqual([`${BOOT_PHASE_PREFIX}${phase}`])
    expect(parsePhaseLine(lines[0]!)).toBe(phase)
  }
  expect(parsePhaseLine('[orchestrator-ready] {"launchId":"x","pid":1,"port":2}')).toBeNull()
})

test('the orchestrator reports every boot step it names', () => {
  const main = readFileSync(path.join(import.meta.dir, '..', 'src', 'server', 'main.ts'), 'utf8')
  const emitted = [...main.matchAll(/\bbootPhase\('([a-z_]+)'\)/g)].map((match) => match[1])
  expect(new Set(emitted)).toEqual(new Set(SERVER_BOOT_PHASES))
  expect(emitted).toHaveLength(SERVER_BOOT_PHASES.length)
})

test('an idle restart onto a hot bundle gets 90 s to its ready line; every other start keeps 30 s', () => {
  expect(IDLE_RESTART_READY_LINE_MS).toBe(90_000)
  // the pause before the next spawn is small next to the budget it eats into
  expect(IDLE_RESTART_SETTLE_MS).toBeGreaterThan(0)
  expect(IDLE_RESTART_SETTLE_MS).toBeLessThan(READY_LINE_BUDGET_MS / 10)
  expect(readyLineBudgetMs('idle_restart')).toBe(IDLE_RESTART_READY_LINE_MS)
  for (const trigger of ['launch', 'crash_restart', 'anything else']) expect(readyLineBudgetMs(trigger)).toBe(READY_LINE_BUDGET_MS)

  // the deadline honours the longer budget: past 30 s it still waits, at 90 s it expires
  const clock = fakeClock()
  const expired: string[] = []
  const deadline = createStartupDeadline({
    onExpired: (stage: string) => expired.push(stage),
    readyLineMs: readyLineBudgetMs('idle_restart'),
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  })
  deadline.observe('[orchestrator-phase] auth')
  clock.advance(READY_LINE_BUDGET_MS)
  expect(expired).toEqual([])
  clock.advance(IDLE_RESTART_READY_LINE_MS - READY_LINE_BUDGET_MS)
  expect(expired).toEqual(['ready_line'])
  // what a bundle drop now reports: the phase it stalled after
  expect(deadline.state()).toEqual({ readyLineSeen: false, lastPhase: 'auth' })
})
