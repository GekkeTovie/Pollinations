import { describe, expect, test } from 'bun:test'
const { terminalRequest, createHostedTerminal } = require('./hosted-terminal.cjs')
const scope = { projectId: 'project', threadId: 'thread', sessionId: 'right' }

describe('hosted terminal native boundary', () => {
  test('whitelists selectors and bounded PTY input without renderer authority fields', () => {
    expect(terminalRequest({ ...scope, operation: 'attach', accountId: 'forged', cwd: '/etc', token: 'secret' })).toEqual({ ...scope, operation: 'attach' })
    for (const request of [
      { ...scope, operation: 'spawn', command: 'sh' },
      { ...scope, operation: 'attach', sessionId: 'sponsored-owned' },
      { ...scope, operation: 'attach', threadId: '../thread' },
      { ...scope, operation: 'input', viewerId: 'viewer', generation: 'gen', data: 'é'.repeat(10_000) },
      { ...scope, operation: 'resize', viewerId: 'viewer', generation: 'gen', cols: 80, rows: 201 },
    ]) expect(() => terminalRequest(request)).toThrow()
  })
  test('forwards only a valid attach resume generation', () => {
    expect(terminalRequest({ ...scope, operation: 'attach', resumeGeneration: 'existing-generation' }))
      .toEqual({ ...scope, operation: 'attach', resumeGeneration: 'existing-generation' })
    for (const resumeGeneration of ['', '../generation', 42, 'g'.repeat(129)])
      expect(() => terminalRequest({ ...scope, operation: 'attach', resumeGeneration })).toThrow('resume generation')
    expect(() => terminalRequest({ ...scope, operation: 'close', resumeGeneration: 'generation' })).toThrow('resume generation')
  })
  test('only the owning window can read a viewer; closing detaches without closing PTYs', async () => {
    const calls: any[] = []
    const host = createHostedTerminal({ isCurrent: () => true, request: async (input: any) => { calls.push(input); return input.operation === 'attach' ? { viewerId: 'viewer', frames: [] } : {} } })
    await expect(host.request({ ...scope, operation: 'read', viewerId: 'foreign' })).rejects.toThrow('Unknown')
    await host.request({ ...scope, operation: 'attach' })
    await expect(host.request({ ...scope, threadId: 'other', operation: 'read', viewerId: 'viewer' })).rejects.toThrow('Unknown')
    host.close()
    expect(calls.at(-1)).toEqual({ ...scope, viewerId: 'viewer', operation: 'detach' })
    expect(calls.some((input) => input.operation === 'close')).toBe(false)
  })
  test('a window closing during attach cleans up the returned viewer', async () => {
    let resolve!: (value: unknown) => void
    const calls: any[] = []
    const host = createHostedTerminal({ isCurrent: () => true, request: async (input: any) => { calls.push(input); return input.operation === 'attach' ? new Promise((done) => { resolve = done }) : {} } })
    const pending = host.request({ ...scope, operation: 'attach' })
    host.close()
    resolve({ viewerId: 'viewer', frames: [] })
    await expect(pending).rejects.toThrow('closed')
    expect(calls.at(-1)).toEqual({ ...scope, viewerId: 'viewer', operation: 'detach' })
  })
})

test('local-history terminal viewers retain their source and cannot be addressed as cloud viewers', async () => {
  const calls: any[] = []
  const local = { ...scope, source: 'local-history' }
  const host = createHostedTerminal({ isCurrent: () => true, request: async (input: any) => {
    calls.push(input)
    return input.operation === 'attach' ? { viewerId: 'local-viewer', frames: [] } : {}
  } })
  expect(() => terminalRequest({ ...scope, source: 'forged', operation: 'attach' })).toThrow('source')
  await host.request({ ...local, operation: 'attach' })
  await expect(host.request({ ...scope, operation: 'read', viewerId: 'local-viewer' })).rejects.toThrow('Unknown')
  host.close()
  expect(calls.at(-1)).toEqual({ ...local, viewerId: 'local-viewer', operation: 'detach' })
})
