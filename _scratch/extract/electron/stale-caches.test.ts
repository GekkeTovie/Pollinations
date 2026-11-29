import { expect, test } from 'bun:test'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'

const require_ = createRequire(import.meta.url)
const { ASIDE_SUFFIX, REBUILDABLE_CACHES, clearStaleCaches, versionChanged } = require_(
  './stale-caches.cjs',
)
const { recordTransition, readTransition } = require_('./build-identity.cjs')

function profileDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'freebuff-caches-'))
  const write = (rel: string, body = 'x') => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
    fs.writeFileSync(path.join(dir, rel), body)
  }
  return { dir, write }
}

test('only the first launch of a new version clears', () => {
  const { dir } = profileDir()
  try {
    const file = path.join(dir, 'state.json.build-transition.json')
    // what main.cjs does: read the record, then rewrite it for this launch
    const launch = (version: string) => {
      const changed = versionChanged(readTransition(file), version)
      recordTransition(file, version, null)
      return changed
    }
    expect(launch('0.0.198')).toBe(true) // no record yet: a new install, or one from before it
    expect(launch('0.0.198')).toBe(false)
    expect(launch('0.0.199')).toBe(true)
    expect(launch('0.0.199')).toBe(false)
    expect(versionChanged({}, '')).toBe(false)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('clears the four rebuildable caches and never the profile', async () => {
  const { dir, write } = profileDir()
  try {
    for (const name of REBUILDABLE_CACHES) write(`${name}/data_0`)
    const kept = [
      'Local Storage/leveldb/000003.log',
      'IndexedDB/https_freebuff.com_0.indexeddb.leveldb/LOG',
      'Preferences',
      'Cookies',
      'Session Storage/LOG',
      'Cache/Cache_Data/index',
      'pending-update.json',
    ]
    for (const rel of kept) write(rel)
    const lines: string[] = []
    const cleared = await clearStaleCaches({ userData: dir, log: (line: string) => lines.push(line) })

    expect(cleared).toEqual(REBUILDABLE_CACHES)
    for (const name of REBUILDABLE_CACHES) {
      expect(fs.existsSync(path.join(dir, name))).toBe(false)
      expect(fs.existsSync(path.join(dir, name + ASIDE_SUFFIX))).toBe(false)
    }
    for (const rel of kept) expect(fs.existsSync(path.join(dir, rel))).toBe(true)
    expect(lines).toEqual([
      '[caches] new app version: cleared GPUCache, Code Cache, DawnGraphiteCache, DawnWebGPUCache',
    ])
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('a cache that cannot be moved is left and logged, and the rest still clear', async () => {
  const { dir, write } = profileDir()
  try {
    write('GPUCache/data_0')
    write('Code Cache/js/index')
    // left behind by a launch that could not finish removing it
    write(`Code Cache${ASIDE_SUFFIX}/old`)
    const lines: string[] = []
    const locked = {
      ...fs,
      renameSync: (from: string, to: string) => {
        if (from.endsWith('GPUCache')) throw Object.assign(new Error('busy'), { code: 'EBUSY' })
        fs.renameSync(from, to)
      },
    }
    const cleared = await clearStaleCaches({ userData: dir, fsImpl: locked, log: (l: string) => lines.push(l) })
    expect(cleared).toEqual(['Code Cache'])
    expect(fs.existsSync(path.join(dir, 'GPUCache/data_0'))).toBe(true)
    expect(fs.existsSync(path.join(dir, 'Code Cache'))).toBe(false)
    expect(fs.existsSync(path.join(dir, `Code Cache${ASIDE_SUFFIX}`))).toBe(false)
    expect(lines).toEqual([
      '[caches] could not clear GPUCache: EBUSY',
      '[caches] new app version: cleared Code Cache',
    ])
    // nothing there: one line, nothing thrown
    lines.length = 0
    fs.rmSync(path.join(dir, 'GPUCache'), { recursive: true })
    expect(await clearStaleCaches({ userData: dir, log: (l: string) => lines.push(l) })).toEqual([])
    expect(lines).toEqual(['[caches] new app version: no rebuildable caches to clear'])
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
