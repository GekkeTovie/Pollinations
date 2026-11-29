import { describe, expect, test } from 'bun:test'
const { filesRequest, gitRequest, tasksRequest } = require('./hosted-project-tools.cjs')

const scope = { projectId: 'project', threadId: 'thread', source: 'local-history' }

describe('hosted Files and Git request boundary', () => {
  test('retains source while stripping native authority and unknown fields', () => {
    expect(filesRequest({ ...scope, operation: 'read', path: 'src/a.ts', expanded: false,
      accountId: 'other', cwd: '/private', grant: 'forged', token: 'forged' })).toEqual({
      ...scope, operation: 'read', path: 'src/a.ts', expanded: false,
    })
    expect(filesRequest({ ...scope, operation: 'locate', path: 'src/a.ts', cwd: '/private' })).toEqual({
      ...scope, operation: 'locate', path: 'src/a.ts',
    })
    expect(gitRequest({ ...scope, operation: 'changes', scope: 'all', cwd: '/private' })).toEqual({
      ...scope, operation: 'changes', scope: 'all',
    })
    expect(gitRequest({ ...scope, operation: 'summary', live: true, cwd: '/private', reference: 'main' })).toEqual({
      ...scope, operation: 'summary', live: true,
    })
    expect(() => gitRequest({ ...scope, operation: 'summary', live: 'yes' })).toThrow('Invalid Git summary')
    expect(gitRequest({ ...scope, operation: 'pullRequest', repository: 'CodebuffAI/freebuff-private', number: 12, cwd: '/private' })).toEqual({
      ...scope, operation: 'pullRequest', repository: 'CodebuffAI/freebuff-private', number: 12,
    })
    for (const [repository, number] of [['a/..', 1], ['a/b --repo c/d', 1], ['a/b', 0], ['a/b', '12']])
      expect(() => gitRequest({ ...scope, operation: 'pullRequest', repository, number })).toThrow('Invalid pull request')
  })

  test('rejects absolute, traversal, platform-specific and unbounded paths', () => {
    for (const path of ['/etc/passwd', '../secret', 'src/../secret', 'C:/secret', 'src\\secret', 'a\0b', 'x'.repeat(4097)]) {
      expect(() => filesRequest({ ...scope, operation: 'read', path, expanded: false })).toThrow()
      expect(() => filesRequest({ ...scope, operation: 'locate', path })).toThrow()
      expect(() => filesRequest({ ...scope, operation: 'download', path, offset: 0 })).toThrow()
      expect(() => gitRequest({ ...scope, operation: 'diff', scope: 'all', path, untracked: true })).toThrow()
    }
    expect(() => filesRequest({ ...scope, source: 'other', operation: 'list' })).toThrow()
  })

  test('download IPC keeps only scoped selectors and bounded byte offsets', () => {
    expect(filesRequest({ ...scope, operation: 'download', path: 'assets/data.bin', offset: 2048,
      cwd: '/private', token: 'forged', accountId: 'other', bytes: 999999 })).toEqual({
      ...scope, operation: 'download', path: 'assets/data.bin', offset: 2048,
    })
    for (const offset of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1, Number.NaN, Infinity, '0', undefined])
      expect(() => filesRequest({ ...scope, operation: 'download', path: 'a.bin', offset })).toThrow('Invalid media offset')
  })

  test('requires revisions, caps writes and exposes no arbitrary Git commands', () => {
    expect(() => filesRequest({ ...scope, operation: 'save', path: 'a', content: '', revision: '' })).toThrow()
    expect(() => filesRequest({ ...scope, operation: 'save', path: 'a', content: 'x'.repeat(512 * 1024 + 1), revision: 'a'.repeat(64) })).toThrow()
    expect(() => gitRequest({ ...scope, operation: 'exec', scope: 'all', command: 'reset --hard' })).toThrow()
  })
})

test('background task requests copy only the scope, the operation and a well-formed task id', () => {
  const scope = { projectId: 'p1', threadId: 't1' }
  expect(tasksRequest({ ...scope, operation: 'list', root: '/etc' })).toEqual({ ...scope, operation: 'list' })
  expect(tasksRequest({ ...scope, operation: 'stop', taskId: 'task_01.a:b-c' })).toEqual({
    ...scope,
    operation: 'stop',
    taskId: 'task_01.a:b-c',
  })
  expect(() => tasksRequest({ ...scope, operation: 'stop', taskId: '../x y' })).toThrow('Invalid background task')
  expect(() => tasksRequest({ ...scope, operation: 'stop' })).toThrow('Invalid background task')
  expect(() => tasksRequest({ ...scope, operation: 'kill' })).toThrow('Unsupported background task operation')
  expect(() => tasksRequest({ operation: 'list' })).toThrow()
})
