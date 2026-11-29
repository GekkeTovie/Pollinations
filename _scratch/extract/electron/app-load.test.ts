/// <reference types="bun" />

import { EventEmitter } from 'node:events'
import { describe, expect, test } from 'bun:test'

const { loadAppURL } = require('./app-load.cjs') as {
  loadAppURL: (win: FakeWindow, url: string) => Promise<void>
}

type FakeWebContents = EventEmitter & {
  isLoading: () => boolean
  getURL: () => string
}

type FakeWindow = {
  loadURL: (url: string) => Promise<void>
  webContents: FakeWebContents
}

const appUrl = 'http://127.0.0.1:4321/'
const splashAbort = Object.assign(
  new Error("(-3) loading 'data:text/html;charset=utf-8,x'"),
  { errno: -3, code: '', url: 'data:text/html;charset=utf-8,x' },
)

function createWindow(loadURL: FakeWindow['loadURL'] = async () => {}) {
  let loading = true
  let currentURL = ''
  const webContents = Object.assign(new EventEmitter(), {
    isLoading: () => loading,
    getURL: () => currentURL,
  }) as FakeWebContents

  return {
    win: { loadURL, webContents },
    webContents,
    setLoading: (value: boolean) => { loading = value },
    setURL: (value: string) => { currentURL = value },
  }
}

describe('loadAppURL', () => {
  test('resolves when loadURL resolves', async () => {
    const { win } = createWindow(async () => {})

    await expect(loadAppURL(win, appUrl)).resolves.toBeUndefined()
  })

  test('rethrows a non-abort failure on the app URL', async () => {
    const error = Object.assign(new Error("ERR_CONNECTION_REFUSED (-102) loading 'http://127.0.0.1:4321/'"), {
      errno: -102,
      code: 'ERR_CONNECTION_REFUSED',
      url: appUrl,
    })
    const { win } = createWindow(() => Promise.reject(error))

    await expect(loadAppURL(win, appUrl)).rejects.toBe(error)
  })

  test('rethrows an abort naming the app URL itself', async () => {
    const error = Object.assign(new Error("(-3) loading 'http://127.0.0.1:4321/'"), {
      errno: -3,
      code: '',
      url: appUrl,
    })
    const { win } = createWindow(() => Promise.reject(error))

    await expect(loadAppURL(win, appUrl)).rejects.toBe(error)
  })

  test('waits for the app navigation after a splash abort', async () => {
    const { win, webContents } = createWindow(() => Promise.reject(splashAbort))
    let settled = false
    const pending = loadAppURL(win, appUrl).then(
      () => { settled = true },
      () => { settled = true },
    )

    await Bun.sleep(0)
    expect(settled).toBe(false)

    webContents.emit('did-finish-load')
    await pending
    expect(settled).toBe(true)
    expect(webContents.listenerCount('did-finish-load')).toBe(0)
    expect(webContents.listenerCount('did-fail-load')).toBe(0)
    expect(webContents.listenerCount('destroyed')).toBe(0)
  })

  test('rejects an app-origin main-frame failure and ignores other failures', async () => {
    const { win, webContents } = createWindow(() => Promise.reject(splashAbort))
    const pending = loadAppURL(win, appUrl)
    const result = pending.then(() => null, (error) => error)

    await Bun.sleep(0)
    webContents.emit('did-fail-load', {}, -102, 'ERR_CONNECTION_REFUSED', appUrl, false)
    webContents.emit('did-fail-load', {}, -102, 'ERR_CONNECTION_REFUSED', 'http://example.com/', true)
    webContents.emit('did-fail-load', {}, -102, 'ERR_CONNECTION_REFUSED', appUrl, true)

    expect(await result).toMatchObject({ errno: -102, url: appUrl })
    expect(webContents.listenerCount('did-finish-load')).toBe(0)
    expect(webContents.listenerCount('did-fail-load')).toBe(0)
    expect(webContents.listenerCount('destroyed')).toBe(0)
  })

  test('resolves immediately when the app page is already loaded', async () => {
    const { win, setLoading, setURL } = createWindow(() => Promise.reject(splashAbort))
    setLoading(false)
    setURL(`${appUrl}thread/1`)

    await expect(loadAppURL(win, appUrl)).resolves.toBeUndefined()
  })

  test('rejects if the window is destroyed while loading', async () => {
    const { win, webContents } = createWindow(() => Promise.reject(splashAbort))
    const pending = loadAppURL(win, appUrl)
    const result = pending.then(() => null, (error) => error)

    await Bun.sleep(0)
    webContents.emit('destroyed')

    expect(await result).toMatchObject({ message: 'window closed while loading ' + appUrl })
    expect(webContents.listenerCount('did-finish-load')).toBe(0)
    expect(webContents.listenerCount('did-fail-load')).toBe(0)
    expect(webContents.listenerCount('destroyed')).toBe(0)
  })
})
