'use strict'

/**
 * The Desktop install-funnel rows only the shell can send, because the orchestrator, which sends
 * every other Desktop event, is what may never start (docs/logging.md, "Freebuff Desktop install
 * funnel"):
 *
 *  - `desktop.first_launch`: the shell started with no Desktop state yet (a new install, or a retry
 *    of one that never came up), sent before the runtime is spawned, so it counts the installs whose
 *    shell ran even when the runtime never did.
 *  - `desktop.boot_failed`: this launch ended before the app came up, and how. Security software
 *    shows up as a runtime that is gone (spawn ENOENT), refused (EPERM/EACCES), killed, or so slow
 *    the person quit.
 *
 * Anonymous /api/logs rows, as orchestrator-crash-telemetry.cjs sends: codes and counts, never a path
 * or a message. Only a packaged app on the installed profile sends them: packaged e2e and smoke runs
 * use throwaway profiles, and each would otherwise count as a new user's first launch.
 */

const fs = require('node:fs')
const os = require('node:os')
const { bunRuntimeCandidates } = require('./bun-runtime.cjs')
const { realStatePath } = require('./desktop-profile.cjs')
const { describeFailure } = require('./orchestrator-failure.cjs')
const { readAnalyticsId } = require('./orchestrator-crash-telemetry.cjs')

// A new install's first start is the slowest the machine will ever be: antivirus scans the new
// binaries while the shell blocks creating its window and probing Bun, and a send that cannot
// leave until then ran out its 4 s first (about one Windows first-launch row in eight was lost).
// So each try gets 30 s, which a slow but successful answer fits in, and only a try that fails is
// sent again later, rather than a slow answer being taken for a failure and recorded twice.
const FIRST_LAUNCH_RETRIES_MS = [10_000, 60_000]
const FIRST_LAUNCH_TIMEOUT_MS = 30_000

/** Once `first` has failed, sends again after each delay in turn until one gets through. */
async function retryUnlessSent(first, send, delays) {
  if (await first) return
  for (const ms of delays) {
    await new Promise((resolve) => setTimeout(resolve, ms).unref?.())
    if (await send()) return
  }
}

/**
 * Make it at startup, before anything can create the state file: whether this is a first run is read
 * then. `bootCompleted` says whether the app has come up; a failure after that is not a failed boot.
 * `ship` posts one row (main.cjs sends them over Chromium's network stack).
 */
function createBootTelemetry({
  isPackaged,
  statePath,
  version,
  resourcesPath,
  bootCompleted,
  ship,
  fsImpl = fs,
  retryDelaysMs = FIRST_LAUNCH_RETRIES_MS,
}) {
  const enabled = isPackaged && statePath === realStatePath()
  const firstRun = !fsImpl.existsSync(statePath)
  let startedAt = 0
  let failureReport = null

  const launchFields = () => ({
    surface: 'desktop',
    version,
    platform: process.platform,
    arch: process.arch,
    os_release: os.release(), // Windows' build, which tells 10 from 11
    // the zone the website's download click reports as $timezone, so every step splits by region alike
    time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  })

  const failedRow = (error) => {
    const diagnostic = error?.orchestratorFailure
    const cause = diagnostic ? describeFailure(diagnostic).cause : error ? 'shell_error' : 'quit'
    const runtime = bunRuntimeCandidates(resourcesPath, process.platform, fsImpl.existsSync)
    return {
      level: cause === 'quit' || cause === 'profile_busy' ? 'warn' : 'error',
      event: 'desktop.boot_failed',
      client_session_id: readAnalyticsId(statePath, fsImpl),
      data: {
        ...launchFields(),
        cause,
        // the errno a spawn failed with (ENOENT, EPERM, EACCES), or a shell error's own code
        error_code: diagnostic?.errorCode ?? error?.code ?? null,
        exit_code: diagnostic?.code ?? null,
        exit_signal: diagnostic?.signal ?? null,
        // false on an install is the quarantine signature
        runtime_present: Boolean(runtime.standard || runtime.baseline),
        // At the moment a spawn failed, not at report time: which of the two files it needs
        // was missing (main.cjs `spawnCheck`). Yes/no only, never the paths.
        ...(diagnostic?.spawnCheck
          ? {
              spawn_cwd_present: diagnostic.spawnCheck.cwdPresent === true,
              spawn_runtime_present: diagnostic.spawnCheck.runtimePresent === true,
              spawn_missing_is_runtime: diagnostic.spawnCheck.missingIsRuntime === true,
            }
          : {}),
        // How far a child that did run got (main.cjs `failure`, orchestrator-startup.cjs): whether
        // it printed the ready line, how much it wrote, and the last boot step it reported
        // finishing. Counts and fixed step names only. A spawn that failed never ran.
        ...(diagnostic && diagnostic.kind !== 'spawn'
          ? {
              ready_line_seen: diagnostic.readyLineSeen === true,
              last_phase: typeof diagnostic.lastPhase === 'string' ? diagnostic.lastPhase : null,
              child_stdout_bytes: diagnostic.childOutput?.stdout ?? null,
              child_stderr_bytes: diagnostic.childOutput?.stderr ?? null,
            }
          : {}),
        first_run: firstRun,
        boot_ms: Date.now() - startedAt,
      },
    }
  }

  return {
    /** Boot began. A new install's first launch is reported now, before the runtime it may never get to start. */
    started() {
      if (startedAt) return
      startedAt = Date.now()
      if (!enabled || !firstRun) return
      const row = { level: 'info', event: 'desktop.first_launch', data: launchFields() }
      const send = () => ship(row, { timeoutMs: FIRST_LAUNCH_TIMEOUT_MS })
      void retryUnlessSent(send(), send, retryDelaysMs)
    },

    /**
     * The launch is ending: `error` is what boot() caught, nothing when the person quit. Reported
     * once, and only between boot beginning and completing. Await it before any dialog, which stalls
     * this process's network. It waits for this row alone (at most ship()'s 4 s), never for a
     * first-launch send still out, which may take its full 30 s.
     */
    failed(error) {
      if (enabled && startedAt && !bootCompleted()) failureReport ??= ship(failedRow(error))
      return Promise.resolve(failureReport)
    },
  }
}

module.exports = { createBootTelemetry }
