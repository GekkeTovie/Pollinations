'use strict'

/**
 * Applying a hot bundle without quitting the app (docs/desktop/hot-bundles.md, "Applying a bundle").
 *
 * The orchestrator runs the bundle it was started on, and a new one only starts at an orchestrator
 * start. Main starts one at launch and after a crash; this adds a third: once a bundle check has
 * installed a new bundle, or revoked the one running, and the app has been idle a while, main asks
 * the orchestrator to stop (POST /api/app/restart) and starts the newest on the same port. Electron
 * and every window stay up; the renderer's event stream and the hosted workspace's requests find
 * the new orchestrator on the same port.
 *
 * Idle is the updater's rule for restarting the whole app into a downloaded update
 * (`idleForRestart` in updater.cjs): no work, no keyboard or mouse input for a minute, and the
 * broker's word. The orchestrator checks once more and answers 409 if work started since.
 *
 * An orchestrator without the route (one shipped before it, or an older bundle) answers 404 and is
 * left alone: its install applies at the next launch, as before. That keeps this off the shell
 * contract, so ORCHESTRATOR_SHELL_ABI does not change.
 *
 * Pure, with every effect passed in, so the decisions are testable without Electron.
 */

/** A minute between attempts: long enough not to hammer a busy orchestrator. */
const RETRY_MS = 60_000
/** How often an armed restart looks for idle. */
const TICK_MS = 30_000
/** Never restart an orchestrator younger than this: its bundle trial (60 s) is over, and a
 *  launch's own feed check cannot restart the app the user just opened. */
const MIN_UPTIME_MS = 2 * 60_000

/**
 * @param {{
 *   enabled: () => boolean,
 *   idle: () => Promise<boolean>,
 *   uptimeMs: () => number,
 *   restart: () => Promise<{ status: 'restarted' } | { status: 'skipped', reason: string }>,
 *   report: (outcome: 'applied_idle' | 'skipped', version: string, reason?: string) => void,
 *   now?: () => number,
 *   setInterval?: typeof setInterval,
 *   clearInterval?: typeof clearInterval,
 *   tickMs?: number,
 *   retryMs?: number,
 *   minUptimeMs?: number,
 * }} deps
 */
function createOrchestratorIdleRestart({
  enabled,
  idle,
  uptimeMs,
  restart,
  report,
  now = Date.now,
  setInterval: every = setInterval,
  clearInterval: cancel = clearInterval,
  tickMs = TICK_MS,
  retryMs = RETRY_MS,
  minUptimeMs = MIN_UPTIME_MS,
}) {
  /** what the restart would apply: { reason: 'installed' | 'revoked', version } */
  let due = null
  let timer = null
  let running = false
  let lastAttemptAt = Number.NEGATIVE_INFINITY

  function stop() {
    if (timer) cancel(timer)
    timer = null
  }

  function settle() {
    due = null
    stop()
  }

  /** A check installed `version`, or revoked the running `version`. The latest reason wins. */
  function arm(reason, version) {
    if (!enabled()) return
    due = { reason, version }
    if (!timer) {
      timer = every(() => void tick(), tickMs)
      timer?.unref?.()
    }
  }

  async function tick() {
    if (!due || running) return
    if (uptimeMs() < minUptimeMs) return
    if (now() - lastAttemptAt < retryMs) return
    running = true
    try {
      if (!(await idle())) return
      const pending = due
      lastAttemptAt = now()
      const result = await restart()
      if (result.status === 'restarted') {
        report('applied_idle', pending.version, pending.reason)
        settle()
      } else if (result.reason === 'busy') {
        // work started since main looked: stay armed and try again after RETRY_MS
      } else {
        // no route (an orchestrator from before it), or no orderly answer: this one applies at the
        // next launch, as every bundle did before
        report('skipped', pending.version, result.reason)
        settle()
      }
    } finally {
      running = false
    }
  }

  return {
    arm,
    tick,
    /** what is armed, for diagnostics and tests */
    due: () => due,
    stop,
  }
}

module.exports = {
  createOrchestratorIdleRestart,
  MIN_UPTIME_MS,
  RETRY_MS,
  TICK_MS,
}
