'use strict'

const id = (value) => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value)
const scopeId = (value) => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,120}$/.test(value)

function terminalRequest(input) {
  if (!input || !scopeId(input.projectId) || !scopeId(input.threadId) || !id(input.sessionId) || input.sessionId.startsWith('sponsored-')) throw new Error('Invalid terminal scope')
  if (input.source !== undefined && input.source !== 'local-history') throw new Error('Invalid terminal source')
  const result = { projectId: input.projectId, threadId: input.threadId, sessionId: input.sessionId, operation: input.operation,
    ...(input.source ? { source: input.source } : {}) }
  if (!['attach', 'read', 'input', 'resize', 'detach', 'close'].includes(input.operation)) throw new Error('Invalid terminal operation')
  if (input.resumeGeneration !== undefined) {
    if (input.operation !== 'attach' || !id(input.resumeGeneration)) throw new Error('Invalid terminal resume generation')
    result.resumeGeneration = input.resumeGeneration
  }
  if (['read', 'input', 'resize', 'detach'].includes(input.operation)) {
    if (!id(input.viewerId)) throw new Error('Invalid terminal view')
    result.viewerId = input.viewerId
  }
  if (['input', 'resize'].includes(input.operation)) {
    if (!id(input.generation)) throw new Error('Invalid terminal generation')
    result.generation = input.generation
  }
  if (input.operation === 'input') {
    if (typeof input.data !== 'string' || Buffer.byteLength(input.data) > 16 * 1024) throw new Error('Terminal input is too large')
    result.data = input.data
  }
  if (input.operation === 'resize' || (input.operation === 'attach' && (input.cols !== undefined || input.rows !== undefined))) {
    if (!Number.isInteger(input.cols) || !Number.isInteger(input.rows) || input.cols < 2 || input.cols > 500 || input.rows < 1 || input.rows > 200) throw new Error('Invalid terminal dimensions')
    result.cols = input.cols; result.rows = input.rows
  }
  return result
}

/** A hosted window owns viewers, never the lifetime of the shared PTY. */
function createHostedTerminal({ request, isCurrent }) {
  const viewers = new Map()
  let closed = false
  const detach = (scope) => request({ ...scope, operation: 'detach' }).catch(() => {})
  return {
    async request(value) {
      if (closed || !isCurrent()) throw new Error('Workspace closed during the request')
      const input = terminalRequest(value)
      if (input.viewerId) {
        const owner = viewers.get(input.viewerId)
        if (!owner || owner.source !== input.source || owner.projectId !== input.projectId || owner.threadId !== input.threadId || owner.sessionId !== input.sessionId) throw new Error('Unknown terminal view')
      }
      let result
      try { result = await request(input) }
      catch (error) {
        if (input.viewerId) { viewers.delete(input.viewerId); void detach(input) }
        throw error
      }
      if (input.operation === 'attach' && result?.viewerId) {
        const scope = { projectId: input.projectId, threadId: input.threadId, sessionId: input.sessionId, viewerId: result.viewerId,
          ...(input.source ? { source: input.source } : {}) }
        if (closed || !isCurrent()) { await detach(scope); throw new Error('Workspace closed during the request') }
        if (!result.closed) viewers.set(result.viewerId, scope)
      }
      if (input.operation === 'detach' || result?.closed) viewers.delete(input.viewerId)
      if (closed || !isCurrent()) throw new Error('Workspace closed during the request')
      return result
    },
    close() {
      closed = true
      for (const scope of viewers.values()) void detach(scope)
      viewers.clear()
    },
  }
}

module.exports = { terminalRequest, createHostedTerminal }
