import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readBuildSha, readTransition, recordTransition } from './build-identity.cjs'

test('upgrade identity survives relaunch and distinguishes equal-version builds', () => {
  const dir = mkdtempSync(join(tmpdir(), 'build-identity-'))
  try {
    const file = join(dir, 'transition.json')
    const first = recordTransition(file, '0.0.192', 'a'.repeat(40))
    expect(first.previousVersion).toBeNull()
    const second = recordTransition(file, '0.0.192', 'b'.repeat(40))
    expect(second).toMatchObject({ previousVersion: '0.0.192', previousBuildSha: 'a'.repeat(40), currentBuildSha: 'b'.repeat(40) })
    expect(recordTransition(file, '0.0.192', 'b'.repeat(40))).toEqual(second)
    expect(readTransition(file)).toEqual(second)
    writeFileSync(file, JSON.stringify({ commitSha: 'secret', previousVersion: '/Users/private' }))
    expect(readBuildSha(file)).toBeNull()
    expect(readTransition(file).previousVersion).toBeNull()
    expect(recordTransition(join(dir, 'missing', 'state'), '1.0.0', null).currentVersion).toBe('1.0.0')
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
