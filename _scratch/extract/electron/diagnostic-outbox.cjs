'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')

// Only sanitized diagnostic records belong here. Credentials are never persisted.
// Each row keeps the account signed in when it was recorded. Delivery authenticates a row only
// while that same account is signed in, so an account switch never attributes an earlier failure
// to the new user; every other row is sent anonymously.
function createDiagnosticOutbox({ file, send, now = Date.now }) {
  const limit = 200
  const maxAge = 7 * 24 * 60 * 60_000
  let rows = []
  let flushing = null
  let failures = 0
  let retryAt = 0
  try {
    if (fs.statSync(file).size <= 1024 * 1024) {
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (Array.isArray(saved)) rows = saved.filter(row => row && typeof row.id === 'string' &&
        Number.isFinite(row.at) && now() - row.at < maxAge && row.record?.data?.eventId === row.id).slice(-limit)
    }
  } catch { /* Missing/corrupt diagnostics never prevent startup. */ }
  function persist() {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
      fs.writeFileSync(file + '.tmp', JSON.stringify(rows), { mode: 0o600 })
      fs.chmodSync(file + '.tmp', 0o600)
      fs.renameSync(file + '.tmp', file)
    } catch { /* Keep the in-memory copy on a full/read-only disk. */ }
  }
  function flush() {
    if (flushing) return flushing
    if (now() < retryAt || !rows.length) return Promise.resolve()
    rows = rows.filter(row => now() - row.at < maxAge)
    const batch = rows.slice(0, 20)
    if (!batch.length) { persist(); return Promise.resolve() }
    flushing = Promise.resolve().then(() => send(batch.map(row => row.record), batch.map(row => typeof row.account === 'string' ? row.account : null))).then(ok => {
      if (!ok) throw new Error('Diagnostic delivery failed')
      const ids = new Set(batch.map(row => row.id))
      rows = rows.filter(row => !ids.has(row.id))
      failures = 0
      retryAt = 0
      persist()
    }).catch(() => {
      retryAt = now() + Math.min(5 * 60_000, 10_000 * 2 ** Math.min(failures++, 5))
    }).finally(() => { flushing = null })
    return flushing
  }
  return {
    flush,
    enqueue(record, account) {
      try {
        const id = randomUUID()
        const at = now()
        const row = { id, at, ...(typeof account === 'string' && account ? { account } : {}),
          record: { ...record, data: { ...record.data, eventId: id, occurredAt: new Date(at).toISOString() } } }
        if (Buffer.byteLength(JSON.stringify(row)) > 4500) return
        rows.push(row)
        rows = rows.slice(-limit)
        persist()
        void flush()
      } catch { /* Observability must not break work. */ }
    },
  }
}
module.exports = { createDiagnosticOutbox }
