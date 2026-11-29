import { afterEach, expect, test } from 'bun:test'
import * as fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const { createDisplayCacheReset } = require('./display-cache-reset.cjs') as {
  createDisplayCacheReset: (options: { userData: string; fs: typeof fs }) => {
    clear(sessions: Array<{ clearCache(): Promise<void>; clearCodeCaches(o: object): Promise<void> }>): Promise<{ ok: boolean; undoRef?: string }>
    undo(): { ok: boolean; message: string }
    applyAtStartup(): 'reset' | 'restored' | null
    scheduleAfterGpuCrash(now?: number): boolean
  }
}

const dirs: string[] = []
afterEach(() => { for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true }) })
function profile() {
  const dir = fs.mkdtempSync(join(tmpdir(), 'fb-display-cache-'))
  dirs.push(dir)
  fs.mkdirSync(join(dir, 'GPUCache'))
  fs.writeFileSync(join(dir, 'GPUCache', 'data_0'), 'old')
  return dir
}

test('clears sessions now, moves graphics caches aside at the next start, and undoes on the one after', async () => {
  const userData = profile()
  const reset = createDisplayCacheReset({ userData, fs })
  const cleared: string[] = []
  const result = await reset.clear([{ clearCache: async () => { cleared.push('cache') }, clearCodeCaches: async () => { cleared.push('code') } }])
  expect(result).toMatchObject({ ok: true, undoRef: 'native:display-caches' })
  expect(cleared).toEqual(['cache', 'code'])
  expect(fs.existsSync(join(userData, 'GPUCache'))).toBe(true)

  expect(reset.applyAtStartup()).toBe('reset')
  expect(fs.existsSync(join(userData, 'GPUCache'))).toBe(false)
  expect(fs.readFileSync(join(userData, 'display-cache-backup', 'GPUCache', 'data_0'), 'utf8')).toBe('old')
  expect(reset.applyAtStartup()).toBeNull()

  fs.mkdirSync(join(userData, 'GPUCache'))
  expect(reset.undo().ok).toBe(true)
  expect(reset.applyAtStartup()).toBe('restored')
  expect(fs.readFileSync(join(userData, 'GPUCache', 'data_0'), 'utf8')).toBe('old')
})

test('undo before the restart cancels the reset', async () => {
  const userData = profile()
  const reset = createDisplayCacheReset({ userData, fs })
  await reset.clear([])
  expect(reset.undo().message).toContain('Cancelled')
  expect(reset.applyAtStartup()).toBeNull()
  expect(fs.existsSync(join(userData, 'GPUCache', 'data_0'))).toBe(true)
})

// Diagnose offered "Clear display caches" as a button; a crashed GPU process now asks for it itself.
test('a GPU crash moves the graphics caches aside at the next start, at most once a day', () => {
  const userData = profile()
  const reset = createDisplayCacheReset({ userData, fs })
  const day = 24 * 60 * 60 * 1000
  expect(reset.scheduleAfterGpuCrash(1_000)).toBe(true)
  expect(reset.scheduleAfterGpuCrash(2_000)).toBe(false)
  expect(reset.applyAtStartup()).toBe('reset')
  expect(fs.existsSync(join(userData, 'GPUCache'))).toBe(false)
  expect(fs.readFileSync(join(userData, 'display-cache-backup', 'GPUCache', 'data_0'), 'utf8')).toBe('old')
  // another crash the same day leaves the rebuilt caches alone; one the next day clears them again
  fs.mkdirSync(join(userData, 'GPUCache'))
  expect(reset.scheduleAfterGpuCrash(1_000 + day - 1)).toBe(false)
  expect(reset.applyAtStartup()).toBeNull()
  expect(reset.scheduleAfterGpuCrash(1_000 + day)).toBe(true)
  expect(reset.applyAtStartup()).toBe('reset')
})
