import { describe, expect, test } from 'bun:test'
import { EventEmitter } from 'node:events'
import { createRequire } from 'node:module'
import { normalizeRendererHealth } from '../src/shared/renderer-health'

const { watchRenderer, historyCounts } = createRequire(import.meta.url)('./renderer-health.cjs')

function fixture(extra: Record<string, unknown> = {}) {
  let time = 1000
  let quitting = false
  let destroyed = false
  let tick!: () => void
  let cancelled = false
  let resolveDialog!: (result: { response: number }) => void
  const dialogs: unknown[] = []
  const crashes: any[] = []
  const samples: any[] = []
  let reloads = 0
  let closes = 0
  const contents = Object.assign(new EventEmitter(), {
    isDestroyed: () => destroyed, getURL: () => 'http://localhost:1234/?thread=t',
    getOSProcessId: () => 42, reload: () => { reloads++ },
  })
  const win = Object.assign(new EventEmitter(), {
    webContents: contents, isDestroyed: () => destroyed, close: () => { closes++ },
  })
  const monitor = watchRenderer(win, {
    app: { getAppMetrics: () => [{ pid: 42, memory: { workingSetSize: 900_000, privateBytes: 800_000 } }] },
    dialog: { showMessageBox: (_win: unknown, options: unknown) => { dialogs.push(options); return new Promise((resolve) => { resolveDialog = resolve }) } },
    isQuitting: () => quitting, isTrusted: () => true,
    reportCrash: (...args: unknown[]) => crashes.push(args), reportHealth: (health: unknown) => samples.push(health),
    now: () => time, schedule: (fn: () => void) => { tick = fn; return 1 }, cancel: () => { cancelled = true },
    ...extra,
  })
  return { monitor, win, contents, dialogs, crashes, samples, tick: () => tick(),
    advance: (ms: number) => { time += ms }, quit: () => { quitting = true }, destroy: () => { destroyed = true; win.emit('closed') },
    answer: async (response: number) => { resolveDialog({ response }); await Promise.resolve() },
    counts: () => ({ reloads, closes, cancelled }),
  }
}

describe('renderer death recovery', () => {
  test('reports the last live sample even though the renderer is gone, and reloads only on consent', async () => {
    const f = fixture()
    f.monitor.history({ loadedMessages: 60, loadedCharacters: 12345, prompt: 'private' })
    f.advance(4000)
    f.contents.emit('render-process-gone', {}, { reason: 'oom', exitCode: -536870904 })
    expect(f.crashes[0][1]).toMatchObject({ rendererWorkingSetKb: 900_000, loadedMessages: 60, sampleAgeMs: 4000 })
    expect(f.crashes[0][1].prompt).toBeUndefined()
    expect(f.counts().reloads).toBe(0)
    f.contents.emit('render-process-gone', {}, { reason: 'oom', exitCode: 1 })
    expect(f.dialogs).toHaveLength(1)
    await f.answer(0)
    expect(f.counts().reloads).toBe(1)
    f.destroy()
    expect(f.counts().cancelled).toBe(true)
  })

  // the reloaded page reports this as its cause (window-loads.cjs); told before the reload starts
  test('says it is about to reload before it does', async () => {
    const order: string[] = []
    const f = fixture({ beforeReload: () => order.push(`before:${f.counts().reloads}`) })
    f.contents.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 11 })
    await f.answer(0)
    expect(order).toEqual(['before:0'])
    expect(f.counts().reloads).toBe(1)
  })

  test('a destroyed window cannot be reloaded by a pending dialog', async () => {
    const f = fixture()
    f.contents.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 1 })
    f.destroy()
    await f.answer(0)
    expect(f.counts().reloads).toBe(0)
  })

  test('clean exit and shutdown never open recovery dialogs', () => {
    const f = fixture()
    f.contents.emit('render-process-gone', {}, { reason: 'clean-exit', exitCode: 0 })
    f.quit()
    f.contents.emit('render-process-gone', {}, { reason: 'killed', exitCode: 1 })
    expect(f.dialogs).toHaveLength(0)
  })

  test('sampling is bounded and a reload clears the dead process sample', async () => {
    const f = fixture()
    f.tick()
    for (let i = 0; i < 100; i++) f.monitor.history({ loadedMessages: i })
    expect(f.samples).toHaveLength(1)
    f.advance(60_000)
    f.tick()
    expect(f.samples).toHaveLength(2)
    f.contents.emit('did-start-navigation', {}, 'http://localhost:1234', false, true)
    f.contents.emit('did-finish-load')
    f.contents.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 1 })
    expect(f.crashes[0][1].loadedMessages).toBeUndefined()
    await f.answer(1)
    expect(f.counts().closes).toBe(1)
  })
})

test('both diagnostic boundaries keep only finite numeric measurements', () => {
  const input = { loadedMessages: 60, loadedCharacters: Infinity, totalMessages: -1, loadedThreads: '123', renderedMessages: 1.5, prompt: 'secret', rendererWorkingSetKb: 1234 }
  expect(historyCounts(input)).toEqual({ loadedMessages: 60 })
  expect(normalizeRendererHealth(input)).toEqual({ loadedMessages: 60, rendererWorkingSetKb: 1234 })
})
