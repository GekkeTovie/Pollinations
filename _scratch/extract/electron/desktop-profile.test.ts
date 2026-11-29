import { describe, expect, test } from 'bun:test'

import { join } from 'node:path'

import * as orchestrator from '../src/server/repo/desktop-profile'

const electron = require('./desktop-profile.cjs')

const HOME = '/Users/dev'
const REAL = '/Users/dev/.config/freebuff-desktop/state.json'
const DEV = '/Users/dev/.config/freebuff-desktop-dev/state.json'

// Electron decides the profile and hands it to the orchestrator, but dev:web and app:server start the
// orchestrator alone. Both copies of the rule run every case, so neither can drift from the other.
for (const [side, impl] of [
  ['electron', electron],
  ['orchestrator', orchestrator],
] as const) {
  describe(`${side} resolveStatePath`, () => {
    test('the installed app opens the real profile by default', () => {
      expect(impl.resolveStatePath({ packaged: true, home: HOME })).toEqual({ statePath: REAL, refused: null })
    })

    test('the installed app honours an explicit profile (the packaged e2e runs one)', () => {
      expect(impl.resolveStatePath({ override: '/tmp/p/state.json', packaged: true, home: HOME })).toEqual({
        statePath: '/tmp/p/state.json',
        refused: null,
      })
    })

    test('a source build defaults to its own dev profile', () => {
      expect(impl.resolveStatePath({ packaged: false, home: HOME })).toEqual({ statePath: DEV, refused: null })
      expect(impl.resolveStatePath({ override: '  ', packaged: false, home: HOME })).toEqual({
        statePath: DEV,
        refused: null,
      })
    })

    test('a source build honours any other explicit profile', () => {
      expect(impl.resolveStatePath({ override: '/tmp/p/state.json', packaged: false, home: HOME })).toEqual({
        statePath: '/tmp/p/state.json',
        refused: null,
      })
    })

    test('a source build refuses the real profile, however it is spelled, and says which it refused', () => {
      // the installed app exports this exact path to every agent shell it starts
      for (const override of [REAL, '/Users/dev/.config/./freebuff-desktop/state.json', `${REAL}  `]) {
        expect(impl.resolveStatePath({ override, packaged: false, home: HOME })).toEqual({
          statePath: DEV,
          refused: REAL,
        })
      }
    })
  })
}

test('a source build keeps its Electron profile beside its state file', () => {
  expect(electron.sourceUserDataDir(DEV)).toBe(`${DEV}.electron`)
  expect(electron.sourceUserDataDir('/tmp/p/state.json')).toBe('/tmp/p/state.json.electron')
})

test('the orchestrator under test runs from source', () => {
  expect(orchestrator.RUNNING_FROM_SOURCE).toBe(true)
})

describe('worktreesDirName', () => {
  test('the real profile keeps the directory every installed release sweeps', () => {
    expect(orchestrator.isRealProfile(REAL, HOME)).toBe(true)
    expect(orchestrator.worktreesDirName(REAL, HOME)).toBe('worktrees')
  })

  test('every other profile gets its own, stable per profile', () => {
    const dev = orchestrator.worktreesDirName(DEV, HOME)
    const other = orchestrator.worktreesDirName('/tmp/p/state.json', HOME)
    expect(orchestrator.isRealProfile(DEV, HOME)).toBe(false)
    expect(dev).toMatch(/^worktrees-[0-9a-f]{8}$/)
    expect(other).toMatch(/^worktrees-[0-9a-f]{8}$/)
    expect(dev).not.toBe(other)
    expect(orchestrator.worktreesDirName(DEV, HOME)).toBe(dev)
  })

  test('new worktrees share ~/.freebuff/worktrees, each claimed by its own profile', () => {
    const real = orchestrator.worktreeCheckouts(REAL, HOME)
    const dev = orchestrator.worktreeCheckouts(DEV, HOME)
    expect(real.dir).toBe(join(HOME, '.freebuff', 'worktrees'))
    expect(dev.dir).toBe(real.dir)
    expect(real.owner).toBe('installed')
    expect(dev.owner).toMatch(/^profile-[0-9a-f]{8}$/)
    expect(orchestrator.worktreeCheckouts(DEV, HOME).owner).toBe(dev.owner)
    expect(orchestrator.worktreeCheckouts('/tmp/p/state.json', HOME).owner).not.toBe(dev.owner)
  })
})
