import { afterEach, describe, expect, test } from 'bun:test'
import { EventEmitter } from 'node:events'

const { createHostedBrowser } = require('./hosted-browser.cjs')
const { createBrowserNative } = require('./browser-native.cjs')
const { windowChrome } = require('./window-chrome.cjs')
const scope = { projectId: `desktop-${'a'.repeat(64)}`, threadId: '44444444-4444-4444-a444-444444444444' }
const cleanup: Array<() => void> = []
afterEach(() => { for (const close of cleanup.splice(0)) close() })

class Guest extends EventEmitter {
  destroyed = false
  url = 'about:blank'
  popup: unknown
  loads: string[] = []
  historyClears = 0
  navigationHistory = { clear: () => { this.historyClears++ } }
  focused = false
  isFocused() { return this.focused }
  send() {}
  constructor(readonly id: number) { super() }
  isDestroyed() { return this.destroyed }
  close() { this.destroyed = true; this.emit('destroyed') }
  getURL() { return this.url }
  getTitle() { return 'Native page' }
  isLoading() { return false }
  canGoBack() { return false }
  canGoForward() { return false }
  setWindowOpenHandler(value: unknown) { this.popup = value }
  async loadURL(url: string) { this.loads.push(url); this.url = url }
}

function fixture() {
  const tabs = [{ id: 'tab-1', threadId: scope.threadId, partition: 'freebuff-browser-private',
    webContentsId: null, url: 'http://localhost:3001/', title: 'Local app', loading: false,
    canGoBack: false, canGoForward: false }]
  const state = { approval: true, data: null as null | ((guard: () => void, authorize: () => Promise<void>) => Promise<unknown>), contexts: [{ ...scope, tabs, activeTabId: 'tab-1' }], live: true,
    before: null as (() => Promise<void>) | null, report: null as (() => Promise<void>) | null,
    metrics: null as Promise<void> | null }
  const calls: any[] = []
  const commands: any[] = []
  const views: any[] = []
  const attached = new Set<any>()
  const adds: any[] = []
  const parked = new Set<any>()
  const parking = { destroyed: false, isDestroyed() { return this.destroyed },
    destroy() { this.destroyed = true }, getContentBounds: () => ({ width: 1280, height: 720 }),
    setContentSize() {},
    contentView: { addChildView: (view: any) => parked.add(view), removeChildView: (view: any) => parked.delete(view) },
  }
  const errors: unknown[] = []
  const changes: unknown[] = []
  const addressFocus: unknown[] = []
  const window = {
    webContents: { getZoomFactor: () => 1.25, focused: true, focuses: 0,
      isFocused() { return this.focused }, focus() { this.focuses++ } }, isDestroyed: () => false,
    getContentBounds: () => ({ width: 1200, height: 900 }),
    contentView: { addChildView: (view: any) => { adds.push(view); attached.add(view) }, removeChildView: (view: any) => attached.delete(view) },
  }
  const manager = createHostedBrowser({ window,
    browserNative: {
      createParkingWindow: () => parking,
      layoutViewport: async (id: number, layout: unknown) => { commands.push({ id, layout }); await state.metrics },
      revealRecording: (_host: unknown, id: number) => commands.push({ revealRecording: id }),
      confirmClearCookies: async () => state.approval,
      confirmDeleteProfile: async () => state.approval,
      dataForGuest: async (_host: unknown, id: number, request: unknown, guard: () => void, authorize: () => Promise<void>) => {
        guard()
        commands.push({ data: request, id })
        return state.data ? state.data(guard, authorize) : { profiles: [] }
      },
      createView: async (_host: unknown, partition: string, focusAddress: () => void) => {
        const view = { partition, bounds: null as any, webContents: new Guest(views.length + 100),
          setBounds(bounds: unknown) { this.bounds = bounds }, setVisible() {}, focusAddress }
        views.push(view)
        return view
      },
      command: async (id: number, method: string, params: unknown) => { commands.push({ id, method, params }) },
    },
    request: async (input: any) => {
      calls.push(input)
      if (input.action?.action !== 'report') await state.before?.()
      else await state.report?.()
      return structuredClone({ contexts: state.contexts })
    },
    isCurrent: () => state.live,
    onError: (error: unknown) => errors.push(error),
    onChanged: (scope: unknown, snapshot: unknown) => changes.push({ scope, snapshot }),
    onFocusAddress: (scope: unknown, tabId: unknown) => addressFocus.push({ scope, tabId }),
  })
  cleanup.push(() => manager.close())
  return { manager, state, calls, commands, views, attached, adds, parked, parking, errors, changes, addressFocus, window }
}

describe('hosted native browser boundary', () => {
  test('fits a fixed viewport inside its panel and restores fill mode', async () => {
    const f = fixture()
    Object.assign(f.state.contexts[0]!.tabs[0]!, { viewport: { width: 1280, height: 720 } })
    await f.manager.snapshot(scope)
    const input = { ...scope, tabId: 'tab-1', bounds: { x: 100, y: 100, width: 500, height: 400 } }
    // A hosted UI that still pans (for 0.0.202 to 0.0.204) sends a scroll offset; nothing reads it.
    await f.manager.layout({ ...input, scroll: { x: 780, y: 320 } })
    expect(f.views[0].bounds).toEqual({ x: 125, y: 125, width: 625, height: 500 })
    expect(f.commands.at(-1)).toEqual({ id: 100, layout: {
      viewport: { width: 1280, height: 720 }, zoom: 1.25, width: 500, height: 400,
    } })
    expect([...f.attached][0].bounds).toEqual({ x: 125, y: 125, width: 625, height: 500 })
    // Resizing a shown page moves it in place: re-adding it would hide and show the page.
    await f.manager.layout({ ...input, bounds: { x: 80, y: 100, width: 520, height: 400 } })
    expect(f.views[0].bounds).toEqual({ x: 100, y: 125, width: 650, height: 500 })
    expect(f.adds).toEqual([f.views[0]])
    f.manager.layout({ ...input, bounds: null })
    expect(f.attached.size).toBe(0)
    expect(f.parked.size).toBe(1)
    Object.assign(f.state.contexts[0]!.tabs[0]!, { viewport: null })
    await f.manager.snapshot(scope)
    f.manager.layout(input)
    expect(f.attached.has(f.views[0])).toBe(true)
    expect(f.views[0].bounds).toEqual({ x: 125, y: 125, width: 625, height: 500 })
  })
  test('resizes the shown surface once after a viewport change, never on an unchanged layout', async () => {
    const f = fixture()
    await f.manager.snapshot(scope)
    const input = { ...scope, tabId: 'tab-1', bounds: { x: 100, y: 100, width: 500, height: 400 } }
    const sizes: any[] = []
    const view = f.views[0]
    view.setBounds = (bounds: any) => { view.bounds = bounds; sizes.push(bounds) }
    await f.manager.layout(input)
    await f.manager.layout({ ...input, bounds: { ...input.bounds, width: 520 } })
    expect(sizes).toEqual([{ x: 125, y: 125, width: 625, height: 500 }, { x: 125, y: 125, width: 650, height: 500 }])
    for (const viewport of [{ width: 800, height: 600 }, { width: 800, height: 900 }, null]) {
      Object.assign(f.state.contexts[0]!.tabs[0]!, { viewport })
      await f.manager.snapshot(scope)
      sizes.length = 0
      await f.manager.layout(input)
      await f.manager.layout(input)
      expect(sizes).toEqual([{ x: 125, y: 125, width: 625, height: 500 },
        { x: 125, y: 125, width: 626, height: 500 }, { x: 125, y: 125, width: 625, height: 500 },
        { x: 125, y: 125, width: 625, height: 500 }])
    }
    Object.assign(f.state.contexts[0]!.tabs[0]!, { viewport: { width: 1024, height: 768 } })
    await f.manager.snapshot(scope)
    sizes.length = 0
    const stale = f.manager.layout(input)
    f.manager.layout({ ...input, bounds: null })
    await stale
    expect(sizes).toEqual([{ x: 125, y: 125, width: 625, height: 500 }, { x: 0, y: 0, width: 1024, height: 768 }])
  })
  test('resizes once when a newer show layout arrives before the metrics apply', async () => {
    const f = fixture()
    Object.assign(f.state.contexts[0]!.tabs[0]!, { viewport: { width: 800, height: 600 } })
    await f.manager.snapshot(scope)
    const input = { ...scope, tabId: 'tab-1', bounds: { x: 100, y: 100, width: 500, height: 400 } }
    const sizes: any[] = []
    const view = f.views[0]
    view.setBounds = (bounds: any) => { view.bounds = bounds; sizes.push(bounds) }
    let release = () => {}
    f.state.metrics = new Promise<void>(resolve => { release = resolve })
    const first = f.manager.layout(input)
    const second = f.manager.layout(input)
    release()
    await Promise.all([first, second])
    const shown = { x: 125, y: 125, width: 625, height: 500 }
    expect(sizes).toEqual([shown, shown, { ...shown, width: 626 }, shown])
  })
  test('resizes once after switching tabs away and back before the metrics apply', async () => {
    const f = fixture()
    f.state.contexts[0]!.tabs.push({ ...f.state.contexts[0]!.tabs[0]!, id: 'tab-2' })
    Object.assign(f.state.contexts[0]!.tabs[0]!, { viewport: { width: 800, height: 600 } })
    await f.manager.snapshot(scope)
    const input = { ...scope, tabId: 'tab-1', bounds: { x: 100, y: 100, width: 500, height: 400 } }
    const sizes: any[] = []
    const view = f.views[0]
    view.setBounds = (bounds: any) => { view.bounds = bounds; sizes.push(bounds) }
    let release = () => {}
    f.state.metrics = new Promise<void>(resolve => { release = resolve })
    const away = f.manager.layout(input)
    f.manager.layout({ ...input, tabId: 'tab-2' })
    release()
    await away
    await f.manager.layout(input)
    await f.manager.layout(input)
    const shown = { x: 125, y: 125, width: 625, height: 500 }
    expect(sizes).toEqual([shown, { x: 0, y: 0, width: 800, height: 600 }, shown, { ...shown, width: 626 }, shown, shown])
  })
  test('never resizes the surface of a tab closed before its metrics apply', async () => {
    const f = fixture()
    Object.assign(f.state.contexts[0]!.tabs[0]!, { viewport: { width: 800, height: 600 } })
    await f.manager.snapshot(scope)
    const sizes: any[] = []
    const view = f.views[0]
    view.setBounds = (bounds: any) => { view.bounds = bounds; sizes.push(bounds) }
    let release = () => {}
    f.state.metrics = new Promise<void>(resolve => { release = resolve })
    const shown = f.manager.layout({ ...scope, tabId: 'tab-1', bounds: { x: 100, y: 100, width: 500, height: 400 } })
    f.state.contexts[0]!.tabs.length = 0
    await f.manager.snapshot(scope)
    expect(view.webContents.destroyed).toBe(true)
    release()
    await shown
    expect(sizes).toEqual([{ x: 125, y: 125, width: 625, height: 500 }])
  })
  test('captures the current page for a menu without closing it or exposing a stale capture', async () => {
    const f = fixture()
    await f.manager.snapshot(scope)
    const input = { ...scope, tabId: 'tab-1', bounds: { x: 100, y: 100, width: 500, height: 400 } }
    f.manager.layout(input)
    let resolve!: (value: unknown) => void
    f.views[0].webContents.capturePage = () => new Promise(r => { resolve = r })
    const image = { isEmpty: () => false, resize() { return this }, toDataURL: () => 'data:image/png;base64,fixture' }
    const capture = f.manager.layout({ ...input, bounds: null, occluded: true })
    await Promise.resolve()
    resolve(image)
    expect(await capture).toEqual({ image: 'data:image/png;base64,fixture' })
    expect(f.attached.size).toBe(0)
    expect(f.views[0].webContents.isDestroyed()).toBe(false)
    f.manager.layout(input)
    const stale = f.manager.layout({ ...input, bounds: null, occluded: true })
    await Promise.resolve()
    f.manager.layout(input)
    resolve(image)
    expect(await stale).toBeUndefined()
    expect(f.attached.size).toBe(1)
  })

  test('creates and reports native guests from trusted snapshots without exposing native identifiers', async () => {
    const f = fixture()
    const snapshot = await f.manager.snapshot(scope)
    expect(f.views).toHaveLength(1)
    expect(f.attached.size).toBe(0)
    expect(f.parked.size).toBe(1)
    expect(f.calls).toContainEqual({ ...scope, action: {
      action: 'report', tabId: 'tab-1', webContentsId: 100, url: 'http://localhost:3001/', title: 'Native page',
      loading: true, canGoBack: false, canGoForward: false,
    } })
    expect(f.commands).toEqual([{ id: 100, method: 'Freebuff.browser', params: { command: 'navigate', to: 'http://localhost:3001/' } }])
    expect(snapshot.tabs[0]).toEqual({ id: 'tab-1', url: 'http://localhost:3001/', title: 'Local app',
      loading: false, canGoBack: false, canGoForward: false })
    expect(JSON.stringify(snapshot)).not.toContain('partition')
    expect(JSON.stringify(snapshot)).not.toContain('webContentsId')
  })

  test('refuses renderer reports, native commands, paths, partitions, and unknown scopes', async () => {
    const f = fixture()
    for (const action of [
      { action: 'report', tabId: 'tab-1', webContentsId: 7 },
      { action: 'native', command: 'importCookies' },
      { action: 'capture', tabId: 'tab-1' },
    ]) await expect(f.manager.action({ ...scope, action })).rejects.toThrow('Unsupported')
    await expect(f.manager.snapshot({ projectId: '/private/project', threadId: 'thread-1' })).rejects.toThrow('Invalid')
    expect(f.calls).toEqual([])
    await f.manager.action({ ...scope, action: { action: 'open', url: 'https://example.com', partition: 'persist:arbitrary', path: '/secret' } })
    expect(f.calls[0]).toEqual({ ...scope, action: { action: 'open', url: 'https://example.com' } })
  })

  test('background reconciliation publishes sanitized reveal changes once per changed snapshot', async () => {
    const f = fixture()
    f.manager.start()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(f.views).toHaveLength(1)
    expect(f.changes).toHaveLength(1)
    await f.manager.snapshot(scope)
    expect(f.changes).toHaveLength(1)
    Object.assign(f.state.contexts[0]!.tabs[0]!, { reveal: 2 })
    await f.manager.snapshot(scope)
    expect(f.changes).toHaveLength(2)
    expect(f.changes[1]).toMatchObject({ scope, snapshot: { tabs: [{ id: 'tab-1', reveal: 2 }] } })
    expect(JSON.stringify(f.changes)).not.toContain('partition')
    expect(JSON.stringify(f.changes)).not.toContain('webContentsId')
    f.state.contexts = []
    await f.manager.snapshot(scope)
    expect(f.changes[2]).toEqual({ scope, snapshot: { tabs: [], activeTabId: null } })
  })

  test('permits only the explicit scoped native browser actions', async () => {
    const f = fixture()
    for (const command of ['stop', 'hardReload', 'devtools', 'clearCookies', 'clearCache', 'popout', 'recordingStart', 'recordingStop', 'recordingStatus']) {
      await f.manager.action({ ...scope, action: { action: 'native', tabId: 'tab-1', command, partition: 'private' } })
      expect(f.calls).toContainEqual({ ...scope, action: { action: 'native', tabId: 'tab-1', command } })
    }
    for (const command of ['capture', 'importCookies', 'importBrowser', 'arbitrary'])
      await expect(f.manager.action({ ...scope, action: { action: 'native', tabId: 'tab-1', command } })).rejects.toThrow('Unsupported')
  })

  test('exposes settings metadata but strips native identifiers, recording paths and injected action fields', async () => {
    const f = fixture()
    Object.assign(f.state.contexts[0]!, { profiles: [{ id: 'default', name: 'Default', path: '/secret' }],
      defaults: { profileId: 'default', zoom: 1, colorScheme: 'system', viewport: null }, history: [{ url: 'https://example.com/', title: 'Example', path: '/secret' }] })
    Object.assign(f.state.contexts[0]!.tabs[0]!, { zoom: 1.5, colorScheme: 'dark', viewport: { width: 390, height: 844 },
      incognito: false, profileId: 'default', recording: true, recordingPath: '/secret/movie' })
    const snapshot = await f.manager.snapshot(scope)
    expect(snapshot.tabs[0]).toMatchObject({ zoom: 1.5, recording: true, profileId: 'default' })
    expect(snapshot.profiles).toEqual([{ id: 'default', name: 'Default' }])
    expect(JSON.stringify(snapshot)).not.toMatch(/secret|partition|webContentsId/)
    await f.manager.action({ ...scope, action: { action: 'configure', tabId: 'tab-1', zoom: 2, viewport: null, path: '/secret' } })
    expect(f.calls).toContainEqual({ ...scope, action: { action: 'configure', tabId: 'tab-1', zoom: 2, viewport: null } })
    for (const action of [{ action: 'configure', tabId: 'tab-1', zoom: 10 }, { action: 'configure', tabId: 'tab-1', viewport: { width: -1, height: 400 } }, { action: 'open', profileId: '/secret' }])
      await expect(f.manager.action({ ...scope, action })).rejects.toThrow('Invalid')
  })

  test('cancelling native site-data or profile confirmation performs no mutation', async () => {
    const f = fixture()
    f.state.approval = false
    Object.assign(f.state.contexts[0]!, { profiles: [{ id: 'profile-1', name: 'Personal' }] })
    await f.manager.action({ ...scope, action: { action: 'native', tabId: 'tab-1', command: 'clearCookies' } })
    await f.manager.action({ ...scope, action: { action: 'profile-delete', profileId: 'profile-1' } })
    expect(f.calls.some(call => call.action?.command === 'clearCookies' || call.action?.action === 'profile-delete')).toBe(false)
  })

  test('data resolves the scoped guest internally and rejects stale identity after native work', async () => {
    const f = fixture()
    const request = { action: 'profiles', webContentsId: 999, partition: 'foreign' }
    await f.manager.data({ ...scope, tabId: 'tab-1', request })
    expect(f.calls).toContainEqual({ ...scope, action: { action: 'status' } })
    expect(f.commands).toContainEqual({ data: request, id: 100 })
    await expect(f.manager.data({ ...scope, threadId: 'other', tabId: 'tab-1', request })).rejects.toThrow('unavailable')
    f.state.data = async () => { f.state.live = false; return {} }
    await expect(f.manager.data({ ...scope, tabId: 'tab-1', request })).rejects.toThrow('unavailable')
  })

  test('revalidates hosted identity after confirmations and before a data mutation', async () => {
    const f = fixture()
    const revoked = async () => { throw new Error('Hosted account changed') }
    await expect(f.manager.action({ ...scope, action: { action: 'native', tabId: 'tab-1', command: 'clearCookies' } }, revoked)).rejects.toThrow('Hosted account changed')
    expect(f.calls.some(call => call.action?.command === 'clearCookies')).toBe(false)
    let checks = 0
    f.state.data = async (_guard, authorize) => { await authorize(); return {} }
    await expect(f.manager.data({ ...scope, tabId: 'tab-1', request: { action: 'import-file' } }, () => {}, async () => {
      if (++checks > 1) throw new Error('Hosted account changed')
    })).rejects.toThrow('Hosted account changed')
    expect(checks).toBe(2)
  })

  test('loads saved profiles for an authorized empty chat without creating a guest', async () => {
    const f = fixture()
    f.state.contexts = []
    f.state.before = async () => {
      if (f.calls.at(-1)?.action?.action === 'status') {
        f.state.contexts = [{ ...scope, tabs: [], activeTabId: null } as any]
        Object.assign(f.state.contexts[0]!, { profiles: [{ id: 'default', name: 'Default' }] })
      }
    }
    expect((await f.manager.snapshot(scope)).profiles).toEqual([{ id: 'default', name: 'Default' }])
    expect(f.views).toHaveLength(0)
    expect(f.calls).toContainEqual({ ...scope, action: { action: 'status' } })
    const count = f.calls.filter(call => call.action?.action === 'status').length
    await f.manager.snapshot(scope)
    expect(f.calls.filter(call => call.action?.action === 'status')).toHaveLength(count)
  })

  test('coalesces page event bursts into one latest pending native report', async () => {
    const f = fixture()
    await f.manager.snapshot(scope)
    let release!: () => void
    f.state.report = () => new Promise<void>((resolve) => { release = resolve })
    const guest = f.views[0].webContents as Guest
    guest.emit('page-title-updated')
    await new Promise(resolve => setTimeout(resolve, 0))
    for (let index = 0; index < 1000; index++) {
      guest.url = `https://example.com/${index}`
      guest.emit('page-title-updated')
    }
    expect(f.calls.filter(call => call.action?.action === 'report')).toHaveLength(2)
    f.state.report = null
    release()
    await new Promise(resolve => setTimeout(resolve, 0))
    const reports = f.calls.filter(call => call.action?.action === 'report')
    expect(reports).toHaveLength(3)
    expect(reports[2].action.url).toBe('https://example.com/999')
  })

  test('bounds known views below titlebar and prevents stale cleanup from hiding the next tab', async () => {
    const f = fixture()
    f.state.contexts[0]!.tabs.push({ ...f.state.contexts[0]!.tabs[0]!, id: 'tab-2' })
    await f.manager.snapshot(scope)
    const bounds = { x: 500, y: 100, width: 1000, height: 1000 }
    f.manager.layout({ ...scope, tabId: 'tab-1', bounds })
    expect(f.views[0].bounds).toEqual({ x: 625, y: 125, width: 575, height: 775 })
    f.manager.layout({ ...scope, tabId: 'tab-2', bounds })
    f.manager.layout({ ...scope, tabId: 'tab-1', bounds: null })
    expect([...f.attached]).toEqual([f.views[1]])
    expect(() => f.manager.layout({ ...scope, tabId: 'tab-2', bounds: { ...bounds, y: 0 } })).toThrow('bounds')
    expect(() => f.manager.layout({ ...scope, tabId: 'tab-2', bounds: { ...bounds, x: NaN } })).toThrow('bounds')
    expect(() => f.manager.layout({ ...scope, threadId: 'other-thread', tabId: 'tab-2', bounds })).toThrow('unavailable')
    f.manager.layout({ ...scope, tabId: 'tab-2', bounds: null })
    expect(f.attached.size).toBe(0)
    expect(f.views[1].webContents.destroyed).toBe(false)
  })

  test('address shortcuts identify only the currently visible scoped guest', async () => {
    const f = fixture()
    await f.manager.snapshot(scope)
    const view = f.views[0]
    view.focusAddress()
    expect(f.addressFocus).toEqual([])
    f.manager.layout({ ...scope, tabId: 'tab-1', bounds: { x: 100, y: 100, width: 500, height: 400 } })
    view.focusAddress()
    expect(f.addressFocus).toEqual([{ scope, tabId: 'tab-1' }])
    expect(JSON.stringify(f.addressFocus)).not.toContain('webContentsId')
    f.manager.close()
    view.focusAddress()
    expect(f.addressFocus).toHaveLength(1)
  })

  test('a navigation the person did not start hands the keyboard back to the workspace', async () => {
    const f = fixture()
    await f.manager.snapshot(scope)
    f.manager.layout({ ...scope, tabId: 'tab-1', bounds: { x: 100, y: 100, width: 500, height: 400 } })
    const guest = f.views[0].webContents
    const host = f.window.webContents
    // Electron 33 focuses a native view as its main frame commits in the active window.
    const navigate = (details = { isMainFrame: true, isSameDocument: false }) => {
      guest.focused = false
      guest.emit('did-start-navigation', details)
      guest.focused = true
      guest.emit('focus')
      guest.emit('did-navigate')
    }
    // The agent's preview_open or reload while the person types in the composer.
    navigate()
    expect(host.focuses).toBe(1)
    // A click into the page, and in-page or subframe navigations, keep the page's focus.
    guest.emit('focus')
    navigate({ isMainFrame: true, isSameDocument: true })
    navigate({ isMainFrame: false, isSameDocument: false })
    expect(host.focuses).toBe(1)
    // Nothing to give back when the workspace did not have the keyboard.
    host.focused = false
    navigate()
    host.focused = true
    expect(host.focuses).toBe(1)
    // An address the person entered in the panel opens the page focused, as before.
    await f.manager.action({ ...scope, action: { action: 'navigate', tabId: 'tab-1', to: 'https://example.com/' } })
    navigate()
    expect(host.focuses).toBe(1)
  })

  test('removes guests after enrollment disappears and never recreates after window close', async () => {
    const f = fixture()
    await f.manager.snapshot(scope)
    f.state.contexts = []
    await f.manager.snapshot(scope)
    expect(f.views[0].webContents.destroyed).toBe(true)
    let release!: () => void
    f.state.before = () => new Promise<void>((resolve) => { release = resolve })
    const pending = f.manager.snapshot(scope)
    f.manager.close()
    expect(f.parking.destroyed).toBe(true)
    expect(f.parked.size).toBe(0)
    release()
    await expect(pending).rejects.toThrow('closed')
    expect(f.views).toHaveLength(1)
  })

  test('releases obsolete guests before admitting replacement tabs at the native view cap', async () => {
    const f = fixture()
    const context = f.state.contexts[0]!
    const tab = context.tabs[0]!
    context.tabs = Array.from({ length: 48 }, (_, index) => ({ ...tab, id: `tab-${index}` }))
    await f.manager.snapshot(scope)
    expect(f.parked.size).toBe(48)
    context.tabs = [...context.tabs.slice(1), { ...tab, id: 'replacement' }]
    await f.manager.snapshot(scope)
    expect(f.views[0].webContents.isDestroyed()).toBe(true)
    expect(f.parked.size).toBe(48)
    expect(f.views).toHaveLength(49)
  })

  test('native-created views enforce the same sandbox and registry boundary as existing browser tabs', async () => {
    let options: any
    const nativeSession = { setPermissionCheckHandler() {}, setPermissionRequestHandler() {}, clearStorageData: async () => {} }
    class View { webContents = new Guest(9); constructor(input: unknown) { options = input } }
    const native = createBrowserNative({ app: {}, BrowserWindow: {}, WebContentsView: View,
      session: { fromPartition: () => nativeSession }, dialog: {}, ipcMain: {}, shell: {},
      isAppUrl: (url: string) => url.startsWith('http://127.0.0.1:8787'), getBun: () => 'bun' })
    await expect(native.createView({}, 'untrusted-profile')).rejects.toThrow('Invalid browser profile')
    let addressShortcuts = 0
    let legacyReports = 0
    const view = await native.createView({ send() { legacyReports++ } }, 'freebuff-browser-test', () => { addressShortcuts++ })
    expect(view.webContents.loads).toEqual(['about:blank'])
    view.webContents.emit('did-navigate', {}, 'about:blank')
    expect(view.webContents.historyClears).toBe(0)
    view.webContents.emit('did-navigate', {}, 'https://example.com/')
    expect(view.webContents.historyClears).toBe(1)
    view.webContents.emit('did-navigate', {}, 'https://example.com/next')
    expect(view.webContents.historyClears).toBe(1)
    expect(options.webPreferences).toMatchObject({ session: nativeSession, sandbox: true,
      contextIsolation: true, nodeIntegration: false, nodeIntegrationInSubFrames: false,
      nodeIntegrationInWorker: false, webSecurity: true, allowRunningInsecureContent: false })
    expect(options.webPreferences.preload).toEndWith('/browser-preload.cjs')
    expect(native.isGuest(9)).toBe(true)
    expect(native.isManagedView(9)).toBe(true)
    for (const modifier of ['meta', 'control'])
      view.webContents.emit('before-input-event', { preventDefault() {} }, { type: 'keyDown', key: 'l', [modifier]: true })
    expect(addressShortcuts).toBe(2)
    expect(legacyReports).toBe(0)
    await expect(native.command(9, 'Freebuff.browser', { command: 'navigate', to: 'http://127.0.0.1:8787/api/auth' })).rejects.toThrow('Unsupported')
    view.webContents.close()
    expect(native.isGuest(9)).toBe(false)
    expect(native.isManagedView(9)).toBe(false)
  })

  test('a fixed page fits its panel with no crop, and agent clicks follow the fit', async () => {
    const sent: any[] = []
    const markers: any[] = []
    class View { webContents = Object.assign(new Guest(11), {
      send: (channel: string, value: unknown) => { if (channel === 'freebuff:browser-controller') markers.push(value) },
      debugger: { attached: false, isAttached() { return this.attached }, attach() { this.attached = true },
        sendCommand: async (method: string, params: unknown) => { sent.push({ method, params }) } },
    }) }
    const nativeSession = { setPermissionCheckHandler() {}, setPermissionRequestHandler() {}, clearStorageData: async () => {} }
    const native = createBrowserNative({ app: {}, BrowserWindow: {}, WebContentsView: View,
      session: { fromPartition: () => nativeSession }, dialog: {}, ipcMain: {}, shell: {}, isAppUrl: () => false })
    await native.createView({}, 'freebuff-browser-fit')
    await native.layoutViewport(11, { viewport: { width: 1280, height: 900 }, zoom: 1, width: 620, height: 540 })
    expect(sent.at(-1)).toEqual({ method: 'Emulation.setDeviceMetricsOverride', params: {
      width: 1280, height: Math.floor(540 / (620 / 1280)), deviceScaleFactor: 0, mobile: false, dontSetVisibleSize: true,
      scale: 620 / 1280 } })
    // CDP would put this CSS point at 760 / 0.484 in the page.
    const click = { type: 'mousePressed', x: 760, y: 430 }
    native.checkCommand(11, click, 'Input.dispatchMouseEvent')
    expect(click).toEqual({ type: 'mousePressed', x: 760 * 620 / 1280, y: 430 * 620 / 1280 })
    expect(markers.at(-1)).toEqual({ controller: 'agent', x: 760, y: 430 })
    // A page that already fits is drawn at the window's zoom, as the crop drew it.
    await native.layoutViewport(11, { viewport: { width: 390, height: 844 }, zoom: 1.25, width: 800, height: 900 })
    expect(sent.at(-1).params).toMatchObject({ width: 390, height: 900, scale: 1.25 })
    await native.layoutViewport(11, { viewport: null })
    expect(sent.at(-1)).toEqual({ method: 'Emulation.clearDeviceMetricsOverride', params: undefined })
    const unscaled = { type: 'mousePressed', x: 760, y: 430 }
    native.checkCommand(11, unscaled, 'Input.dispatchMouseEvent')
    expect(unscaled).toEqual({ type: 'mousePressed', x: 760, y: 430 })
  })

  test.each(['failed', 'destroyed'] as const)('does not expose a guest whose initial page is %s', async (outcome) => {
    let guest!: Guest
    let finish!: () => void
    let fail!: (error: Error) => void
    let started!: () => void
    const loading = new Promise<void>((resolve) => { started = resolve })
    class View {
      webContents = new Guest(10)
      constructor() {
        guest = this.webContents
        guest.loadURL = async (url: string) => {
          expect(url).toBe('about:blank')
          const pending = new Promise<void>((resolve, reject) => { finish = resolve; fail = reject })
          started()
          await pending
        }
      }
    }
    const nativeSession = { setPermissionCheckHandler() {}, setPermissionRequestHandler() {}, clearStorageData: async () => {} }
    const native = createBrowserNative({ app: {}, BrowserWindow: {}, WebContentsView: View,
      session: { fromPartition: () => nativeSession }, dialog: {}, ipcMain: {}, shell: {}, isAppUrl: () => false })
    let published = false
    const opening = native.createView({}, 'freebuff-browser-pending').then((view: unknown) => { published = true; return view })
    await loading
    expect(published).toBe(false)
    if (outcome === 'failed') fail(new Error('Initial page failed'))
    else { guest.close(); finish() }
    await expect(opening).rejects.toThrow(outcome === 'failed' ? 'Initial page failed' : 'closed while initializing')
    expect(guest.isDestroyed()).toBe(true)
    expect(native.isGuest(10)).toBe(false)
  })

  test('hosted and legacy shells use the same integrated native window chrome', () => {
    const colors = { background: '#1a1b1b', overlay: '#1a1b1b', overlaySymbol: '#ebecea' }
    expect(windowChrome('darwin', colors)).toMatchObject({ frame: true, titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 17, y: 17 } })
    expect(windowChrome('win32', colors)).toMatchObject({ frame: true, titleBarStyle: 'hidden', titleBarOverlay: { height: 48, color: colors.overlay } })
    expect(windowChrome('linux', colors)).toMatchObject({ frame: false, autoHideMenuBar: true })
  })
})

test('local-history browser scopes keep guests, reports and events separate from identical cloud selectors', async () => {
  const f = fixture()
  const local = { ...scope, source: 'local-history' }
  f.state.contexts.push({ ...local, tabs: [{ ...f.state.contexts[0]!.tabs[0]!, url: 'http://localhost:4321/' }], activeTabId: 'tab-1' })
  const cloudSnapshot = await f.manager.snapshot(scope)
  const localSnapshot = await f.manager.snapshot(local)
  expect(f.views).toHaveLength(2)
  expect(cloudSnapshot.tabs[0].url).toBe('http://localhost:3001/')
  expect(localSnapshot.tabs[0].url).toBe('http://localhost:4321/')
  expect(f.calls.some(call => call.source === 'local-history' && call.action?.action === 'report')).toBe(true)
  expect(f.changes).toContainEqual({ scope: local, snapshot: localSnapshot })
  await expect(f.manager.snapshot({ ...scope, source: 'forged' })).rejects.toThrow('source')
})


test('a late hide after the parking window is destroyed does not touch its native surface', async () => {
  const f = fixture()
  await f.manager.snapshot(scope)
  f.manager.layout({ ...scope, tabId: 'tab-1', bounds: { x: 0, y: 48, width: 600, height: 400 } })
  f.parking.destroy()
  f.parking.getContentBounds = () => { throw new Error('Object has been destroyed') }
  expect(() => f.manager.layout({ ...scope, tabId: 'tab-1', bounds: null })).not.toThrow()
})
