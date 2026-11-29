import { describe, expect, test } from 'bun:test'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { announceUpdateRestart, postMutation, requestOrchestratorRestart, setLaunchCookie } = require('./orchestrator-request.cjs') as {
  requestOrchestratorRestart: (
    fetchImpl: typeof fetch,
    appUrl: string | null,
    launchId: string | null,
    timeoutMs?: number,
  ) => Promise<string>
  announceUpdateRestart: (
    fetchImpl: typeof fetch,
    appUrl: string | null,
    launchId: string | null,
    timeoutMs?: number,
  ) => Promise<boolean>
  postMutation: (
    fetchImpl: typeof fetch,
    url: URL,
    launchId: string | null,
    body: unknown,
  ) => Promise<unknown>
  setLaunchCookie: (
    cookies: { set(details: Record<string, unknown>): Promise<void> },
    port: number,
    launchId: string,
  ) => Promise<void>
}

describe('setLaunchCookie', () => {
  // The renderer's EventSource and terminal WebSocket cannot set a header, and the orchestrator
  // refuses every /api/ request without the secret: this cookie is how those two carry it.
  test('plants an HttpOnly, SameSite=Strict, /api-scoped session cookie named for the port', async () => {
    const set: Record<string, unknown>[] = []
    await setLaunchCookie({ set: async (details) => void set.push(details) }, 8787, 'secret')
    expect(set).toEqual([
      {
        url: 'http://127.0.0.1:8787/api/',
        name: 'freebuff_launch_8787',
        value: 'secret',
        path: '/api',
        httpOnly: true,
        secure: false,
        sameSite: 'strict',
      },
    ])
    // no expirationDate: a session cookie, gone with the app
    expect(set[0]).not.toHaveProperty('expirationDate')
  })
})

describe('postMutation', () => {
  test('authenticates a main-process mutation with the orchestrator launch id', async () => {
    let seen: { url: string; init?: RequestInit } | undefined
    const request = ((url: URL, init?: RequestInit) => {
      seen = { url: url.toString(), init }
      return Promise.resolve({})
    }) as typeof fetch

    await postMutation(
      request,
      new URL('http://127.0.0.1:8787/api/thread/t1/close'),
      'secret',
      {},
    )

    expect(seen).toEqual({
      url: 'http://127.0.0.1:8787/api/thread/t1/close',
      init: {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-freebuff-launch-id': 'secret',
        },
        body: '{}',
      },
    })
  })

  test('still works in dev when the orchestrator has no launch id', async () => {
    let headers: HeadersInit | undefined
    const request = ((_url: URL, init?: RequestInit) => {
      headers = init?.headers
      return Promise.resolve({})
    }) as typeof fetch

    await postMutation(request, new URL('http://127.0.0.1:8787/api/test'), null, {})

    expect(headers).toEqual({ 'content-type': 'application/json' })
  })
})

describe('announceUpdateRestart', () => {
  test('asks the orchestrator to hold its sessions, authenticated, and reports the answer', async () => {
    const seen: { url: string; launchId: unknown }[] = []
    const request = ((url: URL, init?: RequestInit) => {
      seen.push({
        url: url.toString(),
        launchId: (init?.headers as Record<string, string>)['x-freebuff-launch-id'],
      })
      return Promise.resolve(new Response('{}', { status: 200 }))
    }) as typeof fetch

    expect(await announceUpdateRestart(request, 'http://127.0.0.1:8787/', 'secret')).toBe(true)
    expect(seen).toEqual([
      { url: 'http://127.0.0.1:8787/api/app/restarting-for-update', launchId: 'secret' },
    ])
  })

  test('never holds up the quit: a refusal, a throw or a hang all resolve false', async () => {
    const refused = (() => Promise.resolve(new Response('', { status: 403 }))) as unknown as typeof fetch
    const thrown = (() => {
      throw new Error('ECONNREFUSED')
    }) as unknown as typeof fetch
    const hung = (() => new Promise(() => {})) as unknown as typeof fetch
    const url = 'http://127.0.0.1:8787/'

    expect(await announceUpdateRestart(refused, url, 'secret')).toBe(false)
    expect(await announceUpdateRestart(thrown, url, 'secret')).toBe(false)
    expect(await announceUpdateRestart(hung, url, 'secret', 5)).toBe(false)
    expect(await announceUpdateRestart(hung, null, 'secret')).toBe(false)
  })
})

describe('requestOrchestratorRestart', () => {
  test('asks the orchestrator to restart, authenticated, and names its answer', async () => {
    const seen: { url: string; launchId: unknown }[] = []
    const answering = (status: number) =>
      ((url: URL, init?: RequestInit) => {
        seen.push({ url: url.toString(), launchId: (init?.headers as Record<string, string>)['x-freebuff-launch-id'] })
        return Promise.resolve(new Response('{}', { status }))
      }) as typeof fetch
    const url = 'http://127.0.0.1:8787/'

    expect(await requestOrchestratorRestart(answering(200), url, 'secret')).toBe('restarting')
    expect(seen[0]).toEqual({ url: 'http://127.0.0.1:8787/api/app/restart', launchId: 'secret' })
    expect(await requestOrchestratorRestart(answering(409), url, 'secret')).toBe('busy')
    // an orchestrator from before the route: left alone, never restarted this way
    expect(await requestOrchestratorRestart(answering(404), url, 'secret')).toBe('route_missing')
    expect(await requestOrchestratorRestart(answering(403), url, 'secret')).toBe('refused')
  })

  test('never rejects: a throw, a hang or no app URL is a failure', async () => {
    const thrown = (() => {
      throw new Error('ECONNREFUSED')
    }) as unknown as typeof fetch
    const hung = (() => new Promise(() => {})) as unknown as typeof fetch
    const url = 'http://127.0.0.1:8787/'
    expect(await requestOrchestratorRestart(thrown, url, 'secret')).toBe('failed')
    expect(await requestOrchestratorRestart(hung, url, 'secret', 5)).toBe('failed')
    expect(await requestOrchestratorRestart(hung, null, 'secret')).toBe('failed')
  })
})
