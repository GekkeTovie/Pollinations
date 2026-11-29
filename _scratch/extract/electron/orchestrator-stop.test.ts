/**
 * The quit and update-restart stop of the orchestrator (orchestrator-stop.cjs, main.cjs
 * stopOrchestrator). On Windows the process tree is read before the shell lets go and swept after,
 * and a stuck orchestrator is ended with its tree; macOS and Linux keep SIGTERM then SIGKILL and
 * never touch the Windows tree helpers.
 */

import { describe, expect, test } from 'bun:test'
import { EventEmitter } from 'node:events'
import { createRequire } from 'node:module'

type Proc = { pid: number; created: string }

const require_ = createRequire(import.meta.url)
const { stopOrchestratorProcess } = require_('./orchestrator-stop.cjs') as {
  stopOrchestratorProcess: (
    proc: FakeChild,
    options: {
      releaseShell: () => void
      platform: NodeJS.Platform
      tree: FakeTree
      hardStopMs?: number
      giveUpMs?: number
    },
  ) => Promise<void>
}

class FakeChild extends EventEmitter {
  pid = 4242
  exitCode: number | null = null
  signalCode: NodeJS.Signals | null = null
  killed = false
  signals: string[] = []
  constructor(private readonly log: string[]) {
    super()
  }
  kill(signal: NodeJS.Signals) {
    this.killed = true
    this.signals.push(signal)
    this.log.push(`kill:${signal}`)
    return true
  }
  exit(code = 0) {
    this.exitCode = code
    this.emit('exit', code, null)
    this.emit('close', code, null)
  }
}

type FakeTree = {
  snapshotTree: (pid: number) => Promise<Proc[]>
  killTree: (pid: number) => Promise<boolean>
  killSurvivors: (processes: Proc[]) => Promise<boolean>
}

const SNAPSHOT: Proc[] = [
  { pid: 5000, created: '1' },
  { pid: 5001, created: '2' },
]

function setup(options: { exitOnRelease?: boolean; killTreeWorks?: boolean } = {}) {
  const log: string[] = []
  const proc = new FakeChild(log)
  const tree: FakeTree = {
    snapshotTree: async (pid) => {
      log.push(`snapshot:${pid}`)
      return SNAPSHOT
    },
    killTree: async (pid) => {
      log.push(`killTree:${pid}`)
      if (options.killTreeWorks !== false) setTimeout(() => proc.exit(1), 1)
      return options.killTreeWorks !== false
    },
    killSurvivors: async (processes) => {
      log.push(`killSurvivors:${processes.map((p) => p.pid).join(',')}`)
      return true
    },
  }
  const releaseShell = () => {
    log.push('release')
    if (options.exitOnRelease) setTimeout(() => proc.exit(0), 1)
  }
  return { log, proc, tree, releaseShell }
}

describe('Windows (the update restart and every quit)', () => {
  test('reads the tree before releasing the shell, then sweeps what the shutdown orphaned', async () => {
    const { log, proc, tree, releaseShell } = setup({ exitOnRelease: true })
    await stopOrchestratorProcess(proc, { releaseShell, platform: 'win32', tree, hardStopMs: 200, giveUpMs: 300 })
    expect(log).toEqual(['snapshot:4242', 'release', 'killSurvivors:5000,5001'])
    // no TerminateProcess on bun.exe alone, and no tree kill of a process that exited by itself
    expect(proc.signals).toEqual([])
  })

  test('a stuck orchestrator is ended with its tree, then the snapshot is swept', async () => {
    const { log, proc, tree, releaseShell } = setup()
    await stopOrchestratorProcess(proc, { releaseShell, platform: 'win32', tree, hardStopMs: 20, giveUpMs: 200 })
    expect(log).toEqual(['snapshot:4242', 'release', 'killTree:4242', 'killSurvivors:5000,5001'])
    expect(proc.signals).toEqual([])
  })

  test('falls back to killing the process itself when taskkill fails, and still gives up', async () => {
    const { log, proc, tree, releaseShell } = setup({ killTreeWorks: false })
    const started = Date.now()
    await stopOrchestratorProcess(proc, { releaseShell, platform: 'win32', tree, hardStopMs: 20, giveUpMs: 60 })
    expect(log).toEqual(['snapshot:4242', 'release', 'killTree:4242', 'kill:SIGKILL', 'killSurvivors:5000,5001'])
    expect(Date.now() - started).toBeLessThan(1_000)
  })

  test('an unreadable tree still releases the shell and stops the orchestrator', async () => {
    const { log, proc, tree, releaseShell } = setup({ exitOnRelease: true })
    tree.snapshotTree = async () => {
      throw new Error('powershell missing')
    }
    await stopOrchestratorProcess(proc, { releaseShell, platform: 'win32', tree, hardStopMs: 200, giveUpMs: 300 })
    expect(log).toEqual(['release', 'killSurvivors:'])
    expect(proc.exitCode).toBe(0)
  })
})

test("main.cjs stops the orchestrator through this, after the updater's restart is announced", () => {
  const source = require_('node:fs').readFileSync(
    require_('node:path').join(import.meta.dir, 'main.cjs'),
    'utf8',
  ) as string
  expect(source).toContain('serverStopPromise = stopOrchestratorProcess(proc, { releaseShell })')
  expect(source).toContain('const stopped = announced.then(() => stopOrchestrator())')
  // the release is this module's to time, not stopOrchestrator's
  const stop = source.slice(source.indexOf('function stopOrchestrator()'), source.indexOf('serverStopPromise = stopOrchestratorProcess'))
  expect(stop.match(/releaseShell\(\)/g)).toHaveLength(1)
  expect(stop).toContain('releaseShell()\n    return Promise.resolve()')
})

for (const platform of ['darwin', 'linux'] as const) {
  describe(platform, () => {
    test('SIGTERM after the release, and never the Windows tree helpers', async () => {
      const { log, proc, tree, releaseShell } = setup()
      const stopped = stopOrchestratorProcess(proc, { releaseShell, platform, tree, hardStopMs: 200, giveUpMs: 300 })
      proc.exit(0)
      await stopped
      expect(log).toEqual(['release', 'kill:SIGTERM'])
    })

    test('SIGKILL once the hard stop is up, then gives up', async () => {
      const { log, proc, tree, releaseShell } = setup()
      await stopOrchestratorProcess(proc, { releaseShell, platform, tree, hardStopMs: 20, giveUpMs: 40 })
      expect(log).toEqual(['release', 'kill:SIGTERM', 'kill:SIGKILL'])
    })
  })
}
