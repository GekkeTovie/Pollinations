import { expect, test } from 'bun:test'
import { createRequire } from 'node:module'
import { normalizeAppMemory } from '../src/shared/app-memory'

const { watchAppMemory, sampleAppMemory, SAMPLE_MS } = createRequire(import.meta.url)('./app-memory.cjs')

const contents = (id: number, pid = 0) => ({ id, isDestroyed: () => false, getOSProcessId: () => pid })
const window = (page: ReturnType<typeof contents>) => ({
  webContents: page, isDestroyed: () => false,
})

function sources() {
  const hostedPage = contents(1, 30)
  const legacyPage = contents(2, 31)
  const hosted = window(hostedPage)
  const legacy = window(legacyPage)
  const parking = window(contents(3, 32))
  return {
    app: {
      getAppMetrics: () => [
        { pid: 10, type: 'Browser', memory: { workingSetSize: 200_000 } },
        { pid: 11, type: 'GPU', memory: { workingSetSize: 300_000 } },
        { pid: 12, type: 'Utility', memory: { workingSetSize: 50_000 } },
        { pid: 30, type: 'Tab', memory: { workingSetSize: 900_000 } },
        { pid: 31, type: 'Tab', memory: { workingSetSize: 100_000 } },
        { pid: 40, type: 'Tab', memory: { workingSetSize: 120_000 } },
        { pid: 41, type: 'Tab', memory: { workingSetSize: 130_000 } },
      ],
    },
    BrowserWindow: { getAllWindows: () => [hosted, legacy, parking] },
    // Two preview tabs beside the three windows' own pages.
    webContents: { getAllWebContents: () => [hostedPage, legacyPage, parking.webContents, contents(4, 40), contents(5, 41)] },
    isHosted: (win: unknown) => win === hosted,
  }
}

test('a sample totals every process and singles out the hosted window and preview views', () => {
  const sample = sampleAppMemory(sources())
  expect(sample).toMatchObject({
    appWorkingSetKb: 1_800_000,
    mainWorkingSetKb: 200_000,
    gpuWorkingSetKb: 300_000,
    rendererWorkingSetKb: 1_250_000,
    rendererProcesses: 4,
    windows: 3,
    viewContents: 2,
    hostedWorkingSetKb: 900_000,
  })
  // Every field survives the orchestrator's normalizer.
  expect(normalizeAppMemory(sample)).toEqual(
    Object.fromEntries(Object.entries(sample).filter(([, value]) => value !== undefined)),
  )
})

test('the watcher reports on its interval and a failing sample reports nothing', () => {
  const reports: unknown[] = []
  let tick!: () => void
  let interval = 0
  const stop = watchAppMemory({
    ...sources(),
    report: (sample: unknown) => reports.push(sample),
    schedule: (run: () => void, ms: number) => {
      tick = run
      interval = ms
      return 1
    },
    cancel: () => {},
  })
  expect(interval).toBe(SAMPLE_MS)
  tick()
  expect(reports).toHaveLength(1)
  stop()

  const broken = watchAppMemory({
    ...sources(),
    app: { getAppMetrics: () => { throw new Error('gone') } },
    report: (sample: unknown) => reports.push(sample),
    schedule: (run: () => void) => { tick = run; return 1 },
    cancel: () => {},
  })
  tick()
  expect(reports).toHaveLength(1)
  broken()
})
