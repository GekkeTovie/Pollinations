'use strict'

const { browserScope } = require('./hosted-browser.cjs')

function relativePath(value, allowEmpty = false) {
  if (typeof value !== 'string' || value.length > 4096 || (!value && !allowEmpty) ||
      value.includes('\0') || value.includes('\\') || /^[a-z]:/i.test(value) ||
      (value && value.split('/').some(part => !part || part === '.' || part === '..')))
    throw new Error('Invalid project-relative path')
  return value
}

// Copy an exact allowlist. Renderer values cannot choose native accounts, roots or HTTP routes.
function filesRequest(input) {
  const scope = browserScope(input)
  if (input.operation === 'list') {
    if (input.query !== undefined && (typeof input.query !== 'string' || input.query.length > 512)) throw new Error('Invalid file search')
    return { ...scope, operation: 'list', directory: relativePath(input.directory ?? '', true),
      ...(input.query === undefined ? {} : { query: input.query }) }
  }
  const path = relativePath(input.path)
  if (input.operation === 'read') {
    if (typeof input.expanded !== 'boolean') throw new Error('Invalid file preview')
    return { ...scope, operation: 'read', path, expanded: input.expanded }
  }
  if (input.operation === 'save') {
    if (typeof input.content !== 'string' || Buffer.byteLength(input.content) > 512 * 1024 ||
        typeof input.revision !== 'string' || !/^[a-f0-9]{40,64}$/.test(input.revision)) throw new Error('Invalid file save')
    return { ...scope, operation: 'save', path, content: input.content, revision: input.revision }
  }
  if (input.operation === 'create' && ['file', 'directory'].includes(input.kind))
    return { ...scope, operation: 'create', path, kind: input.kind }
  if (input.operation === 'upload') {
    if (typeof input.data !== 'string' || input.data.length > Math.ceil(16 * 1024 * 1024 / 3) * 4 ||
        input.data.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(input.data)) throw new Error('Invalid file upload')
    return { ...scope, operation: 'upload', path, data: input.data }
  }
  if (input.operation === 'locate') return { ...scope, operation: 'locate', path }
  if (input.operation === 'media' || input.operation === 'download') {
    if (!Number.isSafeInteger(input.offset) || input.offset < 0) throw new Error('Invalid media offset')
    return { ...scope, operation: input.operation, path, offset: input.offset }
  }
  throw new Error('Unsupported file operation')
}

function gitRequest(input) {
  const context = browserScope(input)
  if (input.operation === 'summary') {
    if (typeof input.live !== 'boolean') throw new Error('Invalid Git summary')
    return { ...context, operation: 'summary', live: input.live }
  }
  // A PR the chat touched, read with this computer's `gh` (the Overview).
  if (input.operation === 'pullRequest') {
    if (typeof input.repository !== 'string' || !/^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9_.-]{1,100}$/.test(input.repository) ||
        input.repository.includes('..') || !Number.isSafeInteger(input.number) || input.number < 1)
      throw new Error('Invalid pull request')
    return { ...context, operation: 'pullRequest', repository: input.repository, number: input.number }
  }
  if (!['all', 'uncommitted'].includes(input.scope)) throw new Error('Invalid changes scope')
  if (input.operation === 'changes') return { ...context, operation: 'changes', scope: input.scope }
  if (input.operation === 'diff') {
    if (typeof input.untracked !== 'boolean') throw new Error('Invalid changes request')
    return { ...context, operation: 'diff', scope: input.scope,
      path: relativePath(input.path), untracked: input.untracked }
  }
  throw new Error('Unsupported Git operation')
}

// The Overview's background tasks: list them, or stop one by the CLI's own task id.
function tasksRequest(input) {
  const context = browserScope(input)
  if (input.operation === 'list') return { ...context, operation: 'list' }
  if (input.operation === 'stop') {
    if (typeof input.taskId !== 'string' || !/^[a-zA-Z0-9_.:-]{1,128}$/.test(input.taskId)) throw new Error('Invalid background task')
    return { ...context, operation: 'stop', taskId: input.taskId }
  }
  throw new Error('Unsupported background task operation')
}

const OPEN_TARGET_IDS = ['vscode', 'cursor', 'zed', 'terminal', 'file-manager', 'copy-path']

// A project without a chat opens its folder; a chat opens its own directory or a file in it.
function openInRequest(input) {
  if (!input || typeof input !== 'object' || !OPEN_TARGET_IDS.includes(input.targetId)) throw new Error('Invalid open target')
  if (input.threadId === undefined) {
    if (typeof input.projectId !== 'string' || !/^[a-zA-Z0-9_-]{1,120}$/.test(input.projectId) ||
        input.source !== undefined || input.path !== undefined || input.line !== undefined) throw new Error('Invalid project')
    return { projectId: input.projectId, targetId: input.targetId }
  }
  const scope = browserScope(input)
  if (input.line !== undefined && (input.path === undefined || !Number.isInteger(input.line) || input.line < 1 || input.line > 10_000_000))
    throw new Error('Invalid line number')
  return { ...scope, targetId: input.targetId,
    ...(input.path === undefined ? {} : { path: relativePath(input.path) }),
    ...(input.line === undefined ? {} : { line: input.line }) }
}

module.exports = { filesRequest, gitRequest, tasksRequest, openInRequest }
