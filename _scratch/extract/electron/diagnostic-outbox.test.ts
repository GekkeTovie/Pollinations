import { afterEach, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDiagnosticOutbox } from './diagnostic-outbox.cjs'
const dirs: string[] = []
afterEach(() => dirs.splice(0).forEach(dir => rmSync(dir, { recursive: true, force: true })))
const file = () => { const dir = mkdtempSync(join(tmpdir(), 'diagnostics-')); dirs.push(dir); return join(dir, 'outbox.json') }
const record = { event: 'desktop.workspace_shell', level: 'error', message: 'Desktop navigation failed', data: { stage: 'navigation' } }
test('failed delivery survives restart with the same event id and private file mode', async () => {
  const path = file()
  const first = createDiagnosticOutbox({ file: path, send: async () => false })
  first.enqueue(record)
  await first.flush()
  const saved = JSON.parse(readFileSync(path, 'utf8'))
  expect(saved).toHaveLength(1)
  expect(statSync(path).mode & 0o777).toBe(0o600)
  const delivered: any[] = []
  const restarted = createDiagnosticOutbox({ file: path, send: async rows => { delivered.push(...rows); return true } })
  await restarted.flush()
  expect(delivered[0].data.eventId).toBe(saved[0].id)
  expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual([])
})
test('backoff bounds retries and the queue evicts old records', async () => {
  let now = 100_000, calls = 0
  const path = file()
  const outbox = createDiagnosticOutbox({ file: path, now: () => now, send: async () => { calls++; return false } })
  for (let i = 0; i < 230; i++) outbox.enqueue(record)
  await outbox.flush()
  expect(JSON.parse(readFileSync(path, 'utf8'))).toHaveLength(200)
  await outbox.flush()
  expect(calls).toBe(1)
  now += 10_000
  await outbox.flush()
  expect(calls).toBe(2)
  now += 8 * 24 * 60 * 60_000
  await outbox.flush()
  expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual([])
})
test('each record keeps the account signed in when it was recorded', async () => {
  const path = file()
  const sent: { records: any[]; accounts: (string | null)[] }[] = []
  const outbox = createDiagnosticOutbox({ file: path, send: async (records, accounts) => { sent.push({ records, accounts }); return true } })
  outbox.enqueue(record, 'account-1')
  await outbox.flush()
  outbox.enqueue(record)
  await outbox.flush()
  expect(sent.flatMap(batch => batch.accounts)).toEqual(['account-1', null])
  expect(JSON.stringify(sent.flatMap(batch => batch.records))).not.toContain('account-1')
})
