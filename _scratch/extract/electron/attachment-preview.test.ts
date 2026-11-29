import { afterAll, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { ImagePreviewResult } from '../src/ui/bridge'

const { readImage } = createRequire(import.meta.url)('./attachment-preview.cjs') as {
  readImage: (path: string) => ImagePreviewResult
}
const root = mkdtempSync(join(tmpdir(), 'fb-preview-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

test('the preview size boundary is inclusive and exceeding it does not discard the attachment', () => {
  const file = join(root, 'large.png')
  writeFileSync(file, '')
  truncateSync(file, 10 * 1024 * 1024)
  const preview = readImage(file)
  expect(typeof preview).toBe('string')
  expect((preview as string).startsWith('data:image/png;base64,')).toBe(true)

  truncateSync(file, 10 * 1024 * 1024 + 1)
  expect(readImage(file)).toEqual({ error: 'too-large', maxBytes: 10 * 1024 * 1024 })
  expect(readFileSync(file).length).toBe(10 * 1024 * 1024 + 1)
})

test('missing files, directories, unsupported extensions and relative paths are not size-limit failures', () => {
  const directory = join(root, 'directory.png')
  mkdirSync(directory)
  const text = join(root, 'notes.txt')
  writeFileSync(text, 'notes')
  for (const file of [join(root, 'missing.png'), directory, text, 'relative.png']) {
    expect(readImage(file)).toBeNull()
  }
})
