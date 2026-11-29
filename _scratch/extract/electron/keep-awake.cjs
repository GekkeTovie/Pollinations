'use strict'

// While an agent works on this computer, the computer must not idle-sleep under it. A turn running
// here (a Claude Code or Codex CLI, or a tool call Cloud sent this folder) stops when macOS
// idle-sleeps: the other devices watching the chat see it stall, Cloud parks it until this
// computer wakes, and a long enough sleep expires its device session and fails it.
//
// `prevent-app-suspension` holds an IOKit PreventUserIdleSystemSleep assertion on macOS
// (SetThreadExecutionState(ES_SYSTEM_REQUIRED) on Windows): no permission, entitlement or
// notification, and the display still sleeps on its own schedule. It never overrides a sleep the
// user asks for (Apple menu, a closed lid without an external display) or a critical battery.
// It is held only while the broker reports agent work (`working` on the native activity route),
// never for open terminals or a dev server left running, so an idle app lets the computer sleep.

const POLL_MS = 30_000

/**
 * @param {{
 *   powerSaveBlocker: { start(type: string): number, stop(id: number): void, isStarted(id: number): boolean },
 *   working: () => Promise<boolean>,
 *   report?: (outcome: 'started' | 'ready', heldMs?: number) => void,
 *   intervalMs?: number,
 *   now?: () => number,
 * }} deps
 */
function createKeepAwake({ powerSaveBlocker, working, report = () => {}, intervalMs = POLL_MS, now = Date.now }) {
  let blocker = null
  let heldSince = 0
  let timer = null
  let checking = null

  function hold(on) {
    if (on && blocker === null) {
      blocker = powerSaveBlocker.start('prevent-app-suspension')
      heldSince = now()
      try { report('started') } catch { /* Diagnostics cannot change the hold. */ }
    } else if (!on && blocker !== null) {
      if (powerSaveBlocker.isStarted(blocker)) powerSaveBlocker.stop(blocker)
      blocker = null
      try { report('ready', now() - heldSince) } catch { /* Diagnostics cannot change the hold. */ }
    }
  }

  /** One broker read. Any failure releases the hold: an unknown state must never keep a computer awake. */
  function check() {
    checking ??= Promise.resolve()
      .then(() => working())
      .then((value) => hold(value === true), () => hold(false))
      .finally(() => { checking = null })
    return checking
  }

  return {
    start() {
      if (timer) return
      timer = setInterval(() => void check(), intervalMs)
      timer.unref?.()
      void check()
    },
    stop() {
      if (timer) clearInterval(timer)
      timer = null
      hold(false)
    },
    check,
    holding: () => blocker !== null,
  }
}

module.exports = { createKeepAwake, POLL_MS }
