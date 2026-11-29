/**
 * The orchestrator's process tree on Windows, which has no process groups: a process that is killed
 * or exits leaves its children running, and from then on nothing links them to this app. The
 * orchestrator's own shutdown ends harness CLIs and MCP servers by their own pid, so on Windows
 * whatever those started (Git Bash's bash.exe and git.exe, a server's node) is orphaned by it. The
 * ones running from the install directory keep their files locked, and the next update cannot
 * replace them (build/installer.nsh, customCheckAppRunning).
 *
 * So the shell reads the tree before it asks the orchestrator to stop, and afterwards ends whatever
 * from that reading is still alive. Each process is named by pid AND creation time, so a pid Windows
 * has handed to an unrelated process since is never killed.
 */

const { execFile } = require('node:child_process')
const path = require('node:path')

// Read before the orchestrator is told to stop, so this delays every Windows quit: bounded tightly.
const SNAPSHOT_TIMEOUT_MS = 2_000
const KILL_TIMEOUT_MS = 2_000

function systemExe(env, ...parts) {
  const root = env.SystemRoot || env.windir || 'C:\\Windows'
  return path.win32.join(root, 'System32', ...parts)
}

// One line per process: "<pid> <parent pid> <creation time as a UTC FILETIME>". A process without a
// creation date (System Idle) cannot be anyone's child here.
const PROCESS_TABLE_SCRIPT =
  "Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,CreationDate | ForEach-Object { if ($_.CreationDate) { '{0} {1} {2}' -f $_.ProcessId, $_.ParentProcessId, $_.CreationDate.ToFileTimeUtc() } }"

/** Resolves PowerShell's stdout, or null when it failed or timed out. Never rejects. */
function runPowerShell(script, { run = execFile, env = process.env, timeoutMs }) {
  // -EncodedCommand: Windows' argument quoting cannot reach into the script
  const encoded = Buffer.from(script, 'utf16le').toString('base64')
  return new Promise((resolve) => {
    try {
      run(
        systemExe(env, 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
        ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
        { windowsHide: true, timeout: timeoutMs },
        (error, stdout) => resolve(error ? null : String(stdout ?? '')),
      )
    } catch {
      resolve(null)
    }
  })
}

/** @returns {{ pid: number, ppid: number, created: string }[]} */
function parseProcessTable(text) {
  const rows = []
  for (const line of String(text).split(/\r?\n/)) {
    const match = /^(\d+) (\d+) (\d+)$/.exec(line.trim())
    if (match) rows.push({ pid: Number(match[1]), ppid: Number(match[2]), created: match[3] })
  }
  return rows
}

/**
 * Every live descendant of `rootPid`, by parent links. Windows keeps a dead parent's pid in its
 * children's ParentProcessId and may reuse that pid, so a "child" created before its parent is
 * someone else's and is skipped.
 */
function descendantsOf(rows, rootPid) {
  const root = rows.find((row) => row.pid === rootPid)
  if (!root) return []
  const children = new Map()
  for (const row of rows) {
    if (row.pid === row.ppid) continue
    const list = children.get(row.ppid)
    if (list) list.push(row)
    else children.set(row.ppid, [row])
  }
  const found = []
  const seen = new Set([root.pid])
  const queue = [root]
  while (queue.length) {
    const parent = queue.shift()
    for (const child of children.get(parent.pid) ?? []) {
      if (seen.has(child.pid) || BigInt(child.created) < BigInt(parent.created)) continue
      seen.add(child.pid)
      found.push({ pid: child.pid, created: child.created })
      queue.push(child)
    }
  }
  return found
}

/** The processes under `rootPid` now; [] when they cannot be read. */
async function snapshotTree(rootPid, options = {}) {
  const stdout = await runPowerShell(PROCESS_TABLE_SCRIPT, { ...options, timeoutMs: SNAPSHOT_TIMEOUT_MS })
  return stdout === null ? [] : descendantsOf(parseProcessTable(stdout), rootPid)
}

/** `taskkill /T /F`: the whole tree, which /T can find only while its root is still alive. */
function killTree(pid, { run = execFile, env = process.env } = {}) {
  return new Promise((resolve) => {
    try {
      run(
        systemExe(env, 'taskkill.exe'),
        ['/PID', String(pid), '/T', '/F'],
        { windowsHide: true, timeout: KILL_TIMEOUT_MS },
        (error) => resolve(!error),
      )
    } catch {
      resolve(false)
    }
  })
}

/** Ends whichever of `processes` (a snapshotTree result) are still running as the same process. */
async function killSurvivors(processes, options = {}) {
  const wanted = processes
    .filter(({ pid, created }) => Number.isInteger(pid) && pid > 0 && /^\d+$/.test(created))
    .map(({ pid, created }) => `'${pid}:${created}'`)
  if (!wanted.length) return false
  const script =
    `$wanted = @(${wanted.join(',')}); ` +
    "Get-CimInstance Win32_Process -Property ProcessId,CreationDate | Where-Object { $_.CreationDate -and ($wanted -contains ('{0}:{1}' -f $_.ProcessId, $_.CreationDate.ToFileTimeUtc())) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
  return (await runPowerShell(script, { ...options, timeoutMs: KILL_TIMEOUT_MS })) !== null
}

module.exports = {
  PROCESS_TABLE_SCRIPT,
  descendantsOf,
  killSurvivors,
  killTree,
  parseProcessTable,
  snapshotTree,
}
