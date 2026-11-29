const { mkdir, open, unlink } = require('node:fs/promises')
const path = require('node:path')

function downloadName(relativePath) {
  let name = relativePath.split(/[\\/]/).pop().replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g, '_').replace(/[ .]+$/, '')
  if (!name || name === '.' || name === '..') name = 'download'
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) name = '_' + name
  while (Buffer.byteLength(name) > 180) name = Array.from(name).slice(0, -1).join('')
  return name
}

/** Only the trusted main process supplies the API origin and OS Downloads path.
 * Exclusive creation preserves existing downloads; failed transfers remove their partial file. */
async function downloadThreadFile({ threadId, path: relativePath }, { appUrl, token, downloads, fetchImpl = fetch }) {
  if (typeof threadId !== 'string' || !/^[\w-]{1,128}$/.test(threadId) ||
      typeof relativePath !== 'string' || !relativePath || relativePath.length > 4096 || relativePath.includes('\0'))
    throw new Error('Invalid file download')
  if (!appUrl) throw new Error('The app is still starting')
  const url = new URL(`api/thread/${encodeURIComponent(threadId)}/file-download`, appUrl)
  url.searchParams.set('path', relativePath)
  const response = await fetchImpl(url, {
    headers: token ? { 'x-freebuff-launch-id': token } : {},
    redirect: 'error',
    signal: AbortSignal.timeout(30 * 60_000),
  })
  if (!response.ok) {
    const error = await response.json().catch(() => null)
    throw new Error(error?.error || 'Could not download file')
  }
  let handle, target
  try {
    await mkdir(downloads, { recursive: true })
    const name = downloadName(relativePath)
    const ext = path.extname(name)
    const stem = name.slice(0, name.length - ext.length)
    for (let i = 0; i < 10_000; i++) {
      target = path.join(downloads, i ? `${stem} (${i})${ext}` : name)
      try { handle = await open(target, 'wx', 0o600); break }
      catch (error) { if (error.code !== 'EEXIST') throw error }
    }
    if (!handle) throw new Error('Too many downloads with this filename')
    let size = 0
    if (response.body) for await (const chunk of response.body) {
      for (let at = 0; at < chunk.length;) {
        const { bytesWritten } = await handle.write(chunk, at, chunk.length - at)
        if (!bytesWritten) throw new Error('Could not write the downloaded file')
        at += bytesWritten
        size += bytesWritten
      }
    }
    const expected = response.headers.get('content-length')
    if (expected !== null && size !== Number(expected)) throw new Error('The download was interrupted. Please try again.')
    await handle.close()
    handle = null
    return { filename: path.basename(target) }
  } catch (error) {
    if (handle) {
      await handle.close().catch(() => {})
      await unlink(target).catch(() => {})
    }
    await response.body?.cancel().catch(() => {})
    throw error
  }
}
module.exports = { downloadThreadFile, downloadName }
