'use strict'

/**
 * How long the shell waits for one orchestrator launch, and how far the launch got.
 *
 * A launch has two waits. Until the child prints `[orchestrator-ready]` it gets 30 s from spawn:
 * a child that never says it is listening is stuck or broken, and a second clean process is the
 * best remedy there is. Once it has said so, it is listening and opening the saved projects, and
 * what is left is /healthz answering. That gets a budget of its own, because the 30 s used to run on from
 * spawn: in the week to 2026-10-26, 2,111 Windows launches (512 installs, ~1% of launches) were
 * killed as `timeout` and retried, a median 61 s each, and 343 of 502 such installs had also logged
 * engine snapshot stalls over 20 s, the kind of blocked event loop in which /healthz cannot answer.
 *
 * The orchestrator also prints `[orchestrator-phase] <step>` as each boot step finishes
 * (src/server/boot-phase.ts). The last one seen goes in `desktop.boot_failed`, so a timeout says
 * which step it was in. Only names on this list are kept: a stdout line is not ours to ship.
 */

const PHASE_PREFIX = '[orchestrator-phase] '

// BOOT_PHASES in src/server/boot-phase.ts; orchestrator-startup.test.ts holds the two equal
const BOOT_PHASES = new Set([
  'started',
  'bootstrap',
  'profile_lock',
  'auth',
  'recover_setups',
  'terminals',
  'listen',
  'projects_boot_start',
  'projects_boot_end',
])

/** Spawn to the ready line. */
const READY_LINE_BUDGET_MS = 30_000
/**
 * Spawn to the ready line for an idle restart onto a hot bundle (orchestrator-idle-restart.cjs).
 * On macOS ~half of these missed 30 s on 0.0.204 (b17.1, 2026-11-18), while launches onto the same
 * bundle did not and the shipped orchestrator started ~30 s later in the same idle state came straight
 * up. Nobody is waiting on an idle restart, so a start slowed by what the old orchestrator left behind
 * gets three times as long before the bundle is dropped.
 */
const IDLE_RESTART_READY_LINE_MS = 90_000
/** Between the old orchestrator's exit and the next one's spawn in an idle restart (main.cjs). */
const IDLE_RESTART_SETTLE_MS = 2_000

/** The ready-line budget for a start, by why it is starting. */
function readyLineBudgetMs(trigger) {
  return trigger === 'idle_restart' ? IDLE_RESTART_READY_LINE_MS : READY_LINE_BUDGET_MS
}
/** The ready line to a matching /healthz answer. */
const HEALTH_BUDGET_MS = 60_000

/** The boot step a stdout line reports finishing, or null for any other line. */
function parsePhaseLine(line) {
  if (!line.startsWith(PHASE_PREFIX)) return null
  const phase = line.slice(PHASE_PREFIX.length).trim()
  return BOOT_PHASES.has(phase) ? phase : null
}

/**
 * The deadline for one launch, armed on creation. `onExpired(stage)` runs at most once, with the
 * stage that ran out: 'ready_line' or 'health'. Expiring or `settle()` ends it for good.
 */
function createStartupDeadline({
  onExpired,
  readyLineMs = READY_LINE_BUDGET_MS,
  healthMs = HEALTH_BUDGET_MS,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
}) {
  let stage = 'ready_line'
  let readyLineSeen = false
  let lastPhase = null
  const expire = () => {
    if (stage === 'settled') return
    const ranOut = stage
    stage = 'settled'
    onExpired(ranOut)
  }
  let timer = setTimer(expire, readyLineMs)

  return {
    /** A whole stdout line from the child. */
    observe(line) {
      const phase = parsePhaseLine(line)
      if (phase) lastPhase = phase
    },
    /** The child printed a valid ready line: the spawn deadline gives way to the health one. */
    readyLine() {
      if (stage !== 'ready_line') return
      readyLineSeen = true
      clearTimer(timer)
      stage = 'health'
      timer = setTimer(expire, healthMs)
    },
    /** Startup ended, either way. */
    settle() {
      if (stage === 'settled') return
      stage = 'settled'
      clearTimer(timer)
    },
    settled: () => stage === 'settled',
    state: () => ({ readyLineSeen, lastPhase }),
  }
}

module.exports = {
  BOOT_PHASES,
  HEALTH_BUDGET_MS,
  IDLE_RESTART_READY_LINE_MS,
  IDLE_RESTART_SETTLE_MS,
  readyLineBudgetMs,
  READY_LINE_BUDGET_MS,
  createStartupDeadline,
  parsePhaseLine,
}
