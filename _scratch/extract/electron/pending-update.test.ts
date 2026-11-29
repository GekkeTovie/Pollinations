import { expect, test } from 'bun:test'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'

const require_ = createRequire(import.meta.url)
const {
  atLaunch,
  compareVersions,
  downloaded,
  installStarted,
  readPending,
  writePending,
} = require_('./pending-update.cjs')

test('versions order as releases and -test.N builds do', () => {
  expect(compareVersions('0.0.199', '0.0.198')).toBe(1)
  expect(compareVersions('0.0.99', '0.0.198')).toBe(-1)
  expect(compareVersions('0.1.0', '0.0.999')).toBe(1)
  expect(compareVersions('0.0.199', '0.0.199')).toBe(0)
  // a prerelease comes before its release
  expect(compareVersions('0.0.199-test.1', '0.0.199')).toBe(-1)
  expect(compareVersions('0.0.199-test.2', '0.0.199-test.1')).toBe(1)
  expect(compareVersions('0.0.199-test.10', '0.0.199-test.9')).toBe(1)
  expect(compareVersions('dev', '0.0.199')).toBeNull()
})

test('a download of the same version keeps its launch attempts; another starts over', () => {
  const tried = { version: '0.0.199', from: '0.0.198', launchAttempts: 1 }
  expect(downloaded(tried, { version: '0.0.199', from: '0.0.198' })).toEqual(tried)
  expect(downloaded(tried, { version: '0.0.200', from: '0.0.198' })).toEqual({
    version: '0.0.200',
    from: '0.0.198',
    launchAttempts: 0,
  })
  expect(downloaded(null, { version: '0.0.199', from: '0.0.198' }).launchAttempts).toBe(0)
  expect(installStarted(null, { via: 'restart', at: 1 })).toBeNull()
})

test('a launch installs a newer download once, and never an older or equal one', () => {
  const record = { version: '0.0.199', from: '0.0.198', launchAttempts: 0 }
  expect(atLaunch(null, '0.0.198')).toEqual({ next: null, install: false, report: null })
  expect(atLaunch(record, '0.0.198')).toEqual({
    next: { ...record, launchAttempts: 1 },
    install: true,
    report: null,
  })
  expect(atLaunch({ ...record, launchAttempts: 1 }, '0.0.198')).toEqual({
    next: { ...record, launchAttempts: 1 },
    install: false,
    report: null,
  })
  // installed, or replaced by something newer from the website
  expect(atLaunch(record, '0.0.199')).toEqual({ next: null, install: false, report: null })
  expect(atLaunch(record, '0.0.200').next).toBeNull()
})

test('the launch after an install started says how it went, once', () => {
  const at = 1_000_000
  const started = { version: '0.0.199', from: '0.0.198', launchAttempts: 0, started: { via: 'restart', at } }
  const later = at + 125_000
  expect(atLaunch(started, '0.0.199', later).report).toEqual({
    outcome: 'installed',
    via: 'restart',
    from_version: '0.0.198',
    to_version: '0.0.199',
    minutes: 2,
  })
  expect(atLaunch(started, '0.0.200', later).report?.outcome).toBe('superseded')
  const failed = atLaunch(started, '0.0.198', later)
  expect(failed.report?.outcome).toBe('not_installed')
  // the next record has no `started`, so the following launch reports nothing
  expect(failed.next).toEqual({ version: '0.0.199', from: '0.0.198', launchAttempts: 1 })
  expect(atLaunch(failed.next, '0.0.198', later).report).toBeNull()
})

test('the record round-trips, and anything else on disk reads as none', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'freebuff-pending-'))
  try {
    const file = path.join(dir, 'pending-update.json')
    expect(readPending(file)).toBeNull()
    const record = { version: '0.0.199', from: '0.0.198', launchAttempts: 1, started: { via: 'launch', at: 5 } }
    writePending(file, record)
    expect(readPending(file)).toEqual(record)

    fs.writeFileSync(file, JSON.stringify({ version: '../evil', launchAttempts: 0 }))
    expect(readPending(file)).toBeNull()
    fs.writeFileSync(file, '{not json')
    expect(readPending(file)).toBeNull()
    // a bad field is dropped rather than trusted
    fs.writeFileSync(
      file,
      JSON.stringify({ version: '0.0.199', from: 7, launchAttempts: -3, started: { via: 'shutdown', at: 1 } }),
    )
    expect(readPending(file)).toEqual({ version: '0.0.199', from: null, launchAttempts: 0 })

    writePending(file, null)
    expect(fs.existsSync(file)).toBe(false)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
