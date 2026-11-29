import { expect, test } from 'bun:test'
import { EventEmitter } from 'node:events'

const { createCloseGuard, guardMainWindowClose, hideWindow } = require('./close-guard.cjs')

function setup() {
  const ipcMain = new EventEmitter()
  const sent: { id: number; kind: string }[] = []
  const sender = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    send: (_: string, value: { id: number; kind: string }) => sent.push(value),
  })
  const win = { webContents: sender, isDestroyed: () => false, isMinimized: () => false, show() {}, focus() {} }
  const guard = createCloseGuard({ ipcMain, isTrusted: (event: any) => event.trusted === true })
  const event = { sender, trusted: true }
  ipcMain.emit('close:ready', event, true)
  let closed = 0
  let fallbacks = 0
  const request = (kind = 'quit') => guard.request(win, kind, () => closed++, () => { fallbacks++; return false })
  const answer = (accepted: unknown, from = event, id = sent.at(-1)!.id) => ipcMain.emit('close:answer', from, id, accepted)
  return { ipcMain, sender, sent, request, answer, event, closed: () => closed, fallbacks: () => fallbacks }
}

test.each(['chat', 'quit'])('%s waits for confirmation; repeated gestures do not stack', kind => {
  const f = setup()
  f.request(kind)
  f.request(kind)
  expect(f.closed()).toBe(0)
  expect(f.sent).toHaveLength(1)
  f.answer(false)
  expect(f.closed()).toBe(0)
  f.request(kind)
  f.answer(true)
  f.answer(true)
  expect(f.closed()).toBe(1)
})

test('another window, untrusted IPC, stale ids, and truthy non-booleans cannot approve', () => {
  const f = setup()
  f.request()
  f.answer(true, { ...f.event, sender: {} as any })
  f.answer(true, { ...f.event, trusted: false })
  f.answer(true, f.event, 0)
  expect(f.closed()).toBe(0)
  f.answer('yes')
  expect(f.closed()).toBe(0)
})

test.each(['did-start-loading', 'render-process-gone', 'destroyed'])('%s cancels a pending close and allows a native fallback', event => {
  const f = setup()
  f.request()
  f.sender.emit(event)
  f.answer(true)
  expect(f.closed()).toBe(0)
  f.request()
  expect(f.fallbacks()).toBe(1)
})

test.each(['darwin', 'win32', 'linux'])('the %s main-window close preserves live work until an approved quit', platform => {
  let hidden = 0
  let asked = 0
  let prevented = 0
  let quitting = false
  const win = Object.assign(new EventEmitter(), { hide: () => hidden++ })
  guardMainWindowClose(win, {
    platform, isQuitting: () => quitting,
    requestQuit: (parent: unknown) => { expect(parent).toBe(win); asked++ },
  })
  const event = { preventDefault: () => prevented++ }
  win.emit('close', event)
  expect(prevented).toBe(1)
  expect(hidden).toBe(platform === 'darwin' ? 1 : 0)
  expect(asked).toBe(platform === 'darwin' ? 0 : 1)
  quitting = true
  win.emit('close', event)
  expect(prevented).toBe(1)
})

// 2026-11-16: closing a fullscreen window on macOS left its Space behind as a black screen,
// because the close only hid the window. The Dock brought it back, so it read as a glitch.
function fullScreenWindow() {
  const state = { hidden: 0, fullScreen: true, destroyed: false, exits: [] as boolean[] }
  const win = Object.assign(new EventEmitter(), {
    hide: () => state.hidden++, isDestroyed: () => state.destroyed, isFullScreen: () => state.fullScreen,
    setFullScreen: (value: boolean) => state.exits.push(value),
  })
  return { win, state }
}

test('a fullscreen mac window leaves fullscreen before it hides', () => {
  const { win, state } = fullScreenWindow()
  guardMainWindowClose(win, { platform: 'darwin', isQuitting: () => false, requestQuit: () => {} })
  const event = { preventDefault() {} }
  win.emit('close', event)
  expect(state.exits).toEqual([false])
  expect(state.hidden).toBe(0)
  // a second close during the exit animation, when the window may already report windowed
  state.fullScreen = false
  win.emit('close', event)
  expect(state.hidden).toBe(0)
  win.emit('leave-full-screen')
  expect(state.hidden).toBe(1)
  // the next close of the now-windowed window is a plain hide again
  win.emit('close', event)
  expect(state.hidden).toBe(2)
  expect(state.exits).toEqual([false])
})

test('a fullscreen window destroyed during the exit animation is never hidden', () => {
  const { win, state } = fullScreenWindow()
  hideWindow(win, 'darwin')
  state.destroyed = true
  win.emit('leave-full-screen')
  expect(state.hidden).toBe(0)
})

test.each(['win32', 'linux'])('a fullscreen %s window hides as before: there is no Space to strand', platform => {
  const { win, state } = fullScreenWindow()
  hideWindow(win, platform)
  expect(state.hidden).toBe(1)
  expect(state.exits).toEqual([])
})

test.each(['darwin', 'win32', 'linux'])('the %s main window closes for an update install before before-quit runs', platform => {
  // quitAndInstall closes every window BEFORE before-quit, so `quitting` is still false;
  // main.cjs passes appIsLeaving, which also reads the updater's install phase.
  let prevented = 0
  let asked = 0
  const quitting = false
  const installing = true
  const win = Object.assign(new EventEmitter(), { hide: () => {} })
  guardMainWindowClose(win, {
    platform, isQuitting: () => quitting || installing,
    requestQuit: () => { asked++ },
  })
  win.emit('close', { preventDefault: () => prevented++ })
  expect(prevented).toBe(0)
  expect(asked).toBe(0)
})

test('main.cjs lets every window close while the updater restarts into an install', () => {
  const source = require('node:fs').readFileSync(require('node:path').join(__dirname, 'main.cjs'), 'utf8') as string
  const helper = source.match(/function appIsLeaving\(\) \{([\s\S]*?)\n\}/)
  expect(helper?.[1]).toContain('updateChecker?.restartingForUpdate()')
  expect(source).toMatch(/guardMainWindowClose\(mainWindow, \{[\s\S]*?isQuitting: appIsLeaving,/)
  // the pop-out thread windows: neither the close guard nor the server-side thread close may run
  expect(source).toContain('if (appIsLeaving() || shuttingDown || win.rendererClosedThread) return')
  expect(source).toContain('if (!appIsLeaving() && !shuttingDown && !win.rendererClosedThread) closeThreadOnServer(threadId)')
})

// A sponsored run in flight (2026-10-23): on Windows the X minimises instead of asking to quit,
// because a quit ends the advertiser's run for good. Off Windows, and with no run, nothing changes.
test.each(['darwin', 'win32', 'linux'])('the %s main-window close with a sponsored run in flight', platform => {
  let hidden = 0
  let minimized = 0
  let asked = 0
  let running = true
  const win = Object.assign(new EventEmitter(), { hide: () => hidden++, minimize: () => minimized++ })
  guardMainWindowClose(win, {
    platform, isQuitting: () => false, requestQuit: () => { asked++ }, keepRunning: () => running,
  })
  win.emit('close', { preventDefault() {} })
  expect(minimized).toBe(platform === 'win32' ? 1 : 0)
  expect(hidden).toBe(platform === 'darwin' ? 1 : 0)
  expect(asked).toBe(platform === 'linux' ? 1 : 0)
  // once it settles, the close is a quit again
  running = false
  win.emit('close', { preventDefault() {} })
  expect(minimized).toBe(platform === 'win32' ? 1 : 0)
  expect(asked).toBe(platform === 'darwin' ? 0 : platform === 'win32' ? 1 : 2)
})
