/**
 * What the user reads when the orchestrator does not come up.
 *
 * Extracted from main.cjs because one of these outcomes is not a crash and must not read like one.
 * When another orchestrator already owns the state profile, the old dialog showed the raw stderr
 * tail — a minified stack trace ending in `throw new OrchestratorAlreadyRunningError(path23)` —
 * under the heading "failed to start or stopped unexpectedly", with Show Log and Quit as the only
 * ways out. Nothing in that tells someone what happened or what to do about it, and the one person
 * who reported it worked the answer out themselves and posted it in Discord.
 */

// The orchestrator exits with this instead of throwing when the profile is already owned; see
// PROFILE_BUSY_EXIT in src/server/main.ts, which must stay in step with it. (Both sides of this
// boundary spell their shared constants out separately — the `[orchestrator-ready]` prefix and the
// FREEBUFF_* env names do the same — because the shell runs Node and cannot import the server's TS.)
// 75 is sysexits' EX_TEMPFAIL: nothing is broken, something else is holding what we wanted.
const PROFILE_BUSY_EXIT = 75

const { summarizeBunCrash } = require('./bun-crash-report.cjs')

// The Windows x64 installer built against Bun's baseline (pre-AVX2) binary. It exists for CPUs the
// standard binary cannot run on at all, but it is also a differently-compiled runtime: several of
// the "Internal assertion failure" panics Bun 1.3.x has shown on Windows live in CPU-dispatched
// code paths, so when the standard runtime dies before the app is even up, this is the one thing
// a user can try that does not involve waiting for a fix. Same URL updater.cjs hands out for
// manual downloads of that flavor.
const COMPATIBILITY_BUILD_URL = 'https://freebuff.com/api/desktop/download/windows-baseline'

// Where a person goes to end a stray process, by platform. Naming the actual application beats
// "your task manager" — the whole point is that the reader should not have to translate anything.
const PROCESS_MONITORS = { win32: 'Task Manager', darwin: 'Activity Monitor' }

// Windows NTSTATUS codes an unhandled exception ends a process with, as Node reports them on
// `close`: the raw unsigned value (0xC0000005 = 3221225477), or the signed reading some shells
// show. A process killed this way prints NOTHING — no Bun crash report, no stack, no message —
// so the exit status is the only evidence that exists, and `bun-runtime.cjs` already reads one of
// these (STATUS_ILLEGAL_INSTRUCTION) for exactly that reason. The names are the ones a Windows
// event log or a search engine uses; the hex goes in the dialog so a reader can look it up.
const WINDOWS_EXCEPTIONS = new Map([
  [0xc0000005, 'STATUS_ACCESS_VIOLATION'],
  [0xc0000017, 'STATUS_NO_MEMORY'],
  [0xc0000094, 'STATUS_INTEGER_DIVIDE_BY_ZERO'],
  [0xc00000fd, 'STATUS_STACK_OVERFLOW'],
  [0xc0000142, 'STATUS_DLL_INIT_FAILED'],
  [0xc000001d, 'STATUS_ILLEGAL_INSTRUCTION'],
  [0xc0000374, 'STATUS_HEAP_CORRUPTION'],
  [0xc0000409, 'STATUS_STACK_BUFFER_OVERRUN'],
  // The loader, not the program: a resources/ install that is missing or mismatched never reaches
  // its entry point. It was the single commonest unnamed status in the first day of these reports.
  [0xc0000139, 'STATUS_ENTRYPOINT_NOT_FOUND'],
])

// The band a Microsoft-defined NTSTATUS failure lives in. The top two bits are the severity
// (0b11 = error) and the two below them are the customer and reserved bits, which Windows' own
// statuses leave clear — so every exception in the table above, and every other status a reader
// could look up in an event log, is 0xC_______. Nothing in this app exits with a status in that
// band on purpose, so the band is the test and the table is only for naming what it found.
//
// The upper bound is the point. Accepting everything up to 0xFFFFFFFF read an exit code of -1 —
// the same value unsigned — as a status, and -1 is not one: see KILLED_EXIT.
const NTSTATUS_ERROR_MIN = 0xc0000000
const NTSTATUS_ERROR_MAX = 0xcfffffff

// STATUS_CONTROL_C_EXIT. It carries the same severity bits as the exceptions above and is not a
// crash at all: it is how a console process ends when someone presses Ctrl-C, which is how the
// orchestrator ends in local development every day.
const CONTROL_C_EXIT = 0xc000013a

// An exit code of -1, which is 0xFFFFFFFF read unsigned and no NTSTATUS at all. On Windows the
// exit code of a terminated process is whatever its killer passed to TerminateProcess, and -1 is
// what .NET's Process.Kill passes — PowerShell's Stop-Process, endpoint-security and antivirus
// agents, and most process-killing tooling. So this status means the opposite of a fault: nothing
// in the runtime went wrong, something outside it ended the process.
const KILLED_EXIT = 0xffffffff

// The POSIX half. Only hardware faults: SIGABRT is how Bun's own abort() ends (which prints a
// report and takes the branch above), and SIGTERM/SIGKILL are someone deliberately ending the
// process, so neither belongs here.
const FATAL_SIGNALS = new Set(['SIGSEGV', 'SIGBUS', 'SIGILL', 'SIGFPE'])

// What a failed spawn's errno means for THIS app. `spawn … ENOENT` is an accurate message and not
// an instruction, and these three are the whole set a launch can fail with: the file is not there,
// it is there and cannot be executed, or something refused to let us execute it.
const SPAWN_ERROR_HINTS = new Map([
  [
    'ENOENT',
    'The runtime Freebuff tried to run is not at that path. An interrupted or partly-extracted ' +
      'install is the usual cause, so re-downloading Freebuff is the fix.',
  ],
  [
    'EACCES',
    'The runtime is there but could not be executed. On Linux that is usually a filesystem ' +
      'mounted "noexec" or an install that lost its executable bit — try running Freebuff from ' +
      'a directory under your home folder.',
  ],
  [
    'EPERM',
    'The system refused to let Freebuff start its runtime. Security software or an execution ' +
      'policy is the usual cause: allow Freebuff, then open it again.',
  ],
])

function describeProfileBusy(platform) {
  const monitor = PROCESS_MONITORS[platform] ?? 'your system monitor'
  return {
    // Nothing failed, so neither the title bar nor the icon may say it did. A window titled
    // "Freebuff failed to start" over the words "Freebuff is already open" just contradicts itself.
    title: 'Freebuff',
    type: 'info',
    message: 'Freebuff is already open',
    detail:
      'Another copy of Freebuff has your workspace open, so this one stopped instead of ' +
      'competing with it for your threads.\n\n' +
      'If you can see a Freebuff window, use that one. If you cannot, a leftover background ' +
      `process is still holding the workspace: quit "bun" in ${monitor}, then open Freebuff again.`,
  }
}

/**
 * Whether the runtime that crashed has a sibling build the user could switch to: the standard
 * Windows x64 binary does (the baseline installer); the baseline itself, ARM64 and the other
 * platforms do not.
 */
function hasCompatibilityBuild(failure) {
  return (
    failure.platform === 'win32' &&
    (failure.arch ?? 'x64') === 'x64' &&
    // the runtime that crashed was the standard binary...
    (failure.runtimeFlavor ?? failure.releaseFlavor ?? 'standard') !== 'baseline' &&
    // ...and this package does not already carry the baseline one, which the shell would have
    // tried itself (electron/bun-runtime.cjs) — pointing at the baseline installer then is
    // pointing at what just failed
    failure.baselineBundled !== true
  )
}

/**
 * The runtime itself died. Nothing in the log is ours to read, so the dialog says whose fault it
 * is, quotes the one line that identifies the crash, and offers the only two things that can
 * help: the log (for a bug report) and, on Windows x64, the compatibility build.
 */
function describeBunCrash(failure, crash) {
  const lines = [
    'Bun, the runtime Freebuff Desktop ships with, crashed before Freebuff could start. ' +
      'This is a bug inside Bun rather than in Freebuff, and the log has the full report.',
    '',
    // A report whose panic line was the part that got lost is still identified by its bun.report
    // link, which is why summarizeBunCrash keeps either one.
    crash.panic ?? crash.reportUrl,
  ]
  if (crash.runtime) lines.push(crash.runtime)
  if (hasCompatibilityBuild(failure)) {
    lines.push(
      '',
      'On this PC the standard build of that runtime is the one crashing. The compatibility build ' +
        'ships a different build of it and usually starts where this one does not: ' +
        COMPATIBILITY_BUILD_URL,
    )
  }
  return {
    title: 'Freebuff failed to start',
    type: 'error',
    message: "Freebuff's runtime crashed",
    detail: lines.join('\n'),
    bunCrash: crash,
    ...(hasCompatibilityBuild(failure) ? { compatibilityBuildUrl: COMPATIBILITY_BUILD_URL } : {}),
  }
}

/**
 * Whether the process was ended by the machine rather than on its own, and how. `{ killed: true }`
 * when something outside the process terminated it; otherwise the fault that brought it down.
 * `null` for every ordinary exit, including the ones that merely look drastic: a non-zero status
 * from code that chose to exit says nothing about the runtime.
 *
 * The two are not the same outcome and must not share a dialog: a killed process has no fault to
 * name, nothing to debug, and no second build that would have survived it.
 */
function osCrash(failure) {
  if (failure.signal && FATAL_SIGNALS.has(failure.signal)) return { cause: failure.signal }
  if (typeof failure.code !== 'number' || !Number.isFinite(failure.code)) return null
  const status = failure.code < 0 ? failure.code + 2 ** 32 : failure.code
  if (status === KILLED_EXIT) return { killed: true }
  if (status < NTSTATUS_ERROR_MIN || status > NTSTATUS_ERROR_MAX || status === CONTROL_C_EXIT) return null
  return {
    cause: WINDOWS_EXCEPTIONS.get(status) ?? 'an unhandled exception',
    code: `0x${status.toString(16).toUpperCase()}`,
  }
}

/**
 * The system killed the runtime and the runtime printed nothing. Before this existed the dialog
 * read "Process ended (code 3221225477, signal none)" — a number nobody can act on — and, because
 * the shell only reports a crash it can caption (`reportBunCrash` in main.cjs reads the
 * `bunCrash` below), no telemetry row was sent either, so this whole class of death was
 * unmeasurable: the orchestrator access violations visible in Axiom are only the few where Bun
 * lived long enough to print a panic line first.
 */
function describeOsCrash(failure, killed) {
  if (killed.cause === 'STATUS_ILLEGAL_INSTRUCTION' && runsBaseline(failure)) return describeUnsupportedCpu()
  const named = killed.code ? `${killed.cause} (${killed.code})` : killed.cause
  const lines = [
    `The operating system stopped Freebuff's runtime: ${named}. The runtime printed no crash ` +
      'report, so its exit status is the only evidence — but a process that ends this way was ' +
      'terminated by the system rather than exiting on its own.',
  ]
  if (failure.stderrTail) lines.push('', `Recent log output:\n${failure.stderrTail.trim()}`)
  if (hasCompatibilityBuild(failure)) {
    lines.push(
      '',
      'The compatibility build ships a differently-compiled copy of that runtime and sometimes ' +
        `starts where this one does not: ${COMPATIBILITY_BUILD_URL}`,
    )
  }
  return {
    title: 'Freebuff failed to start',
    type: 'error',
    message: "Freebuff's runtime was stopped by the system",
    detail: lines.join('\n'),
    // Deliberately carries no hex: crashFingerprint() generalizes every 0x… to 0x#, so putting the
    // status here would collapse an access violation and a stack overflow into one crash. The
    // telemetry row records the exit code in its own field.
    bunCrash: { panic: `terminated by the operating system: ${killed.cause}` },
    ...(hasCompatibilityBuild(failure) ? { compatibilityBuildUrl: COMPATIBILITY_BUILD_URL } : {}),
  }
}

/** The runtime that failed was Bun's baseline build, the oldest-CPU build there is. */
function runsBaseline(failure) {
  return (failure.runtimeFlavor ?? failure.releaseFlavor) === 'baseline'
}

/**
 * The baseline runtime hit an instruction the processor does not have. Bun's baseline build is
 * the one for older CPUs and still needs SSE4.2, so no build of the runtime can start here: a
 * report from an AMD Phenom II (10-21) got "stopped by the system" and the compatibility link,
 * which was the build that had just failed. Say what it is instead of asking for a log.
 */
function describeUnsupportedCpu() {
  return {
    title: 'Freebuff failed to start',
    type: 'error',
    message: "This computer's processor is too old for Freebuff Desktop",
    detail:
      "Freebuff Desktop's runtime needs a processor with the SSE4.2 instruction set, and this " +
      "one doesn't have it, so the app can't start on this computer. Freebuff in your browser " +
      'at freebuff.com works on any computer.',
    bunCrash: { panic: 'terminated by the operating system: STATUS_ILLEGAL_INSTRUCTION' },
  }
}

/**
 * Something on the machine ended the runtime. This is the sibling of describeOsCrash and the
 * reason the two exist separately: for four Windows installs in the first day of these reports the
 * exit code was -1, and the dialog told each of them their runtime had died of "an unhandled
 * exception" — a crash to debug, with a different build of Bun offered as the cure. Neither is
 * true of a process that was terminated, so this branch names no fault, offers no download, and
 * points at the thing on the PC that does kill processes.
 *
 * It still reports, under its own signature: an install whose runtime keeps being killed is worth
 * counting, and `renderer killed (exit 1)` in renderer-health.cjs is the same shape already.
 */
function describeOsKill(failure) {
  const monitor = PROCESS_MONITORS[failure.platform] ?? 'your system monitor'
  const lines = [
    "Freebuff's runtime did not crash — something on this computer stopped it. Its exit status is " +
      'the one a program leaves when another program terminates it, so there is no fault in the ' +
      'runtime to report and nothing in the log to read.',
    '',
    'Security software is the usual cause: allow Freebuff, or exclude its "bun" runtime, in ' +
      `whatever protects this computer, then open Freebuff again. If you ended "bun" in ${monitor} ` +
      'yourself, that is all this was.',
  ]
  if (failure.stderrTail) lines.push('', `Recent log output:\n${failure.stderrTail.trim()}`)
  return {
    title: 'Freebuff stopped',
    type: 'warning',
    message: "Freebuff's runtime was stopped by something on this computer",
    detail: lines.join('\n'),
    // Its own class, deliberately not the exception wording: crashFingerprint() groups rows by
    // this text, so a kill counted as "terminated by the operating system: an unhandled exception"
    // both overstated what happened and inflated that crash. No compatibility build either — a
    // differently-compiled runtime gets killed exactly the same way.
    bunCrash: { panic: 'runtime killed (exit -1)' },
  }
}

/** A duration a person reads rather than a millisecond count. */
function formatWait(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return null
  if (ms < 1000) return `${Math.round(ms)}ms`
  const seconds = ms / 1000
  return `${seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)} seconds`
}

/**
 * What the shell started, with no filesystem path in it. The full command sits in the first three
 * lines of the log the dialog already offers ("Runtime:" / "Arguments:", see createStderrCapture),
 * and this text gets pasted into tickets — on Windows and in a .deb install that path contains the
 * user's account name.
 */
function describeSpawnTarget(target) {
  if (!target || !target.runtime) return null
  const origin =
    target.packaged === true ? ' bundled with the app' : target.packaged === false ? ' from your PATH' : ''
  const entry = target.entry ? ` running ${target.entry}` : ''
  return `Freebuff started "${target.runtime}"${origin}${entry}.`
}

/** Whether the child wrote nothing to either stream. Unknown (field absent) is never "nothing". */
function producedNoOutput(failure) {
  const output = failure.childOutput
  return !!output && output.stdout === 0 && output.stderr === 0
}

/**
 * The shell's own observations about the attempt: what it started, how long it lasted, and whether
 * the child said anything at all. True of every kind of failure and knowable nowhere else, which is
 * the point — a child that dies or hangs without printing leaves this as the ONLY evidence there is.
 *
 * It exists because of a reported Fedora AppImage launch whose orchestrator child wrote zero bytes
 * to either pipe. The whole dialog for it was one sentence — "The orchestrator did not become ready
 * in time." — which names no process, no duration and no reason, and reads identically whether the
 * child died in 20ms or sat silent for the full 30 seconds. Nothing in it is worth pasting into a
 * bug report, so that class of failure arrived as "it just times out, with no error".
 */
function describeAttempt(failure) {
  // A spawn that failed never ran: it has no duration, its silence is not a finding, and
  // errorMessage already quotes the full command it could not run. Nothing here to add.
  if (failure.kind === 'spawn') return []
  const lines = []
  const target = describeSpawnTarget(failure.spawnTarget)
  if (target) lines.push(target)
  const waited = formatWait(failure.waitedMs)
  if (waited) {
    lines.push(
      failure.kind === 'timeout'
        ? failure.readyLineSeen === true
          ? `It said it was listening, but its health check went unanswered for ${waited} in all, so it was stopped.`
          : `It was given ${waited} and did not become ready in time, so it was stopped.`
        : `It lasted ${waited}.`,
    )
  }
  if (producedNoOutput(failure)) {
    lines.push(
      'It printed nothing at all — not one line on either output stream — so there is no error ' +
        'message to show and the log ends where this launch began. A process that prints nothing ' +
        'usually never reached its own first line.',
    )
  }
  // Only set by the path that reports an exit whose pipes never closed; see startOrchestrator.
  if (failure.stdioStillOpen) {
    lines.push(
      'Its output streams were still held open after it ended — by something it started, which ' +
        'outlived it — so this is reported from its exit rather than from its last output.',
    )
  }
  return lines
}

/**
 * The dialog for a launch whose orchestrator did not come up, and its `cause`: the stable name
 * boot-telemetry.cjs reports, so a new outcome adds its prose and its name in one place.
 */
function describeFailure(failure) {
  // An understood outcome, not a fault: say what happened and stop. The log still has everything,
  // and the dialog still offers it — but a stack trace is not the answer to this question.
  if (failure.code === PROFILE_BUSY_EXIT) return { cause: 'profile_busy', ...describeProfileBusy(failure.platform) }

  const crash = summarizeBunCrash(failure.stderrTail)
  if (crash) return { cause: 'bun_crash', ...describeBunCrash(failure, crash) }

  const stopped = osCrash(failure)
  if (stopped?.killed) return { cause: 'os_kill', ...describeOsKill(failure) }
  if (stopped) return { cause: 'os_crash', ...describeOsCrash(failure, stopped) }

  const detailParts = []
  if (failure.errorMessage) detailParts.push(failure.errorMessage)
  // A spawn that failed names its errno in errorMessage; say what that errno means here.
  const spawnHint = failure.errorCode ? SPAWN_ERROR_HINTS.get(failure.errorCode) : null
  if (spawnHint) detailParts.push(spawnHint)
  const attempt = describeAttempt(failure)
  // The attempt lines say this with the wait in it; without them it is all a timeout has.
  if (failure.kind === 'timeout' && !attempt.some((line) => line.endsWith('so it was stopped.'))) {
    detailParts.push('The orchestrator did not become ready in time.')
  }
  if (failure.code !== undefined || failure.signal) {
    detailParts.push(`Process ended (code ${failure.code ?? 'none'}, signal ${failure.signal ?? 'none'}).`)
  }
  if (attempt.length) detailParts.push(...(detailParts.length ? [''] : []), ...attempt)
  if (failure.stderrTail) detailParts.push(`\nRecent log output:\n${failure.stderrTail.trim()}`)
  // A dialog with an empty body is the failure this branch exists to prevent, so it cannot be one
  // of its outcomes: a diagnostic that carried nothing at all still has to say that out loud.
  if (!detailParts.length) {
    detailParts.push(
      'Freebuff recorded no detail about this failure at all. The log below has everything the ' +
        'launch produced; please attach it to a bug report.',
    )
  }
  return {
    cause: { spawn: 'spawn_failed', timeout: 'timeout', cleanup: 'cleanup' }[failure.kind] ?? 'exit',
    title: 'Freebuff failed to start',
    type: 'error',
    message: 'The Freebuff orchestrator failed to start or stopped unexpectedly.',
    detail: detailParts.join('\n'),
  }
}

module.exports = { describeFailure, COMPATIBILITY_BUILD_URL, PROFILE_BUSY_EXIT }
