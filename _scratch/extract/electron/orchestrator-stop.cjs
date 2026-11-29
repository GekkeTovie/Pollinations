/**
 * Stopping the orchestrator for a quit, including the updater's restart (main.cjs, stopOrchestrator).
 *
 * The Bun shutdown handler releases hosted sessions before exiting. Keep Electron alive long enough
 * for that DELETE to finish; an updater exit that kills the process tree immediately otherwise
 * leaves an invisible one-tab holder behind for the rest of its server-side window.
 *
 * macOS and Linux: SIGTERM, then SIGKILL once HARD_STOP_MS is up, and done at GIVE_UP_MS whatever
 * happened.
 *
 * Windows has no catchable SIGTERM (Node terminates the process outright), so the lifetime
 * disconnect drives Bun's normal shutdown there. It has no process groups either, so the tree is read
 * first and swept after (windows-process-tree.cjs): what the orchestrator's shutdown orphaned would
 * otherwise outlive the app and hold the install directory's files through the next update. A stuck
 * orchestrator is ended with its tree rather than alone.
 */

const windowsProcessTree = require('./windows-process-tree.cjs')

const HARD_STOP_MS = 3000
// Do not let a pathological child make Quit impossible even after SIGKILL.
const GIVE_UP_MS = 3500

const running = (proc) => proc.exitCode === null && proc.signalCode === null

/** `exit`, not `close`: an orphan that inherited the orchestrator's pipes holds `close` back. */
function waitForExit(proc, timeoutMs) {
  if (!running(proc)) return Promise.resolve(true)
  return new Promise((resolve) => {
    const done = (exited) => {
      clearTimeout(timer)
      proc.off('exit', onExit)
      resolve(exited)
    }
    const onExit = () => done(true)
    const timer = setTimeout(() => done(!running(proc)), timeoutMs)
    proc.once('exit', onExit)
  })
}

async function stopOnWindows(proc, { releaseShell, tree, hardStopMs, giveUpMs }) {
  const descendants = await Promise.resolve()
    .then(() => tree.snapshotTree(proc.pid))
    .catch(() => [])
  releaseShell()
  if (!(await waitForExit(proc, hardStopMs))) {
    // ChildProcess.kill is TerminateProcess on bun.exe alone, orphaning everything under it.
    if (!(await tree.killTree(proc.pid)) && running(proc)) proc.kill('SIGKILL')
    await waitForExit(proc, Math.max(0, giveUpMs - hardStopMs))
  }
  await tree.killSurvivors(descendants)
}

function stopOnPosix(proc, { releaseShell, hardStopMs, giveUpMs }) {
  releaseShell()
  return new Promise((resolve) => {
    let settled = false
    let hardStop
    let giveUp
    const finish = () => {
      if (settled) return
      settled = true
      clearTimeout(hardStop)
      clearTimeout(giveUp)
      resolve()
    }
    proc.once('close', finish)
    if (!proc.killed) proc.kill('SIGTERM')
    hardStop = setTimeout(() => {
      // ChildProcess.killed only means kill() was called; it becomes true before
      // the child actually exits, so it cannot tell us whether SIGTERM worked.
      if (running(proc)) proc.kill('SIGKILL')
    }, hardStopMs)
    giveUp = setTimeout(finish, giveUpMs)
  })
}

/**
 * `releaseShell` closes the shell lifetime connection, which tells the orchestrator the shell is
 * quitting. Resolves once the orchestrator is stopped or given up on; never rejects.
 */
function stopOrchestratorProcess(
  proc,
  {
    releaseShell,
    platform = process.platform,
    tree = windowsProcessTree,
    hardStopMs = HARD_STOP_MS,
    giveUpMs = GIVE_UP_MS,
  },
) {
  const options = { releaseShell, tree, hardStopMs, giveUpMs }
  if (platform === 'win32') return stopOnWindows(proc, options).catch(() => {})
  return stopOnPosix(proc, options)
}

module.exports = { stopOrchestratorProcess, HARD_STOP_MS, GIVE_UP_MS }
