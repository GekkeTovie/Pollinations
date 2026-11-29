import { EventEmitter } from 'node:events'
import { expect, test } from 'bun:test'

const { createInterfaceZoom } = require('./interface-zoom.cjs')

function setup(saved = '100', platform = 'darwin') {
  const files = new Map([['zoom', saved]])
  const fs = {
    readFileSync: (path: string) => files.get(path),
    writeFileSync: (path: string, text: string) => { files.set(path, text) },
    renameSync: (from: string, to: string) => { files.set(to, files.get(from)!); files.delete(from) },
  }
  const options = { file: 'zoom', fs, platform, isAppUrl: (url: string) => url === 'https://app/' }
  const zoom = createInterfaceZoom(options)
  function window() {
    const wc = Object.assign(new EventEmitter(), {
      mainFrame: { url: 'https://app/' },
      factor: 1,
      messages: [] as unknown[],
      isDestroyed: () => false,
      getURL: () => 'https://app/',
      setZoomFactor(factor: number) { this.factor = factor },
      send(...args: unknown[]) { this.messages.push(args) },
    })
    const win = Object.assign(new EventEmitter(), {
      webContents: wc,
      isDestroyed: () => false,
      position: {} as { x: number; y: number },
      height: 48,
      setWindowButtonPosition(position: { x: number; y: number }) { this.position = position },
      setTitleBarOverlay({ height }: { height: number }) { this.height = height },
    })
    zoom.attach(win)
    wc.emit('did-finish-load')
    return win
  }
  return { zoom, window, files, fs, options }
}

test('restores only supported presets, including after restart', () => {
  for (const saved of ['', 'NaN', 'Infinity', '500', '0', '110.1']) expect(setup(saved).zoom.get()).toBe(100)
  const s = setup('125')
  expect(s.window().webContents.factor).toBe(1.25)
  s.zoom.set(150)
  expect(createInterfaceZoom(s.options).get()).toBe(150)
  expect(() => s.zoom.set(900)).toThrow()
  expect(() => s.zoom.set('110')).toThrow()
  expect(s.zoom.get()).toBe(150)
})

// An extreme or unreadable size used to sit in the file forever, read as 100% on every launch.
test('a size no preset has is set aside, and the window opens at 100%', () => {
  const s = setup('500')
  expect(s.zoom.get()).toBe(100)
  expect(s.files.get('zoom.invalid')).toBe('500')
  expect(s.files.has('zoom')).toBe(false)
  const good = setup('125')
  expect(good.files.has('zoom.invalid')).toBe(false)
  expect(good.files.get('zoom')).toBe('125')
})

test('syncs open and newly opened windows, restores on reload, skips closed windows', () => {
  const s = setup()
  const first = s.window(), second = s.window()
  s.zoom.set(125)
  expect(first.webContents.factor).toBe(1.25)
  expect(second.webContents.messages.at(-1)).toEqual(['interface-zoom', 125])
  expect(s.window().webContents.factor).toBe(1.25)
  first.webContents.factor = 1
  first.webContents.emit('did-finish-load')
  expect(first.webContents.factor).toBe(1.25)
  second.emit('closed')
  s.zoom.set(110)
  expect(second.webContents.factor).toBe(1.25)
  expect(first.webContents.factor).toBe(1.1)
})

test('shortcuts clamp to the supported range and reset to actual size', () => {
  const { zoom, window } = setup()
  const win = window()
  for (let n = 0; n < 10; n++) zoom.command('in')
  expect(zoom.get()).toBe(150)
  for (let n = 0; n < 10; n++) zoom.command('out')
  expect(zoom.get()).toBe(90)
  win.webContents.emit('zoom-changed', { preventDefault() {} }, 'in')
  expect(zoom.get()).toBe(100)
  zoom.set(125)
  zoom.command('reset')
  expect(zoom.get()).toBe(100)
})

test('does not change the applied value when saving fails', () => {
  const s = setup()
  const win = s.window()
  s.fs.renameSync = () => { throw new Error('read only') }
  expect(() => s.zoom.set(125)).toThrow('read only')
  expect(s.zoom.get()).toBe(100)
  expect(win.webContents.factor).toBe(1)
})

test('only accepts IPC from a registered app main frame', () => {
  const s = setup()
  const win = s.window()
  expect(s.zoom.trusted({ sender: win.webContents, senderFrame: win.webContents.mainFrame })).toBe(true)
  expect(s.zoom.trusted({ sender: win.webContents, senderFrame: { url: 'https://app/' } })).toBe(false)
  win.webContents.mainFrame.url = 'https://guest/'
  expect(s.zoom.trusted({ sender: win.webContents, senderFrame: win.webContents.mainFrame })).toBe(false)
  const guest = { mainFrame: { url: 'https://app/' } }
  expect(s.zoom.trusted({ sender: guest, senderFrame: guest.mainFrame })).toBe(false)
})

test('aligns native decorations with the scaled title bar on Mac and Windows', () => {
  const mac = setup('150').window()
  expect(mac.position).toEqual({ x: 26, y: 29 })
  expect(setup('125', 'win32').window().height).toBe(60)
})
