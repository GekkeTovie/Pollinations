/**
 * `freebuff:apiToken` returns the secret that authorizes every orchestrator
 * `/api/` call, terminal included. Only the app's own top-level document may
 * receive it: these are the senders that must get `null` instead.
 */

import { describe, expect, test } from 'bun:test'
import { createRequire } from 'node:module'

const require_ = createRequire(import.meta.url)
const { apiTokenReply, isTrustedAppSender } = require_('./ipc-sender.cjs') as {
  apiTokenReply: (event: unknown, isAppUrl: (url: string) => boolean, token: string | null) => string | null
  isTrustedAppSender: (event: unknown, isAppUrl: (url: string) => boolean) => boolean
}

const APP = 'http://127.0.0.1:51234'
const isAppUrl = (url: string) => {
  try {
    return new URL(url).origin === APP
  } catch {
    return false
  }
}

function event(frameUrl: string, { subframe = false } = {}) {
  const mainFrame = { url: frameUrl }
  const senderFrame = subframe ? { url: frameUrl } : mainFrame
  return { senderFrame, sender: { mainFrame } }
}

describe('apiTokenReply', () => {
  test('hands the token to the app document', () => {
    expect(apiTokenReply(event(`${APP}/thread/1`), isAppUrl, 'secret')).toBe('secret')
  })

  test('refuses a top-level document on another origin', () => {
    expect(apiTokenReply(event('https://evil.example/'), isAppUrl, 'secret')).toBeNull()
    // same host, different port: another local server is not the app
    expect(apiTokenReply(event('http://127.0.0.1:8765/'), isAppUrl, 'secret')).toBeNull()
  })

  test('refuses a subframe, even one claiming the app origin', () => {
    expect(apiTokenReply(event(`${APP}/`, { subframe: true }), isAppUrl, 'secret')).toBeNull()
  })

  test('refuses when the frame is gone or unparseable', () => {
    expect(apiTokenReply({ senderFrame: null, sender: { mainFrame: null } }, isAppUrl, 'secret')).toBeNull()
    expect(apiTokenReply({}, isAppUrl, 'secret')).toBeNull()
    expect(apiTokenReply(event('not a url'), isAppUrl, 'secret')).toBeNull()
  })

  test('always replies with a value, never undefined (sendSync would hang)', () => {
    expect(apiTokenReply(event(`${APP}/`), isAppUrl, null)).toBeNull()
    expect(apiTokenReply(event('https://evil.example/'), isAppUrl, 'secret')).not.toBeUndefined()
  })
})

describe('isTrustedAppSender', () => {
  test('is false before the app origin is known', () => {
    expect(isTrustedAppSender(event(`${APP}/`), () => false)).toBe(false)
  })
})
