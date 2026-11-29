/// <reference types="bun" />
//
// The window is only worth anything if it cannot be answered by anything except itself. So what
// these pin is who may reply, and that every way of NOT answering counts as a refusal — a dialog
// that can be dismissed into an approval is worse than no dialog.

import { describe, expect, test } from 'bun:test'

const { createConsentWindow, CHANNEL } = require('./consent-window.cjs') as {
  createConsentWindow: (
    deps: Record<string, unknown>,
  ) => (
    parent: unknown,
    options: Record<string, unknown>,
  ) => Promise<{ response: number }>
  CHANNEL: string
}

const OPTIONS = {
  title: 'Run this connector?',
  message: 'Run "linear" on this computer?',
  detail:
    'Command:  npx\n\nThis runs a program with the same permissions as you.',
  buttons: ['Cancel', 'Run it'],
}

/** Just enough Electron to drive the thing, with a handle on the wiring under test. */
function harness(
  over: { failToOpen?: boolean; readyTimeoutMs?: number; platform?: string } = {},
) {
  const listeners: ((event: unknown, message: unknown) => void)[] = []
  const sent: unknown[] = []
  const state = {
    destroyed: false,
    shown: false,
    loaded: null as string | null,
    loadOptions: null as unknown,
  }
  const created: Record<string, unknown>[] = []
  const placed: unknown[] = []
  const guards = new Map<string, (event: { preventDefault: () => void }) => void>()
  let windowOpen: (() => { action: string }) | null = null
  const webContents = {
    send: (_c: string, m: unknown) => sent.push(m),
    on: (event: string, cb: (e: { preventDefault: () => void }) => void) =>
      guards.set(event, cb),
    setWindowOpenHandler: (cb: () => { action: string }) => {
      windowOpen = cb
    },
  }
  const sized: [number, number][] = []
  const win = {
    webContents,
    setContentSize: (w: number, h: number) => sized.push([w, h]),
    isDestroyed: () => state.destroyed,
    destroy: () => {
      state.destroyed = true
    },
    show: () => {
      state.shown = true
    },
    on: (_event: string, cb: () => void) => {
      win.closed = cb
    },
    loadFile: (p: string, options?: unknown) => {
      state.loaded = p
      state.loadOptions = options ?? null
      return Promise.resolve()
    },
    setPosition: (x: number, y: number) => placed.push([x, y]),
    center: () => placed.push('center'),
    closed: () => {},
  }
  const fallbackCalls: unknown[] = []
  const ask = createConsentWindow({
    BrowserWindow: function (options: Record<string, unknown>) {
      if (over.failToOpen) throw new Error('no display')
      created.push(options)
      return win
    },
    platform: over.platform ?? 'darwin',
    ipcMain: {
      on: (_c: string, cb: (event: unknown, message: unknown) => void) =>
        listeners.push(cb),
      removeAllListeners: () => void listeners.splice(0),
      removeHandler: () => {},
    },
    fallback: (_parent: unknown, options: unknown) => {
      fallbackCalls.push(options)
      return Promise.resolve({ response: 0 })
    },
    theme: () => 'dark',
    ...(over.readyTimeoutMs === undefined
      ? {}
      : { readyTimeoutMs: over.readyTimeoutMs }),
  })
  const emit = (sender: unknown, message: unknown) => {
    for (const cb of [...listeners]) cb({ sender }, message)
  }
  return {
    ask,
    win,
    state,
    sent,
    emit,
    fallbackCalls,
    webContents,
    sized,
    guards,
    created,
    placed,
    windowOpen: () => windowOpen,
  }
}

/** A visible app window to be centred over. */
const APP_WINDOW = {
  isDestroyed: () => false,
  getBounds: () => ({ x: 100, y: 50, width: 1200, height: 800 }),
}

describe('the consent window', () => {
  test('hands the question to its own page, and shows itself only once that page is ready', async () => {
    const h = harness()
    const answer = h.ask(null, OPTIONS)
    expect(h.state.shown).toBe(false)

    h.emit(h.webContents, { type: 'ready' })
    expect(h.sent).toEqual([{ type: 'request', options: OPTIONS }])
    expect(h.state.shown).toBe(true)

    h.emit(h.webContents, { type: 'answer', approved: true })
    expect(await answer).toEqual({ response: 1 })
  })

  // Nothing bounded this wait, and `win.show()` only runs in the `ready` branch — so a page that
  // loaded but never signalled left an invisible window, a promise that never settled, and a caller
  // whose one-at-a-time guard was held forever. Every later request was then refused with no dialog
  // anywhere on screen, which reads exactly like the app ignoring you.
  test('a page that loads but never signals falls back to the OS dialog instead of hanging', async () => {
    const h = harness({ readyTimeoutMs: 20 })
    const answer = h.ask(null, OPTIONS)

    expect(await answer).toEqual({ response: 0 })
    // the decision went to a human via the OS box, not to a default
    expect(h.fallbackCalls).toEqual([OPTIONS])
    // and the dead window is gone rather than left invisible on screen
    expect(h.state.shown).toBe(false)
    expect(h.state.destroyed).toBe(true)
  })

  test('a page that does signal is never overtaken by that deadline', async () => {
    const h = harness({ readyTimeoutMs: 20 })
    const answer = h.ask(null, OPTIONS)
    h.emit(h.webContents, { type: 'ready' })
    await new Promise((r) => setTimeout(r, 40))

    // the human is still being asked; the deadline did not answer for them
    expect(h.fallbackCalls).toEqual([])
    expect(h.state.destroyed).toBe(false)
    h.emit(h.webContents, { type: 'answer', approved: true })
    expect(await answer).toEqual({ response: 1 })
  })

  test('the window cannot be navigated, redirected, or made to open another', async () => {
    const h = harness()
    const answer = h.ask(null, OPTIONS)
    h.emit(h.webContents, { type: 'ready' })

    for (const event of ['will-navigate', 'will-redirect', 'will-attach-webview']) {
      let prevented = false
      h.guards.get(event)?.({ preventDefault: () => (prevented = true) })
      expect(`${event}:${prevented}`).toBe(`${event}:true`)
    }
    expect(h.windowOpen()?.()).toEqual({ action: 'deny' })

    h.emit(h.webContents, { type: 'answer', approved: false })
    await answer
  })

  test('an answer from any other webContents is ignored', async () => {
    // this is the whole reason the window exists rather than a modal in the app: the renderer that
    // draws agent output and MCP tool results must not be able to approve anything
    const h = harness()
    const answer = h.ask(null, OPTIONS)
    h.emit(h.webContents, { type: 'ready' })

    const impostor = { send: () => {} }
    h.emit(impostor, { type: 'answer', approved: true })
    let settled = false
    void answer.then(() => (settled = true))
    await new Promise((r) => setTimeout(r, 10))
    expect(settled).toBe(false)

    // and the real one still works
    h.emit(h.webContents, { type: 'answer', approved: true })
    expect(await answer).toEqual({ response: 1 })
  })

  test('it takes the height the page asks for, within bounds', async () => {
    // a four-line command in a fixed 420px window is mostly empty; a forty-line argv is a scrollbar
    const h = harness()
    const answer = h.ask(null, OPTIONS)
    h.emit(h.webContents, { type: 'ready' })

    h.emit(h.webContents, { type: 'height', px: 288 })
    h.emit(h.webContents, { type: 'height', px: 4000 })
    h.emit(h.webContents, { type: 'height', px: 10 })
    h.emit(h.webContents, { type: 'height', px: NaN })
    expect(h.sized).toEqual([
      [520, 288],
      [520, 720],
      [520, 200],
    ])

    // and a height message is not an answer
    h.emit(h.webContents, { type: 'answer', approved: false })
    expect(await answer).toEqual({ response: 0 })
  })

  test('closing the window is a refusal, not a shrug', async () => {
    const h = harness()
    const answer = h.ask(null, OPTIONS)
    h.emit(h.webContents, { type: 'ready' })
    ;(h.win as unknown as { closed: () => void }).closed()
    expect(await answer).toEqual({ response: 0 })
  })

  test('declining resolves as declining', async () => {
    const h = harness()
    const answer = h.ask(null, OPTIONS)
    h.emit(h.webContents, { type: 'ready' })
    h.emit(h.webContents, { type: 'answer', approved: false })
    expect(await answer).toEqual({ response: 0 })
  })

  test('a second answer cannot change the first', async () => {
    const h = harness()
    const answer = h.ask(null, OPTIONS)
    h.emit(h.webContents, { type: 'ready' })
    h.emit(h.webContents, { type: 'answer', approved: false })
    h.emit(h.webContents, { type: 'answer', approved: true })
    expect(await answer).toEqual({ response: 0 })
  })

  test('a host that cannot open a window falls back to the OS dialog, never to yes', async () => {
    const h = harness({ failToOpen: true })
    expect(await h.ask(null, OPTIONS)).toEqual({ response: 0 })
    expect(h.fallbackCalls).toEqual([OPTIONS])
  })

  test('an abandoned ask closes its window as a refusal, and the page never sees the signal', async () => {
    // The bridge aborts when the orchestrator gave up waiting. A window left
    // up after that is a Yes nobody is listening for -- and a held guard.
    const h = harness()
    const asker = new AbortController()
    const answer = h.ask(null, { ...OPTIONS, signal: asker.signal })
    h.emit(h.webContents, { type: 'ready' })
    // An AbortSignal cannot cross IPC; the page gets exactly the options.
    expect(h.sent).toEqual([{ type: 'request', options: OPTIONS }])

    asker.abort()
    expect(await answer).toEqual({ response: 0 })
    expect(h.state.destroyed).toBe(true)
    // A late Yes from the torn-down page changes nothing.
    h.emit(h.webContents, { type: 'answer', approved: true })
    expect(await answer).toEqual({ response: 0 })
  })

  test('an ask abandoned before it opened opens nothing', async () => {
    const h = harness()
    const asker = new AbortController()
    asker.abort()
    expect(await h.ask(null, { ...OPTIONS, signal: asker.signal })).toEqual({
      response: 0,
    })
    expect(h.state.loaded).toBeNull()
  })

  test('the OS dialog fallback still receives the signal, which it honours natively', async () => {
    const h = harness({ failToOpen: true })
    const asker = new AbortController()
    await h.ask(null, { ...OPTIONS, signal: asker.signal })
    expect(h.fallbackCalls).toEqual([{ ...OPTIONS, signal: asker.signal }])
  })

  test('the channel is the one the preload talks on', () => {
    expect(CHANNEL).toBe('freebuff:mcp-consent')
  })
})

describe('how the window looks', () => {
  // The page draws the dialog -- the app's continuous corner, colours and
  // buttons -- so the window around it must not draw anything of its own.
  test('on macOS and Windows it is transparent and frameless, and the page draws the card', async () => {
    for (const platform of ['darwin', 'win32']) {
      const h = harness({ platform })
      const answer = h.ask(null, OPTIONS)
      expect(h.created[0]).toMatchObject({
        frame: false,
        transparent: true,
        // borderless, so macOS draws no rounded window outline of its own
        roundedCorners: false,
        // the OS shadow follows the page's painted corner
        hasShadow: true,
        backgroundColor: '#00000000',
      })
      expect(h.state.loadOptions).toEqual({ query: { layout: 'card' } })
      h.emit(h.webContents, { type: 'ready' })
      h.emit(h.webContents, { type: 'answer', approved: false })
      await answer
    }
  })

  test('on Linux it stays an opaque framed window that the page fills', async () => {
    const h = harness({ platform: 'linux' })
    const answer = h.ask(null, OPTIONS)
    expect(h.created[0]!.transparent).toBeUndefined()
    expect(h.created[0]!.frame).toBeUndefined()
    expect(h.created[0]!.backgroundColor).toBe('#121212')
    expect(h.state.loadOptions).toEqual({ query: { layout: 'fill' } })
    h.emit(h.webContents, { type: 'ready' })
    h.emit(h.webContents, { type: 'answer', approved: false })
    await answer
  })

  test('on macOS it is a child centred over the app, never a sheet', async () => {
    const h = harness({ platform: 'darwin' })
    const answer = h.ask(APP_WINDOW, OPTIONS)
    expect(h.created[0]).toMatchObject({ parent: APP_WINDOW, modal: false })
    h.emit(h.webContents, { type: 'ready' })
    // centred before it is shown, then again at the height the page asks for
    h.emit(h.webContents, { type: 'height', px: 400 })
    expect(h.placed).toEqual([
      [100 + (1200 - 520) / 2, 50 + (800 - 300) / 2],
      [100 + (1200 - 520) / 2, 50 + (800 - 400) / 2],
    ])
    h.emit(h.webContents, { type: 'answer', approved: false })
    await answer
  })

  test('on Windows and Linux it stays modal to the app', async () => {
    for (const platform of ['win32', 'linux']) {
      const h = harness({ platform })
      const answer = h.ask(APP_WINDOW, OPTIONS)
      expect(h.created[0]).toMatchObject({ parent: APP_WINDOW, modal: true })
      h.emit(h.webContents, { type: 'ready' })
      h.emit(h.webContents, { type: 'answer', approved: false })
      await answer
    }
  })

  test('with no app window to sit over, the OS centres it', async () => {
    const h = harness()
    const answer = h.ask(null, OPTIONS)
    expect(h.created[0]!.modal).toBe(false)
    h.emit(h.webContents, { type: 'ready' })
    expect(h.placed).toEqual(['center'])
    h.emit(h.webContents, { type: 'answer', approved: false })
    await answer
  })
})
