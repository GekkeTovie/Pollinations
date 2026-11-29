import { expect, test } from 'bun:test'
import { EventEmitter } from 'node:events'
import { createRequire } from 'node:module'

const { installFileNavigation } = createRequire(import.meta.url)('./file-navigation.cjs')
const request = {
  threadId: 'source', projectPath: '/source', path: 'main.ts',
  location: { line: 40, endLine: 45 },
}

function windowFixture() {
  const sent: unknown[][] = []
  const calls: string[] = []
  return {
    sent, calls,
    webContents: Object.assign(new EventEmitter(), {
      send: (...args: unknown[]) => sent.push(args),
    }),
    isDestroyed: () => false,
    isMinimized: () => true,
    restore: () => calls.push('restore'),
    show: () => calls.push('show'),
    focus: () => calls.push('focus'),
  }
}

function fixture(closed = false) {
  let main = closed ? null : windowFixture()
  const ipcMain = Object.assign(new EventEmitter(), {
    handle: (_channel: string, handler: Function) => { open = handler },
  })
  let open: Function
  let boots = 0
  installFileNavigation({
    ipcMain,
    getMainWindow: () => main,
    openMainWindow: async () => { boots++; main = windowFixture() },
    focusApp: () => {},
  })
  return {
    get main() { return main! },
    get boots() { return boots },
    ready: (sender = main!.webContents, listening = true) =>
      ipcMain.emit('window:fileNavigationReady', { sender }, listening),
    open: (value: unknown = request) => open!({}, value),
  }
}

test('a pop-out hands the complete citation to the main window and restores it', async () => {
  const f = fixture()
  f.ready()
  expect(await f.open()).toBe(true)
  expect(f.main.sent).toEqual([['window:openFile', request]])
  expect(f.main.calls).toEqual(['restore', 'show', 'focus'])
  expect(f.boots).toBe(0)
})

test('a closed main window is recreated and the latest citation waits for workspace hydration', async () => {
  const f = fixture(true)
  await f.open()
  expect(f.boots).toBe(1)
  await f.open({ ...request, location: { line: 80, column: 3 } })
  f.ready(windowFixture().webContents) // a pop-out cannot consume the handoff
  expect(f.main.sent).toEqual([])
  f.ready()
  f.ready()
  expect(f.main.sent).toEqual([
    ['window:openFile', { ...request, location: { line: 80, column: 3 } }],
  ])
})

test('a reloading or unsubscribed renderer cannot consume a citation', async () => {
  const f = fixture()
  f.ready()
  f.main.webContents.emit('did-start-loading')
  await f.open()
  expect(f.main.sent).toEqual([])
  f.ready()
  expect(f.main.sent).toHaveLength(1)
  f.ready(f.main.webContents, false)
  await f.open()
  expect(f.main.sent).toHaveLength(1)
  f.ready()
  expect(f.main.sent).toHaveLength(2)
})

test('repeated subscriptions retain only one lifecycle listener per main renderer', () => {
  const f = fixture()
  f.ready()
  f.ready(f.main.webContents, false)
  f.ready()
  f.ready()
  expect(f.main.webContents.listenerCount('did-start-loading')).toBe(1)
  expect(f.main.webContents.listenerCount('destroyed')).toBe(1)
  f.main.webContents.emit('destroyed')
  expect(f.main.webContents.listenerCount('did-start-loading')).toBe(0)
})

test('malformed navigation does not open or focus a window', async () => {
  const f = fixture(true)
  for (const invalid of [null, {}, { ...request, threadId: '' },
    { ...request, location: { line: 0 } }, { ...request, location: { line: 4, endLine: '5' } }]) {
    expect(await f.open(invalid)).toBe(false)
  }
  expect(f.boots).toBe(0)
})
