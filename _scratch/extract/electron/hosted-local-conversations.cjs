'use strict'

// No renderer URL, path, account, elevation decision or arbitrary HTTP operation crosses this boundary.
function registerLocalConversations({
  ipcMain,
  assertTrusted,
  identity,
  localRequest,
  getInterfaceSize,
}) {
  const authorized = new WeakSet()
  const fields = {
    projects: ['offset'],
    workspace: [],
    'save-workspace': ['tabs', 'activeId'],
    threads: ['projectId', 'offset'],
    search: ['projectId', 'query'],
    read: ['projectId', 'threadId', 'before', 'after'],
    migrate: ['projectId', 'threadId', 'priority', 'retry'],
    attachment: ['projectId', 'threadId', 'attachmentId'],
  }
  ipcMain.handle('hosted-workspace:local-history-authorize', async (event) => {
    const state = assertTrusted(event)
    await identity(state)
    assertTrusted(event, state)
    if (authorized.has(state)) return true
    await localRequest('local-conversations', {
      operation: 'authorize', accountId: state.accountId,
    })
    assertTrusted(event, state)
    authorized.add(state)
    return true
  })
  ipcMain.handle('hosted-workspace:local-history', async (event, input) => {
    const state = assertTrusted(event)
    if (!authorized.has(state))
      throw new Error('Open the signed-in Desktop workspace first')
    if (
      !input ||
      typeof input !== 'object' ||
      !Object.hasOwn(fields, input.operation)
    )
      throw new Error('Unsupported local conversation operation')
    const keys = fields[input.operation]
    if (
      Object.keys(input).some(
        (key) => key !== 'operation' && !keys.includes(key),
      )
    )
      throw new Error('Unexpected local conversation field')
    const request = Object.fromEntries(
      ['operation', ...keys]
        .filter((key) => input[key] !== undefined)
        .map((key) => [key, input[key]]),
    )
    const call = async (value) => {
      assertTrusted(event, state)
      const result = await localRequest('local-conversations', {
        ...value,
        accountId: state.accountId,
      })
      assertTrusted(event, state)
      return result
    }
    if (!['read', 'projects', 'threads', 'search'].includes(input.operation)) {
      await identity(state)
      assertTrusted(event, state)
    }
    const result = await call(request)
    if (input.operation === 'workspace' && result && getInterfaceSize) {
      // Native zoom belongs to main, not the Bun profile. Export its current value
      // once with the other legacy preferences; cloud initialization fills missing keys only.
      const interfaceSize = getInterfaceSize()
      if (Number.isInteger(interfaceSize) && interfaceSize >= 70 && interfaceSize <= 160)
        return { ...result, preferences: { ...result.preferences, interfaceSize } }
    }
    return result
  })
}
module.exports = { registerLocalConversations }
