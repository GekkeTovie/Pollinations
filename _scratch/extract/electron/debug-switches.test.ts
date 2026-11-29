import { describe, expect, test } from 'bun:test'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { hasRemoteDebuggingSwitch } = require('./debug-switches.cjs') as {
  hasRemoteDebuggingSwitch(argv: string[]): boolean
}

describe('hasRemoteDebuggingSwitch', () => {
  test('flags every spelling Chromium accepts', () => {
    for (const arg of [
      '--remote-debugging-port=9222',
      '--remote-debugging-port',
      '--remote-debugging-pipe',
      '--remote-debugging-address=0.0.0.0',
      '-remote-debugging-port=9222',
      '/remote-debugging-port=9222',
      '--Remote-Debugging-Port=9222',
    ]) {
      expect(hasRemoteDebuggingSwitch(['/Applications/Freebuff.app/Contents/MacOS/Freebuff', arg])).toBe(true)
    }
  })

  test('leaves ordinary launches alone', () => {
    expect(hasRemoteDebuggingSwitch(['/opt/Freebuff/freebuff'])).toBe(false)
    expect(hasRemoteDebuggingSwitch(['/opt/Freebuff/freebuff', '--no-sandbox', 'file.txt'])).toBe(false)
    expect(hasRemoteDebuggingSwitch(['/opt/Freebuff/freebuff', '--remote-debugging-portal'])).toBe(false)
  })
})
