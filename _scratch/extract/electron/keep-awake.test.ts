import { expect, test } from 'bun:test'
import { createKeepAwake } from './keep-awake.cjs'

function blocker() {
  const live = new Set<number>()
  let next = 1
  const types: string[] = []
  return {
    live,
    types,
    powerSaveBlocker: {
      start: (type: string) => { types.push(type); live.add(next); return next++ },
      stop: (id: number) => { live.delete(id) },
      isStarted: (id: number) => live.has(id),
    },
  }
}

test('holds one idle-sleep blocker while an agent works and releases it when the work ends', async () => {
  const b = blocker()
  let working = true
  const reports: [string, number | undefined][] = []
  const keepAwake = createKeepAwake({ powerSaveBlocker: b.powerSaveBlocker, working: async () => working,
    report: (outcome, heldMs) => reports.push([outcome, heldMs]), now: () => 1000 })
  await keepAwake.check()
  await keepAwake.check()
  expect(b.types).toEqual(['prevent-app-suspension'])
  expect(b.live.size).toBe(1)
  working = false
  await keepAwake.check()
  expect(b.live.size).toBe(0)
  expect(keepAwake.holding()).toBe(false)
  expect(reports).toEqual([['started', undefined], ['ready', 0]])
})

test('a broker that cannot answer never keeps the computer awake', async () => {
  const b = blocker()
  let fail = false
  const keepAwake = createKeepAwake({ powerSaveBlocker: b.powerSaveBlocker,
    working: async () => { if (fail) throw new Error('Desktop is still starting'); return true } })
  await keepAwake.check()
  expect(b.live.size).toBe(1)
  fail = true
  await keepAwake.check()
  expect(b.live.size).toBe(0)
})

test('stopping releases the hold and concurrent checks share one broker read', async () => {
  const b = blocker()
  let reads = 0
  const keepAwake = createKeepAwake({ powerSaveBlocker: b.powerSaveBlocker, working: async () => { reads++; return true } })
  await Promise.all([keepAwake.check(), keepAwake.check()])
  expect(reads).toBe(1)
  keepAwake.stop()
  expect(b.live.size).toBe(0)
})
