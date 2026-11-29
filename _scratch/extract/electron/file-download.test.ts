import { afterEach, expect, test } from 'bun:test'
import { mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const { downloadThreadFile, downloadName } = require('./file-download.cjs')
const roots: string[] = []
afterEach(async () => { await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))) })
async function fixture(fetchImpl: typeof fetch) {
  const downloads = await mkdtemp(join(tmpdir(), 'file-download-'))
  roots.push(downloads)
  return { downloads, save: (path: string) => downloadThreadFile({ threadId: 'chat', path }, { downloads, appUrl: 'http://127.0.0.1:4242/', token: 'launch', fetchImpl }) }
}
test('native download streams exact binary bytes to Downloads and preserves existing names', async () => {
  const bytes = new Uint8Array([0, 255, 128, 10, 13])
  const f = await fixture((async (url, options) => {
    expect(new URL(String(url)).pathname).toBe('/api/thread/chat/file-download')
    expect(new URL(String(url)).searchParams.get('path')).toBe('nested/report.bin')
    expect(new Headers(options?.headers).get('x-freebuff-launch-id')).toBe('launch')
    expect(options?.redirect).toBe('error')
    return new Response(bytes, { headers: { 'content-length': String(bytes.length) } })
  }) as typeof fetch)
  await writeFile(join(f.downloads, 'report.bin'), 'keep')
  await symlink(join(f.downloads, 'report.bin'), join(f.downloads, 'report (1).bin'))
  expect(await f.save('nested/report.bin')).toEqual({ filename: 'report (2).bin' })
  expect(await readFile(join(f.downloads, 'report (2).bin'))).toEqual(Buffer.from(bytes))
  expect(await readFile(join(f.downloads, 'report.bin'), 'utf8')).toBe('keep')
})
test('failed, truncated and rejected downloads leave no partial file', async () => {
  for (const response of [
    () => new Response('short', { headers: { 'content-length': '100' } }),
    () => new Response(new ReadableStream({ pull(c) { c.error(new Error('connection lost')) } })),
    () => Response.json({ error: 'Cloud workspace not ready' }, { status: 409 }),
  ]) {
    const f = await fixture((async () => response()) as typeof fetch)
    await expect(f.save('file.bin')).rejects.toThrow()
    expect(await readdir(f.downloads)).toEqual([])
  }
})
test('empty files work and native filenames are portable basenames', async () => {
  const f = await fixture((async () => new Response(null, { headers: { 'content-length': '0' } })) as typeof fetch)
  expect(await f.save('folder/empty.txt')).toEqual({ filename: 'empty.txt' })
  expect((await readFile(join(f.downloads, 'empty.txt'))).length).toBe(0)
  expect(downloadName('../CON.txt')).toBe('_CON.txt')
  expect(downloadName('folder\\file:name?.txt')).toBe('file_name_.txt')
  expect(downloadName('../..')).toBe('download')
  expect(Buffer.byteLength(downloadName('é'.repeat(500)))).toBeLessThanOrEqual(180)
})
