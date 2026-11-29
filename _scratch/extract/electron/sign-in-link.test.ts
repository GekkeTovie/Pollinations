import { describe, expect, test } from 'bun:test'
import { createRequire } from 'node:module'

const require_ = createRequire(import.meta.url)
const { createSignInLinkHandler } = require_('./sign-in-link.cjs') as {
  createSignInLinkHandler: (surface: () => void) => {
    handle: (value: unknown) => boolean
    ready: () => void
  }
}
const { surfaceWindow } = require_('./surface-window.cjs')
const returnUrl = 'freebuff://auth/complete'

describe('browser sign-in return link', () => {
  test.each(['darwin', 'win32', 'linux'])('restores and surfaces the app on %s without a renderer event', platform => {
    const calls: string[] = []
    const links = createSignInLinkHandler(() => surfaceWindow({
      mainWindow: {
        isDestroyed: () => false,
        isMinimized: () => true,
        restore: () => calls.push('restore'),
        show: () => calls.push('show'),
        focus: () => calls.push('focus'),
      },
      threadWindows: new Map(),
      focusApp: () => calls.push('focusApp'),
      platform,
    }))
    links.ready()
    expect(links.handle(returnUrl)).toBe(true)
    expect(calls).toEqual(platform === 'darwin'
      ? ['restore', 'show', 'focus', 'focusApp']
      : ['restore', 'show', 'focus'])
  })

  test('a cold-launch link waits until the window is ready', () => {
    let surfaced = 0
    const links = createSignInLinkHandler(() => surfaced++)
    expect(links.handle(returnUrl)).toBe(true)
    expect(links.handle(returnUrl)).toBe(true)
    expect(surfaced).toBe(0)
    links.ready()
    expect(surfaced).toBe(1)
    links.ready()
    expect(surfaced).toBe(1)
    links.handle(returnUrl)
    expect(surfaced).toBe(2)
  })

  test('ordinary launches and other links do not become sign-in returns', () => {
    let surfaced = 0
    const links = createSignInLinkHandler(() => surfaced++)
    for (const value of [
      undefined, null, '', '/Applications/Freebuff.app',
      'https://freebuff.com/auth/complete', 'freebuff://auth/complete/extra',
      'freebuff://auth/complete?token=untrusted', 'freebuff://auth/complete#untrusted',
      'freebuff://user@auth/complete', 'freebuff://auth:123/complete',
      'freebuff://agentic-lab?skillId=test&version=1.0.0',
    ]) expect(links.handle(value)).toBe(false)
    links.ready()
    expect(surfaced).toBe(0)
  })
})
