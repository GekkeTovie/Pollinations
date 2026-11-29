/**
 * Which packaged Bun binary runs the orchestrator.
 *
 * Bun's standard x64 build is compiled for AVX2, and on a CPU without it the binary dies before
 * it runs a line of JavaScript: `panic: Illegal instruction`, exit 0xC000001D, even for
 * `bun.exe --version`. Every native Windows startup crash on the public tracker apart from one
 * class (#881, #976, #983; CLI #752, #765, #810, #822, #930, #1134, #1288) was that, on Sandy and
 * Ivy Bridge-era CPUs, and the only remedy was a separate installer built on Bun's pre-AVX2
 * "baseline" binary that users had to know to look for.
 *
 * So the standard Windows x64 package now ships both binaries (scripts/fetch-bun.ts), and this
 * module decides between them once per launch:
 *
 *  - one binary present (the baseline installer, arm64, unix): that one, no questions;
 *  - both present: the standard binary unless a remembered verdict for THIS bun.exe (by size
 *    and mtime, so an update re-asks) says it cannot run here, else a probe — run the standard
 *    binary with `--version`, which is exactly the instruction-set test that matters, and takes
 *    a few hundred milliseconds — and a failed probe picks the baseline and remembers it.
 *
 * Nothing here reads CPUID: the question is not "does this CPU advertise AVX2" but "does this
 * exact binary run on this machine", and the binary answers that itself. The shell also treats a
 * pre-ready Bun panic as a second chance to try the baseline (main.cjs), for the case where
 * `--version` runs and the real workload does not.
 *
 * Two flavors matter and must not be conflated: the INSTALLER flavor (baseline installer or
 * standard) decides the update channel, so a standard install that chose the baseline binary
 * keeps updating from the standard channel, which now also carries both binaries; the RUNTIME
 * flavor is which binary actually ran, which the failure dialog and crash telemetry report.
 */

const path = require('node:path')
const { summarizeBunCrash } = require('./bun-crash-report.cjs')

const PROBE_TIMEOUT_MS = 5_000

// STATUS_ILLEGAL_INSTRUCTION (0xC000001D), as Node reports it on Windows: unsigned, and the
// signed reading some shells show. A process killed this way prints no crash report at all.
const ILLEGAL_INSTRUCTION_EXITS = new Set([0xc000001d, 0xc000001d - 2 ** 32])

function bunRuntimeCandidates(resourcesPath, platform, exists) {
  const exe = platform === 'win32' ? '.exe' : ''
  const dir = path.join(resourcesPath, 'bun')
  const standard = path.join(dir, `bun${exe}`)
  const baseline = path.join(dir, `bun-baseline${exe}`)
  return {
    standard: exists(standard) ? standard : null,
    baseline: exists(baseline) ? baseline : null,
  }
}

/** Which installer this is: the update channel follows it, never the binary chosen at launch. */
function installerFlavor(candidates) {
  return candidates.baseline && !candidates.standard ? 'baseline' : 'standard'
}

/** Whether `exe` runs on this machine at all: `--version` exits 0 and prints a version. */
function probeBunRuns(exe, execFileSync) {
  try {
    const out = execFileSync(exe, ['--version'], {
      timeout: PROBE_TIMEOUT_MS,
      windowsHide: true,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    return /^\d+\.\d+\.\d+/.test(String(out).trim())
  } catch {
    return false
  }
}

/** The identity a verdict is remembered under: a replaced bun.exe (an update) gets re-asked. */
function binaryIdentity(exe, statSync) {
  try {
    const stat = statSync(exe)
    return `${stat.size}:${Math.floor(stat.mtimeMs)}`
  } catch {
    return null
  }
}

function createRuntimeMemory({ file, fs }) {
  return {
    read(identity) {
      try {
        const saved = JSON.parse(fs.readFileSync(file, 'utf8'))
        return saved &&
          saved.identity === identity &&
          saved.verdict === 'baseline'
          ? 'baseline'
          : null
      } catch {
        return null
      }
    },
    write(identity, verdict) {
      try {
        fs.writeFileSync(
          file,
          JSON.stringify({ identity, verdict, at: new Date().toISOString() }),
        )
      } catch {
        /* a memory that cannot be written costs one probe per launch, nothing more */
      }
    },
    forget() {
      try {
        fs.rmSync(file, { force: true })
      } catch {
        /* same */
      }
    },
  }
}

/**
 * @returns {{ bun: string, runtimeFlavor: 'standard'|'baseline', installerFlavor: 'standard'|'baseline', reason: string }}
 */
function chooseBunRuntime({ candidates, probe, memory, identity }) {
  const installer = installerFlavor(candidates)
  if (!candidates.baseline) {
    return {
      bun: candidates.standard,
      runtimeFlavor: 'standard',
      installerFlavor: installer,
      reason: 'only binary',
    }
  }
  if (!candidates.standard) {
    return {
      bun: candidates.baseline,
      runtimeFlavor: 'baseline',
      installerFlavor: installer,
      reason: 'only binary',
    }
  }
  if (identity && memory?.read(identity) === 'baseline') {
    return {
      bun: candidates.baseline,
      runtimeFlavor: 'baseline',
      installerFlavor: installer,
      reason: 'remembered',
    }
  }
  if (probe(candidates.standard)) {
    return {
      bun: candidates.standard,
      runtimeFlavor: 'standard',
      installerFlavor: installer,
      reason: 'probe ran',
    }
  }
  if (identity) memory?.write(identity, 'baseline')
  return {
    bun: candidates.baseline,
    runtimeFlavor: 'baseline',
    installerFlavor: installer,
    reason: 'probe failed',
  }
}

/**
 * Whether a failed startup is worth one more attempt on the baseline binary: the standard
 * binary ran (not the baseline, and the baseline is bundled to switch to), the process did not
 * merely time out or find the profile busy, and what killed it was the runtime — a Bun crash
 * report on stderr, or an illegal-instruction exit, which leaves none.
 */
function retryOnBaseline(failure, choice) {
  if (!choice?.baselineBundled || choice.runtimeFlavor !== 'standard')
    return false
  if (!failure || failure.kind === 'timeout' || failure.code === 75)
    return false
  if (summarizeBunCrash(failure.stderrTail)?.panic) return true
  return ILLEGAL_INSTRUCTION_EXITS.has(failure.code)
}

/**
 * How Bun starts the orchestrator `entry`; `bunOptions` (dev's --watch) go between the flag and the
 * script. --use-system-ca makes Bun trust the OS certificate store too: antivirus HTTPS scanning and
 * corporate proxies re-sign traffic with a root they install there, and without it the orchestrator
 * cannot reach freebuff.com on those machines (desktop.login_failed, reason `tls`). Bun reads flags
 * only before the script and ignores unknown ones silently, so a test pins the spelling and place.
 */
function bunLaunchArgs(entry, bunOptions = []) {
  return ['--use-system-ca', ...bunOptions, entry]
}

// How long a launch waits for a Windows update that is still being written (waitForInstall).
const INSTALL_WAIT_MS = 5 * 60_000
const INSTALL_POLL_MS = 1_000

/**
 * Waits out a Windows update that is still being installed underneath this launch.
 *
 * A Windows update installs silently, with no window, while the app is closed. electron-builder's
 * NSIS installer first moves the old version's files out, then copies the new ones in by name, and
 * writes its uninstaller (`finished`) last. Under resources/ that puts bun/ before git/ (about 5,700
 * files since 0.0.184, which doubled how long an update keeps the app closed: a median 45 s on
 * 0.0.183, 97 s on 0.0.190) and orchestrator/ (`entry`) after both. A person who opens the app
 * again during that time gets an app that runs and has a runtime, but no orchestrator folder, and
 * spawn() reports that missing cwd as ENOENT on the runtime's path. In the week to 2026-10-26, 98% of `desktop.boot_failed` spawn ENOENT rows
 * were the first launch of a version the install had just updated to. On 0.0.190, 1,443 of 1,446
 * had `spawn_cwd_present: false`, and the next launch of the same version worked a median of
 * about a minute later.
 *
 * So a launch that finds no `entry` waits, on the splash, until both `entry` and `finished` are
 * there, or `timeoutMs` passes. This runs before the runtime is chosen, so the `--version` probe
 * never runs on a bun.exe that is still being copied and scanned. A complete install returns at
 * once, having checked one file. Resolves to the milliseconds spent waiting.
 */
async function waitForInstall({
  entry,
  finished,
  exists,
  log,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now = Date.now,
  timeoutMs = INSTALL_WAIT_MS,
  pollMs = INSTALL_POLL_MS,
}) {
  if (exists(entry)) return 0
  const startedAt = now()
  log(
    `${path.basename(entry)} is not installed yet; waiting for an update to finish installing`,
  )
  while (now() - startedAt < timeoutMs) {
    await sleep(pollMs)
    if (exists(entry) && exists(finished)) {
      const waited = now() - startedAt
      log(`the update finished installing after ${Math.round(waited / 1000)} s`)
      return waited
    }
  }
  log(
    `no finished install after ${Math.round(timeoutMs / 1000)} s; starting anyway`,
  )
  return now() - startedAt
}

// A runtime on disk can still fail to spawn with ENOENT for a while at launch (on Windows, where the
// next launch works), so a missed spawn is tried again after each of these before the error shows.
const SPAWN_RETRY_DELAYS_MS = [2_000, 6_000, 12_000]

/**
 * Starts the runtime, judging every failed attempt, a retry's included, by the same rules: a timeout
 * gets one more try; an attempt that dropped the hot bundle it was offered (`bundleDropped`) gets one
 * more, which runs the shipped orchestrator; a standard runtime that crashed before ready gets one try
 * on the baseline (`switchToBaseline` says whether that applies, and makes the switch); a missed spawn
 * is tried again after each delay. Anything else, or a spent rule, is thrown, forgetting a baseline
 * switch that did not help.
 */
async function startWithRetries({
  start,
  switchToBaseline,
  forgetBaseline,
  log,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}) {
  let timedOut = false
  let bundleRetried = false
  let onBaseline = false
  let misses = 0
  for (let attempt = 1; ; attempt++) {
    try {
      return await start()
    } catch (error) {
      const failure = error?.orchestratorFailure
      const failed = `start attempt ${attempt} failed (${failure?.errorCode ?? failure?.kind ?? 'error'})`
      if (failure?.kind === 'timeout' && !timedOut) {
        timedOut = true
        log(`${failed}; retrying once with a clean process`)
      } else if (failure?.bundleDropped && !bundleRetried) {
        bundleRetried = true
        log(`${failed}; retrying on the shipped orchestrator`)
      } else if (failure && !onBaseline && switchToBaseline(failure)) {
        onBaseline = true
        log(`${failed}; retrying on the baseline runtime`)
      } else if (
        failure?.kind === 'spawn' &&
        failure.errorCode === 'ENOENT' &&
        misses < SPAWN_RETRY_DELAYS_MS.length
      ) {
        const ms = SPAWN_RETRY_DELAYS_MS[misses++]
        log(`${failed}; trying again in ${ms / 1000} s`)
        await sleep(ms)
      } else {
        log(`${failed}; giving up`)
        if (onBaseline) forgetBaseline()
        throw error
      }
    }
  }
}

module.exports = {
  PROBE_TIMEOUT_MS,
  retryOnBaseline,
  startWithRetries,
  waitForInstall,
  binaryIdentity,
  bunLaunchArgs,
  bunRuntimeCandidates,
  chooseBunRuntime,
  createRuntimeMemory,
  installerFlavor,
  probeBunRuns,
}
