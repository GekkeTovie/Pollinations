import { expect, test } from 'bun:test'
const {
  registerLocalConversations,
} = require('./hosted-local-conversations.cjs')
function fixture(options: Record<string, unknown> = {}) {
  const handlers = new Map<string, Function>()
  const state = { accountId: 'account', window: {} }
  const calls: Record<string, unknown>[] = []
  let trusted = true
  let consent = 0
  let dialogs = 0
  let duringDialog = () => {}
  registerLocalConversations({
    ipcMain: { handle: (name: string, fn: Function) => handlers.set(name, fn) },
    assertTrusted: (event: string) => {
      if (event !== 'top-frame' || !trusted) throw new Error('untrusted')
      return state
    },
    identity: async () => {
      if (!trusted) throw new Error('account changed')
    },
    localRequest: async (
      _operation: string,
      value: Record<string, unknown>,
    ) => {
      calls.push(value)
      return value.operation === 'elevation-read'
        ? { command: 'real command', cwd: '/native', reason: 'real reason' }
        : { ok: true }
    },
    dialog: {
      showMessageBox: async () => {
        dialogs++
        duringDialog()
        return { response: consent }
      },
      showOpenDialog: async () => {
        duringDialog()
        return { canceled: false, filePaths: ['/native/picked.png'] }
      },
    },
    ...options,
  })
  const call = (name: string, input?: unknown, event = 'top-frame') =>
    handlers.get(`hosted-workspace:${name}`)!(event, input)
  return {
    calls,
    dialogs: () => dialogs,
    call,
    allow: () => {
      consent = 1
    },
    duringDialog: (fn: () => void) => {
      duringDialog = fn
    },
    revoke: () => {
      trusted = false
    },
  }
}
const scope = { projectId: 'project', threadId: 'local-thread' }

test('native account verification exposes history without a dialog, and refuses untrusted frames', async () => {
  const t = fixture()
  await expect(
    t.call('local-history', { operation: 'projects' }),
  ).rejects.toThrow('signed-in Desktop')
  expect(t.calls).toEqual([])
  await expect(
    t.call('local-history-authorize', {}, 'subframe'),
  ).rejects.toThrow('untrusted')
  expect(await t.call('local-history-authorize')).toBe(true)
  expect(t.dialogs()).toBe(0)
  await t.call('local-history', { operation: 'projects' })
  expect(t.calls).toEqual([
    { operation: 'authorize', accountId: 'account' },
    { operation: 'projects', accountId: 'account' },
  ])
})

test('renderer cannot choose paths, account, grant, or elevation decision', async () => {
  const t = fixture()
  t.allow()
  await t.call('local-history-authorize')
  for (const input of [
    { operation: 'authorize' },
    { operation: 'attach', ...scope, paths: ['/secret'] },
    { operation: 'projects', accountId: 'other' },
    { operation: 'elevation-decide', ...scope, approved: true },
    { operation: 'elevation', ...scope, requestId: 'approval', approved: true },
    { operation: 'read', ...scope, path: '/secret' },
    { operation: 'constructor' },
  ])
    await expect(t.call('local-history', input)).rejects.toThrow()
  expect(t.calls).toHaveLength(1)
  await t.call('local-history', { operation: 'migrate', ...scope, priority: true, retry: true })
  expect(t.calls.at(-1)).toEqual({ operation: 'migrate', ...scope, priority: true, retry: true, accountId: 'account' })
  for (const operation of ['message', 'stop', 'runtime', 'model', 'effort', 'mode', 'question', 'elevation', 'pick-attachments'])
    await expect(t.call('local-history', { operation, ...scope })).rejects.toThrow('Unsupported')
})

test('a revoked account/window cannot start a migration', async () => {
  const t = fixture()
  await t.call('local-history-authorize')
  t.revoke()
  await expect(t.call('local-history', { operation: 'migrate', ...scope })).rejects.toThrow('untrusted')
  expect(t.calls).toHaveLength(1)
})

test('workspace preference export includes the current native interface size without changing native zoom or profile data', async () => {
  const nativeSize = 125
  let reads = 0
  const saved = { tabs: [], activeId: null, preferences: { advancedMode: true } }
  const operations: unknown[] = []
  const t = fixture({
    getInterfaceSize: () => { reads++; return nativeSize },
    localRequest: async (_operation: string, value: { operation: string }) => {
      operations.push(value.operation)
      return value.operation === 'workspace' ? saved : { ok: true }
    },
  })
  await t.call('local-history-authorize')
  expect(await t.call('local-history', { operation: 'workspace' })).toEqual({
    ...saved, preferences: { advancedMode: true, interfaceSize: 125 },
  })
  expect(saved.preferences).toEqual({ advancedMode: true })
  expect(nativeSize).toBe(125)
  expect(reads).toBe(1)
  expect(operations).toEqual(['authorize', 'workspace'])
  await expect(t.call('local-history', { operation: 'workspace', interfaceSize: 150 })).rejects.toThrow('Unexpected')
  expect(reads).toBe(1)
})


test('message search uses the existing read-only grant without another consent dialog', async () => {
  const t = fixture()
  await t.call('local-history-authorize')
  await t.call('local-history', { operation: 'search', projectId: 'project', query: 'message text' })
  expect(t.calls.at(-1)).toEqual({ operation: 'search', projectId: 'project', query: 'message text', accountId: 'account' })
  expect(t.dialogs()).toBe(0)
  await expect(t.call('local-history', { operation: 'search', projectId: 'project', query: 'text', path: '/private' })).rejects.toThrow()
})
