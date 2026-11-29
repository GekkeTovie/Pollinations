import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { afterEach, describe, expect, test } from 'bun:test'
import { HOSTED_WORKSPACE_ENVIRONMENTS, HOSTED_WORKSPACE_ORIGIN } from '../../common/src/desktop-cloud/hosted-workspace'

const { HOSTED_ORIGINS, HOSTED_ORIGIN, MEDIA_SCHEME, hostedPartition, onHostedOrigin, createHostedWorkspace } = require('./hosted-workspace.cjs')

const connection = {
  projectId: 'project-1', projectName: 'Local project', sessionId: 'session-1', bindingId: 'binding-1',
  phase: 'connected', executionEnabled: true,
}
const dispose: Array<() => void> = []
afterEach(() => { for (const close of dispose.splice(0)) close() })

function fixture(options: Record<string, unknown> = {}) {
  const handlers = new Map<string, (...args: any[]) => Promise<any>>()
  const calls: Array<{ operation: string; value?: unknown }> = []
  const external: string[] = []
  const cookies: unknown[] = []
  const partitions: string[] = []
  const windows: FakeWindow[] = []
  const local = { hidden: false, shown: 0, focused: 0, isDestroyed: () => false, isMinimized: () => false,
    hide() { this.hidden = true }, show() { this.hidden = false; this.shown++ }, focus() { this.focused++ } }
  const state = {
    bootstrap: { url: `${HOSTED_ORIGIN}/`, accountId: 'account-1', sessionToken: 'native-session-secret' },
    status: { accountId: 'account-1' as string | null, enabled: true, connections: [connection],
      localProjects: [{ projectId: 'project-1', projectName: 'Local project' }] },
    remoteUser: { id: 'account-1', banned: false } as { id: string; banned: boolean } | null,
    terminalRead: null as (() => Promise<unknown>) | null,
    remoteStatus: 200, localError: null as (Error & { status?: number }) | null,
    picked: { canceled: false, filePaths: ['/native/chosen-folder'] },
    approved: 1, pickerCalls: 0, consentCalls: 0, consent: null as any,
    clearCalls: 0, clearOptions: [] as { storages: string[] }[],
    beforeClear: null as (() => Promise<void>) | null, failClear: false,
    localStorage: new Map<string, string>(), cookieJar: ['stale-crash-cookie'],
    permissionCheck: null as any, permissionRequest: null as any,
    protocols: new Map<string, (request: Request) => Promise<Response>>(), fileRead: null as unknown,
    requestBlocker: null as any, networkEvents: [] as string[], authSignals: [] as AbortSignal[],
    beforeAuth: null as ((signal: AbortSignal) => Promise<void>) | null,
    beforeConsent: null as (() => Promise<void>) | null,
    beforeEnroll: null as (() => void | Promise<void>) | null,
    enrollResult: connection,
    failLoad: false,
    /** Thrown by the next bootstrap requests, one each. */
    bootstrapFailures: [] as Array<Error & { status?: number }>,
    navigationError: null as (Error & { code: string }) | null,
    beforeLoad: null as (() => Promise<void>) | null,
    browserError: null as (Error & { status?: number }) | null,
    autoReady: true,
    profileNotice: null as null | { title: string; detail: string; steps: string[] },
    beforeLogout: undefined as (() => Promise<void>) | undefined,
    nativeBusy: false, activityError: false,
    elevationRequests: [] as Array<{ id: string; command: string; reason: string; cwd: string; createdAt: number }>,
    recentFolders: [] as unknown[],
  }
  const hostedSession = {
    cookies: { set: async (cookie: unknown) => { cookies.push(cookie); state.cookieJar.push((cookie as { value: string }).value); state.networkEvents.push('set-cookie') } },
    setPermissionCheckHandler: (handler: unknown) => { state.permissionCheck = handler },
    setPermissionRequestHandler: (handler: unknown) => { state.permissionRequest = handler },
    webRequest: { onBeforeRequest: (handler: unknown) => { state.requestBlocker = handler } },
    protocol: {
      isProtocolHandled: (scheme: string) => state.protocols.has(scheme),
      handle: (scheme: string, handler: (request: Request) => Promise<Response>) => {
        if (state.protocols.has(scheme)) throw new Error('already handled')
        state.protocols.set(scheme, handler)
      },
    },
    closeAllConnections: async () => { state.networkEvents.push('close-connections') },
    clearAuthCache: async () => { state.networkEvents.push('clear-auth-cache') },
    clearCache: async () => { state.networkEvents.push('clear-cache') },
    flushStorageData: () => { state.networkEvents.push('flush-storage') },
    clearStorageData: async (options: { storages: string[] }) => {
      state.clearCalls++; state.clearOptions.push(options)
      await state.beforeClear?.()
      if (state.failClear) throw new Error('Storage unavailable')
      if (options.storages.includes('localstorage')) state.localStorage.clear()
      if (options.storages.includes('cookies')) state.cookieJar.length = 0
      state.networkEvents.push('clear')
    },
    fetch: async (url: string, options: RequestInit) => {
      expect(url).toBe(`${new URL(state.bootstrap.url).origin}/api/workspace/auth`)
      expect(options.credentials).toBe('include')
      expect(options.redirect).toBe('error')
      const signal = options.signal as AbortSignal
      state.authSignals.push(signal)
      await state.beforeAuth?.(signal)
      state.networkEvents.push('auth-response')
      return Response.json({ user: state.remoteUser }, { status: state.remoteStatus })
    },
  }
  class FakeWindow extends EventEmitter {
    destroyed = false
    shown = 0
    focused = 0
    hidden = false
    maximized = false
    minimized = false
    backs = 0
    forwards = 0
    menuRecording = false
    sent: unknown[][] = []
    loaded = ''
    popup: (input: { url: string }) => { action: string } = () => ({ action: 'deny' })
    webContents = Object.assign(new EventEmitter(), {
      mainFrame: { url: 'about:blank' },
      getURL: () => this.webContents.mainFrame.url,
      setWindowOpenHandler: (handler: typeof this.popup) => { this.popup = handler },
      canGoBack: () => true,
      canGoForward: () => true,
      goBack: () => { this.backs++ },
      goForward: () => { this.forwards++ },
      setIgnoreMenuShortcuts: (value: boolean) => { this.menuRecording = value },
      send: (...args: unknown[]) => { this.sent.push(args) },
    })
    constructor(readonly options: any) { super(); windows.push(this) }
    isDestroyed() { return this.destroyed }
    isMinimized() { return false }
    isFullScreen() { return false }
    isMaximized() { return this.maximized }
    maximize() { this.maximized = true }
    unmaximize() { this.maximized = false }
    minimize() { this.minimized = true }
    hide() { this.hidden = true }
    show() { this.shown++ }
    focus() { this.focused++ }
    close() {
      let cancelled = false
      this.emit('close', { preventDefault: () => { cancelled = true } })
      if (!cancelled) this.destroy()
    }
    destroy() { if (!this.destroyed) { this.destroyed = true; this.emit('closed') } }
    async loadURL(url: string) {
      await state.beforeLoad?.()
      if (state.failLoad) throw new Error('offline')
      this.loaded = url
      this.webContents.mainFrame.url = url
      if (state.navigationError) throw state.navigationError
      if (state.autoReady) await handlers.get('hosted-workspace:ready')!({ sender: this.webContents, senderFrame: this.webContents.mainFrame })
    }
  }
  const manager = createHostedWorkspace({
    BrowserWindow: FakeWindow,
    session: { fromPartition: (partition: string) => { partitions.push(partition); return hostedSession } },
    ipcMain: { handle: (channel: string, handler: (...args: any[]) => Promise<any>) => handlers.set(channel, handler) },
    dialog: {
      showOpenDialog: async () => { state.pickerCalls++; await state.beforeConsent?.(); return state.picked },
      showMessageBox: async (_window: unknown, options: unknown) => {
        state.consentCalls++; state.consent = options
        await state.beforeConsent?.()
        return { response: state.approved }
      },
    },
    localRequest: async (operation: string, value: unknown) => {
      calls.push({ operation, value })
      if (operation === 'bootstrap') { const failure = state.bootstrapFailures.shift(); if (failure) throw failure; return state.bootstrap }
      if (operation === 'status') { if (state.localError) throw state.localError; return state.status }
      if (operation === 'enroll' || operation === 'create-local-project') { await state.beforeEnroll?.(); return state.enrollResult }
      if (operation === 'appearance') return { accountId: 'account-1', installationId: 'install', preferences: {} }
      if (operation === 'activity') {
        if (state.activityError) throw new Error('Broker unavailable')
        return { busy: state.nativeBusy }
      }
      if (operation === 'elevations') {
        if ((value as any).requestId) { state.elevationRequests = state.elevationRequests.filter(request => request.id !== (value as any).requestId); return { ok: true } }
        return state.elevationRequests
      }
      if (operation === 'logout') { await state.beforeLogout?.(); state.status.accountId = null; return { ok: true } }
      if (operation === 'disconnect') return { ok: true }
      if (operation === 'release-chat') return { ok: true }
      if (operation === 'prepare-chat') { const input = value as any; return { projectId: input.projectId, threadId: input.threadId } }
      if (operation === 'project-branches') return { current: 'main', branches: ['main', 'feature'] }
      if (operation === 'runtime') return { location: (value as any).location ?? 'local', choices: ['local', 'cloud'] }
      if (operation === 'terminal' && (value as any).operation === 'read' && state.terminalRead) return state.terminalRead()
      if (operation === 'terminal') return (value as any).operation === 'attach' ? { viewerId: 'viewer-1', frames: [] } : {}
      if (operation === 'project-setup') return { completed: true }
      if (operation === 'files' && (value as any).operation === 'read' && state.fileRead) return state.fileRead
      if (operation === 'profile-notice') return { notice: state.profileNotice ?? null }
      if (operation === 'diagnose') return { ok: true, echo: value }
      if (operation === 'files' || operation === 'git') return { files: [] }
      if (operation === 'open-in-root') return { root: '/Users/me/repo' }
      if (operation === 'sites-context') return { compatible: true, sites: [] }
      if (operation === 'recent-project-folders') return { folders: state.recentFolders }
      if (operation === 'browser') {
        if (state.browserError) throw state.browserError
        return { contexts: [] }
      }
      throw new Error('Unexpected operation')
    },
    openExternal: async (url: string) => { external.push(url) },
    getLocalWindow: () => local,
    isLocalSender: (event: unknown) => event === 'trusted-local',
    appVersion: '1.2.3',
    platform: 'test',
    // One attempt unless a test is about launch retries.
    openRetryDelaysMs: [],
    ...options,
  })
  const event = (options: { subframe?: boolean; url?: string; otherWindow?: boolean } = {}) => {
    const sender = options.otherWindow ? { mainFrame: { url: `${HOSTED_ORIGIN}/` } } : windows.at(-1)!.webContents
    if (options.url) sender.mainFrame.url = options.url
    return { sender, senderFrame: options.subframe ? { url: sender.mainFrame.url } : sender.mainFrame }
  }
  const invoke = (operation: string, sender: unknown, ...args: unknown[]) => handlers.get(`hosted-workspace:${operation}`)!(sender, ...args)
  const open = () => invoke('open', 'trusted-local')
  dispose.push(() => { for (const win of windows) win.destroy() })
  return { state, calls, external, cookies, partitions, windows, local, manager, event, invoke, open }
}

const flush = async () => { await new Promise(resolve => setTimeout(resolve, 0)) }

test('Diagnose adds main\'s own folders, keeps paths out of the page\'s request, and clears display caches natively', async () => {
  const cleared: unknown[] = []
  const f = fixture({
    diagnoseFolders: () => ({ userData: '/u', logs: '/u/logs', crashDumps: '/u/Crashpad' }),
    displayCaches: () => ({ UNDO_REF: 'native:display-caches', clear: async (sessions: unknown[]) => { cleared.push(sessions.length); return { ok: true, undoRef: 'native:display-caches' } }, undo: () => ({ ok: true, message: 'undone' }) }),
  })
  await f.open()
  await f.invoke('diagnose', f.event(), { operation: 'scan', options: { deep: true } })
  expect(f.calls.at(-1)).toEqual({ operation: 'diagnose', value: { operation: 'scan', options: { deep: true }, native: { userData: '/u', logs: '/u/logs', crashDumps: '/u/Crashpad' }, accountId: 'account-1' } })
  await expect(f.invoke('diagnose', f.event(), { operation: 'scan', native: { logs: '/etc' } })).rejects.toThrow('Invalid diagnostics request')
  await expect(f.invoke('diagnose', f.event(), { operation: 'repair', kind: 'trust-git-folder', ref: '/etc/passwd' })).rejects.toThrow('Invalid diagnostics request')
  await expect(f.invoke('diagnose', f.event({ subframe: true }), { operation: 'scan' })).rejects.toThrow()
  expect(await f.invoke('diagnose', f.event(), { operation: 'repair', kind: 'clear-display-caches' })).toEqual({ ok: true, undoRef: 'native:display-caches' })
  expect(cleared).toHaveLength(1)
  expect(await f.invoke('diagnose', f.event(), { operation: 'undo', undoRef: 'native:display-caches' })).toEqual({ ok: true, message: 'undone' })
  expect(f.calls.filter(call => call.operation === 'diagnose')).toHaveLength(1)
})

test('a profile inside a sync folder is warned about once the workspace opens', async () => {
  const f = fixture()
  f.state.profileNotice = { title: "Freebuff's profile is inside OneDrive", detail: 'OneDrive locks files.', steps: ['Exclude it.'] }
  await f.open()
  await flush()
  expect(f.calls.some(call => call.operation === 'profile-notice')).toBe(true)
  expect(f.state.consent).toMatchObject({ type: 'warning', message: "Freebuff's profile is inside OneDrive", detail: 'OneDrive locks files.\n\nExclude it.' })
})

test('selected-project discovery forwards only an opaque selector from the trusted hosted frame', async () => {
  const f = fixture()
  await f.open()
  await f.invoke('status', f.event(), 'project-1')
  expect(f.calls.at(-1)).toEqual({ operation: 'status', value: { accountId: 'account-1', projectId: 'project-1' } })
  const count = f.calls.length
  await expect(f.invoke('status', f.event(), '/private/folder')).rejects.toThrow('Invalid project selector')
  await expect(f.invoke('status', f.event({ subframe: true }), 'project-1')).rejects.toThrow()
  expect(f.calls).toHaveLength(count)
})

describe('hosted workspace native authority', () => {
  test('the hosted preload exposes only the versioned native contract, never the local renderer bridge', async () => {
    const exposed: Record<string, any> = {}
    const invoked: unknown[][] = []
    const sent: unknown[][] = []
    const listeners = new Map<string, (...args: any[]) => void>()
    runInNewContext(readFileSync(join(import.meta.dir, 'hosted-preload.cjs'), 'utf8'), {
      process: { platform: 'darwin', argv: ['electron', '--freebuff-host-version=1.2.3'] },
      require: (name: string) => {
        expect(name).toBe('electron')
        return {
          contextBridge: { exposeInMainWorld: (key: string, value: unknown) => { exposed[key] = value } },
          ipcRenderer: {
            send: (...args: unknown[]) => { sent.push(args) },
            invoke: async (...args: unknown[]) => { invoked.push(args) },
            on: (channel: string, listener: (...args: any[]) => void) => { listeners.set(channel, listener) },
            removeListener: (channel: string) => { listeners.delete(channel) },
          },
        }
      },
    })
    expect(Object.keys(exposed)).toEqual(['freebuffHost'])
    const host = exposed.freebuffHost
    expect(Object.keys(host).sort()).toEqual([
      'activity', 'appVersion', 'appearance', 'browser', 'buildSha', 'chatFork', 'claudeRollback', 'codexForkBeforeTurn', 'codexRollback', 'completeProjectSetup', 'customTitleBar', 'diagnostics', 'disconnect', 'discordPresence', 'elevations', 'files', 'git', 'launchId', 'localConversations', 'localHistoryPanels', 'localMcp', 'localProjects', 'nativeAgents', 'nativeProtocolVersion', 'onTextContextMenu', 'openExternal', 'openIn', 'openLocalProject', 'platform', 'prepareLocalChat', 'projectBranches', 'protocolVersion', 'quit', 'ready', 'releaseLocalChat', 'returnToDesktop', 'runtime', 'setTheme', 'shortcuts', 'sideChat', 'signOut', 'sitesContext', 'sitesPublish', 'status', 'tasks', 'terminal', 'textEdit', 'updates', 'window', 'worktreeFork',
    ])
    const quitRequests: number[] = []
    const unsubscribeQuit = host.quit.onRequest((id: number) => quitRequests.push(id))
    expect(sent).toEqual([['close:ready', true]])
    listeners.get('close:request')!({}, { id: 1, kind: 'tab' })
    listeners.get('close:request')!({}, { id: 2, kind: 'quit' })
    expect(quitRequests).toEqual([2])
    host.quit.answer(2, false)
    expect(sent.at(-1)).toEqual(['close:answer', 2, false])
    unsubscribeQuit()
    expect(listeners.has('close:request')).toBe(false)
    expect(sent.at(-1)).toEqual(['close:ready', false])
    expect(host.protocolVersion).toBe(1)
    expect(host.localHistoryPanels).toBe(true)
    expect(host.chatFork).toBe(true)
    expect(host.sideChat).toBe(true)
    expect(host.claudeRollback).toBe(true)
    expect(host.codexRollback).toBe(true)
    expect(host.codexForkBeforeTurn).toBe(true)
    expect(host.git.pullRequest).toBe(true)
    expect(host.appVersion).toBe('1.2.3')
    expect(host.nativeProtocolVersion).toBe(3)
    expect(Object.isFrozen(host)).toBe(true)
    expect(Object.isFrozen(host.browser)).toBe(true)
    expect(Object.isFrozen(host.window)).toBe(true)
    expect(Object.isFrozen(host.terminal)).toBe(true)
    await host.status()
    await host.openLocalProject('/untrusted/argument')
    await host.disconnect('session-1')
    await host.returnToDesktop()
    expect(invoked).toEqual([
      ['hosted-workspace:status'], ['hosted-workspace:enroll'],
      ['hosted-workspace:disconnect', 'session-1'], ['hosted-workspace:return'],
    ])
    const cards: unknown[] = []
    const unsubscribeUpdates = host.updates.onCard((card: unknown) => cards.push(card))
    expect(invoked.at(-1)).toEqual(['hosted-workspace:update-listening', true])
    listeners.get('hosted-workspace:update-card')!({}, { phase: 'armed', version: '2.0.0' })
    expect(cards).toEqual([{ phase: 'armed', version: '2.0.0' }])
    unsubscribeUpdates()
    unsubscribeUpdates()
    expect(listeners.has('hosted-workspace:update-card')).toBe(false)
    expect(invoked.filter(call => call[0] === 'hosted-workspace:update-listening')).toEqual([
      ['hosted-workspace:update-listening', true], ['hosted-workspace:update-listening', false],
    ])
    await host.updates.action('install')
    expect(invoked.at(-1)).toEqual(['hosted-workspace:update-action', 'install'])
    expect(Object.isFrozen(host.updates)).toBe(true)
    await host.discordPresence.enabled()
    expect(invoked.at(-1)).toEqual(['discord:enabled'])
    await host.discordPresence.setEnabled('off')
    expect(invoked.at(-1)).toEqual(['discord:setEnabled', false])
    expect(Object.isFrozen(host.discordPresence)).toBe(true)
    await host.diagnostics.run({ deep: true })
    expect(invoked.at(-1)).toEqual(['hosted-workspace:diagnose', { operation: 'scan', options: { deep: true } }])
    await host.diagnostics.repair({ kind: 'trust-git-folder', ref: 'r', path: '/etc' })
    expect(invoked.at(-1)).toEqual(['hosted-workspace:diagnose', { operation: 'repair', kind: 'trust-git-folder', ref: 'r' }])
    await host.diagnostics.undo('u')
    expect(invoked.at(-1)).toEqual(['hosted-workspace:diagnose', { operation: 'undo', undoRef: 'u' }])
    expect(Object.isFrozen(host.diagnostics)).toBe(true)
    const browserData ={ projectId: 'project-1', threadId: 'chat-1', tabId: 'tab-1', request: { action: 'profiles' } }
    await host.browser.data(browserData)
    expect(invoked.at(-1)).toEqual(['hosted-workspace:browser-data', browserData])
    const addressEvents: unknown[] = []
    const unsubscribe = host.browser.onFocusAddress((scope: unknown, tabId: string) => addressEvents.push({ scope, tabId }))
    const scope = { projectId: `desktop-${'a'.repeat(64)}`, threadId: 'chat-1' }
    listeners.get('hosted-workspace:browser-focus-address')!({}, { scope, tabId: 'tab-1' })
    expect(addressEvents).toEqual([{ scope, tabId: 'tab-1' }])
    unsubscribe()
    expect(listeners.has('hosted-workspace:browser-focus-address')).toBe(false)
    const textMenus: unknown[] = []
    const stopTextMenu = host.onTextContextMenu((params: unknown) => textMenus.push(params))
    const params = { isEditable: true, editFlags: { canPaste: true } }
    listeners.get('text-context-menu')!({ sender: 'not-exposed' }, params)
    expect(textMenus).toEqual([params])
    await host.textEdit('paste')
    expect(invoked.at(-1)).toEqual(['hosted-workspace:text-edit', 'paste', undefined])
    stopTextMenu()
    expect(listeners.has('text-context-menu')).toBe(false)
  })

  test('text editing targets only the trusted hosted main frame and rejects arbitrary commands', async () => {
    const f = fixture()
    await f.open()
    const edits: string[] = []
    Object.assign(f.windows[0]!.webContents, { paste: () => edits.push('paste') })
    expect(await f.invoke('text-edit', f.event(), 'paste')).toBe(true)
    expect(edits).toEqual(['paste'])
    for (const command of ['executeJavaScript', 'constructor', '__proto__', null])
      expect(await f.invoke('text-edit', f.event(), command)).toBe(false)
    await expect(f.invoke('text-edit', f.event({ subframe: true }), 'paste')).rejects.toThrow('Untrusted')
    await expect(f.invoke('text-edit', f.event({ otherWindow: true }), 'paste')).rejects.toThrow('Untrusted')
    await expect(f.invoke('text-edit', f.event({ url: 'https://example.com/' }), 'paste')).rejects.toThrow('Untrusted')
    expect(edits).toEqual(['paste'])
  })

  test('local chat preparation and terminal attachments require the trusted hosted frame and own account', async () => {
    const f = fixture()
    await f.open()
    const scope = { projectId: 'project-1', threadId: 'non-uuid-cloud-chat' }
    await expect(f.invoke('prepare-chat', f.event({ subframe: true }), scope)).rejects.toThrow('Untrusted')
    await expect(f.invoke('terminal', f.event({ subframe: true }), { ...scope, sessionId: 'right', operation: 'attach' })).rejects.toThrow('Untrusted')
    await expect(f.invoke('prepare-chat', f.event(), { ...scope, threadId: '../thread' })).rejects.toThrow('Invalid')
    expect(await f.invoke('prepare-chat', f.event(), { ...scope, accountId: 'forged' })).toEqual(scope)
    await f.invoke('terminal', f.event(), { ...scope, sessionId: 'right', operation: 'attach', accountId: 'forged', cwd: '/etc' })
    await f.invoke('runtime', f.event(), { ...scope, location: 'cloud', accountId: 'forged', cwd: '/etc' })
    expect(f.calls.find(call => call.operation === 'runtime')?.value).toEqual({ ...scope, location: 'cloud', accountId: 'account-1' })
    await expect(f.invoke('runtime', f.event(), { ...scope, location: 'arbitrary' })).rejects.toThrow('Invalid')
    await f.invoke('runtime', f.event(), { ...scope, location: 'worktree', sourceBranch: 'feature', accountId: 'forged' })
    expect(f.calls.filter(call => call.operation === 'runtime').at(-1)?.value).toEqual({ ...scope, location: 'worktree', sourceBranch: 'feature', accountId: 'account-1' })
    await expect(f.invoke('runtime', f.event(), { ...scope, location: 'worktree', sourceBranch: '-f' })).rejects.toThrow('Invalid')
    await expect(f.invoke('runtime', f.event(), { ...scope, location: 'local', sourceBranch: 'feature' })).rejects.toThrow('Invalid')
    // the first message reaches Desktop, which titles it to name the worktree's branch
    await f.invoke('runtime', f.event(), { ...scope, location: 'worktree', prompt: 'fix the login redirect' })
    expect(f.calls.filter(call => call.operation === 'runtime').at(-1)?.value).toEqual({ ...scope, location: 'worktree', prompt: 'fix the login redirect', accountId: 'account-1' })
    await expect(f.invoke('runtime', f.event(), { ...scope, location: 'local', prompt: 'fix it' })).rejects.toThrow('Invalid')
    await expect(f.invoke('runtime', f.event(), { ...scope, location: 'worktree', prompt: 'x'.repeat(2001) })).rejects.toThrow('Invalid')
    // a worktree chat's Fork: only the fork's id, never with a location
    const fork = { chatId: '9b2f5a4e-3c1d-4e8f-9a6b-2d7c1e0f3a4b' }
    await f.invoke('runtime', f.event(), { ...scope, fork })
    expect(f.calls.filter(call => call.operation === 'runtime').at(-1)?.value).toEqual({ ...scope, fork, accountId: 'account-1' })
    for (const invalid of [{ chatId: '../x' }, { ...fork, path: '/etc' }, null])
      await expect(f.invoke('runtime', f.event(), { ...scope, fork: invalid })).rejects.toThrow('Invalid')
    await expect(f.invoke('runtime', f.event(), { ...scope, location: 'worktree', fork })).rejects.toThrow('Invalid')
    await expect(f.invoke('project-branches', f.event({ subframe: true }), { projectId: 'project-1' })).rejects.toThrow('Untrusted')
    await expect(f.invoke('project-branches', f.event(), { projectId: 'project-1', branch: '-f' })).rejects.toThrow('Invalid')
    await f.invoke('project-branches', f.event(), { projectId: 'project-1', branch: 'feature', accountId: 'forged', path: '/etc' })
    expect(f.calls.find(call => call.operation === 'project-branches')?.value).toEqual({ projectId: 'project-1', branch: 'feature', accountId: 'account-1' })
    expect(f.calls.find((call) => call.operation === 'prepare-chat')?.value).toEqual({ ...scope, accountId: 'account-1' })
    expect(f.calls.find((call) => call.operation === 'terminal')?.value).toEqual({ ...scope, sessionId: 'right', operation: 'attach', accountId: 'account-1' })
  })

  test('releasing an archived chat requires the trusted hosted frame, an exact chat scope and the own account', async () => {
    const f = fixture()
    await f.open()
    const scope = { projectId: 'project-1', threadId: 'archived-chat' }
    await expect(f.invoke('release-chat', f.event({ subframe: true }), scope)).rejects.toThrow('Untrusted')
    await expect(f.invoke('release-chat', f.event(), { ...scope, threadId: '../thread' })).rejects.toThrow('Invalid')
    await expect(f.invoke('release-chat', f.event(), { ...scope, accountId: 'forged' })).rejects.toThrow('Invalid')
    await f.invoke('release-chat', f.event(), scope)
    expect(f.calls.filter(call => call.operation === 'release-chat').map(call => call.value)).toEqual([{ ...scope, accountId: 'account-1' }])
  })

  test('native authorization opens only safe links from the current hosted account', async () => {
    const f = fixture()
    await f.open()
    for (const url of ['file:///tmp/key', 'javascript:alert(1)', 'https://user:password@example.com'])
      await expect(f.invoke('open-external', f.event(), url)).rejects.toThrow('Invalid authorization link')
    await expect(f.invoke('open-external', f.event({ subframe: true }), 'https://accounts.example/oauth')).rejects.toThrow('Untrusted')
    expect(f.external).toEqual([])
    await f.invoke('open-external', f.event(), 'https://accounts.example/oauth')
    expect(f.external).toEqual(['https://accounts.example/oauth'])
    f.state.status.accountId = 'another-account'
    await expect(f.invoke('open-external', f.event(), 'https://accounts.example/other')).rejects.toThrow('account changed')
    expect(f.external).toHaveLength(1)
  })

  test('hosted shortcuts reach only the hosted renderer and retain validated menu bindings', async () => {
    const updates: unknown[] = []
    const f = fixture({ onShortcuts: (bindings: unknown) => { updates.push(bindings) } })
    await f.open()
    const win = f.windows[0]!
    f.manager.sendMenuCommand('close-tab')
    expect(win.sent.at(-1)).toEqual(['hosted-workspace:menu-command', 'close-tab'])
    f.manager.sendMenuCommand('pop-out-tab')
    expect(win.sent).toHaveLength(1)
    await f.invoke('menu-shortcuts', f.event(), { 'close-tab': 'Command+K', 'new-tab': null, settings: 'invalid', arbitrary: 'Command+Q' })
    expect(f.manager.shortcutBindings()).toEqual({ 'close-tab': 'Command+K', 'new-tab': null })
    expect(updates).toEqual([{ 'close-tab': 'Command+K', 'new-tab': null }])
    await f.invoke('shortcut-recording', f.event(), true)
    expect(win.menuRecording).toBe(true)
    await f.invoke('shortcut-recording', f.event(), false)
    expect(win.menuRecording).toBe(false)
    expect(() => f.invoke('shortcut-recording', f.event({ subframe: true }), true)).toThrow('Untrusted')
    expect(() => f.invoke('menu-shortcuts', f.event({ otherWindow: true }), {})).toThrow('Untrusted')
  })

  test('Files and Git use the trusted window account and preserve local history scope', async () => {
    const f = fixture()
    await f.open()
    const scope = { projectId: 'project-1', threadId: 'old-chat', source: 'local-history' }
    await expect(f.invoke('files', f.event({ subframe: true }), { ...scope, operation: 'list' })).rejects.toThrow('Untrusted')
    await expect(f.invoke('git', f.event({ subframe: true }), { ...scope, operation: 'changes', scope: 'all' })).rejects.toThrow('Untrusted')
    await expect(f.invoke('prepare-chat', f.event(), scope)).rejects.toThrow('Invalid')
    await f.invoke('files', f.event(), { ...scope, operation: 'list', cwd: '/private', accountId: 'forged' })
    await f.invoke('git', f.event(), { ...scope, operation: 'changes', scope: 'all', accountId: 'forged' })
    expect(f.calls.find(call => call.operation === 'files')?.value).toEqual({ ...scope, operation: 'list', directory: '', accountId: 'account-1' })
    expect(f.calls.find(call => call.operation === 'git')?.value).toEqual({ ...scope, operation: 'changes', scope: 'all', accountId: 'account-1' })
  })

  test('Open in sends only selectors to the broker and returns no path to the page', async () => {
    const opened: unknown[] = []
    const f = fixture({
      openTargets: () => [{ id: 'file-manager', label: 'Finder', kind: 'system', executable: '/x' }],
      openIn: async (request: unknown) => { opened.push(request); return { ok: true, path: '/Users/me/repo/a.ts', openedPath: '/Users/me/repo/a.ts', fallback: false } },
    })
    await f.open()
    expect(await f.invoke('open-targets', f.event())).toEqual([{ id: 'file-manager', label: 'Finder', kind: 'system' }])
    expect(() => f.invoke('open-targets', f.event({ subframe: true }))).toThrow('Untrusted')
    const chat = { projectId: 'project-1', threadId: 'chat-1' }
    expect(await f.invoke('open-in', f.event(), { ...chat, targetId: 'file-manager', path: 'src/a.ts', line: 3, root: '/etc' }))
      .toEqual({ ok: true, fallback: false })
    expect(f.calls.at(-1)).toEqual({ operation: 'open-in-root', value: { ...chat, accountId: 'account-1' } })
    expect(opened.at(-1)).toEqual({ targetId: 'file-manager', root: '/Users/me/repo', relativePath: 'src/a.ts', line: 3 })
    await f.invoke('open-in', f.event(), { projectId: 'project-1', targetId: 'file-manager' })
    expect(f.calls.at(-1)).toEqual({ operation: 'open-in-root', value: { projectId: 'project-1', accountId: 'account-1' } })
    const count = f.calls.length
    for (const input of [
      { ...chat, targetId: 'calc' },
      { ...chat, targetId: 'vscode', path: '../outside' },
      { ...chat, targetId: 'vscode', path: '/etc/passwd' },
      { ...chat, targetId: 'vscode', line: 3 },
      { projectId: 'project-1', targetId: 'vscode', path: 'src/a.ts' },
      { projectId: '/private', targetId: 'file-manager' },
    ]) await expect(f.invoke('open-in', f.event(), input)).rejects.toThrow()
    await expect(f.invoke('open-in', f.event({ subframe: true }), { ...chat, targetId: 'file-manager' })).rejects.toThrow('Untrusted')
    expect(f.calls).toHaveLength(count)
  })

  test('pins the reviewed exact HTTPS origin, including credentials and lookalikes', () => {
    expect(HOSTED_ORIGIN).toBe(HOSTED_WORKSPACE_ORIGIN)
    expect(onHostedOrigin(`${HOSTED_ORIGIN}/workspace/project`)).toBe(true)
    for (const value of [
      `${HOSTED_ORIGIN}.evil.example/`, `${HOSTED_ORIGIN}:444/`, HOSTED_ORIGIN.replace('https:', 'http:'),
      'https://user:password@staging-2-auth.freebuffweb.site/', 'file:///tmp/app.html', 'not a URL',
    ]) expect(onHostedOrigin(value)).toBe(false)
  })

  test('accepts a derived AWS slot auth origin and nothing beside it', () => {
    const slot = 'https://7.staging.freebuff.com'
    expect(onHostedOrigin(`${slot}/workspace/project`, slot)).toBe(true)
    for (const value of [
      `${slot}.evil.example/`, 'http://7.staging.freebuff.com/', 'https://07.staging.freebuff.com/',
      'https://api.7.staging.freebuff.com/', 'https://8.staging.freebuff.com/', `${slot}:444/`,
    ]) expect(onHostedOrigin(value, slot)).toBe(false)
    expect(onHostedOrigin(`${slot}/workspace`, 'https://7.staging.freebuff.com.evil.example')).toBe(false)
  })

  test.each([...HOSTED_WORKSPACE_ENVIRONMENTS])('isolates the hosted session on $authOrigin', async ({ authOrigin }) => {
    expect(HOSTED_ORIGINS).toEqual(HOSTED_WORKSPACE_ENVIRONMENTS.map(environment => environment.authOrigin))
    const f = fixture()
    f.state.bootstrap.url = `${authOrigin}/`
    await f.open()
    expect(f.partitions).toEqual([hostedPartition('account-1', authOrigin)])
    expect(f.cookies[0]).toMatchObject({ url: authOrigin })
    expect(await f.invoke('status', f.event())).toEqual(f.state.status)
    const other = HOSTED_WORKSPACE_ENVIRONMENTS.find(environment => environment.authOrigin !== authOrigin)!.authOrigin
    expect(hostedPartition('account-1', other)).not.toBe(f.partitions[0])
    let prevented = false
    f.windows[0]!.webContents.emit('will-navigate', { preventDefault() { prevented = true } }, `${other}/`)
    expect(prevented).toBe(true)
    await expect(f.invoke('status', f.event({ url: `${other}/` }))).rejects.toThrow('Untrusted')
    for (const url of [`${authOrigin}.evil.example/`, `${authOrigin}:444/`, authOrigin.replace('https:', 'http:'), `https://user:password@${new URL(authOrigin).host}/`]) {
      expect(onHostedOrigin(url, authOrigin)).toBe(false)
    }
  })

  test('untrusted open cannot bootstrap credentials or create a window', async () => {
    const f = fixture()
    await expect(f.invoke('open', 'untrusted')).rejects.toThrow('Untrusted')
    expect(f.calls).toEqual([])
    expect(f.windows).toHaveLength(0)
  })

  test.each(['http://localhost:3000', 'http://127.0.0.1:4312', 'http://[::1]:4312', 'https://localhost:4312'])(
    'source builds pin the configured local workspace and its cookie to %s', async authOrigin => {
      const f = fixture({ packaged: false, apiOrigin: 'http://localhost:3001', authOrigin })
      f.state.bootstrap.url = `${authOrigin}/`
      await f.open()
      const secure = authOrigin.startsWith('https:')
      expect(f.cookies).toEqual([{
        url: authOrigin, name: `${secure ? '__Secure-' : ''}next-auth.session-token`, value: 'native-session-secret',
        path: '/', secure, httpOnly: true, sameSite: 'lax',
      }])
      expect(f.partitions).toEqual([hostedPartition('account-1', authOrigin)])
      expect(await f.invoke('status', f.event())).toEqual(f.state.status)
      await expect(f.invoke('status', f.event({ subframe: true }))).rejects.toThrow('Untrusted')
      for (const other of ['http://localhost:3002/', 'https://freebuff.com/', 'https://evil.example/']) {
        let prevented = false
        f.windows[0]!.webContents.emit('will-navigate', { preventDefault() { prevented = true } }, other)
        expect(prevented).toBe(true)
        await expect(f.invoke('status', f.event({ url: other }))).rejects.toThrow('Untrusted')
      }
    },
  )

  test('local bootstrap is rejected in packaged apps and cannot choose a different dev origin', async () => {
    for (const [packaged, destination] of [
      [true, 'http://localhost:3000/'],
      [false, 'http://localhost:3002/'],
      [false, 'https://evil.example/'],
    ] as const) {
      const f = fixture({ packaged, apiOrigin: 'http://localhost:3001', authOrigin: 'http://localhost:3000' })
      f.state.bootstrap.url = destination
      await expect(f.open()).rejects.toThrow('Couldn’t open Freebuff')
      expect(f.cookies).toEqual([])
      expect(f.windows).toEqual([])
    }
  })

  test('a local dev reload waits for the replacement renderer to be ready', async () => {
    const f = fixture({ packaged: false, apiOrigin: 'http://localhost:3001', authOrigin: 'http://localhost:3000' })
    f.state.bootstrap.url = 'http://localhost:3000/'
    f.state.navigationError = Object.assign(new Error('initial load interrupted'), { code: 'ERR_ABORTED' })
    const opening = f.open()
    await flush()
    expect(f.windows[0]!.destroyed).toBe(false)
    expect(f.windows[0]!.shown).toBe(0)
    expect(f.local.hidden).toBe(false)
    await f.invoke('ready', f.event())
    await opening
    expect(f.windows[0]!.shown).toBe(1)
    expect(f.state.authSignals).toHaveLength(2)
  })

  test('an aborted local load that never becomes ready still times out', async () => {
    const f = fixture({ packaged: false, apiOrigin: 'http://localhost:3001', authOrigin: 'http://localhost:3000', readyTimeoutMs: 10 })
    f.state.bootstrap.url = 'http://localhost:3000/'
    f.state.navigationError = Object.assign(new Error('initial load interrupted'), { code: 'ERR_ABORTED' })
    await expect(f.open()).rejects.toThrow('taking too long')
    expect(f.windows[0]!.destroyed).toBe(true)
    expect(f.local.hidden).toBe(false)
  })

  test('aborted hosted loads and other local network failures still fail immediately', async () => {
    for (const local of [false, true]) {
      const f = fixture(local ? { packaged: false, apiOrigin: 'http://localhost:3001', authOrigin: 'http://localhost:3000' } : {})
      if (local) f.state.bootstrap.url = 'http://localhost:3000/'
      f.state.navigationError = Object.assign(new Error('navigation failed'), { code: local ? 'ERR_CONNECTION_REFUSED' : 'ERR_ABORTED' })
      await expect(f.open()).rejects.toThrow('navigation failed')
      expect(f.windows[0]!.destroyed).toBe(true)
    }
  })

  test('keeps the auth cookie in a private native session and returns no credential over IPC', async () => {
    const f = fixture()
    expect(await f.open()).toBeUndefined()
    expect(f.partitions).toHaveLength(1)
    expect(f.partitions[0]).toMatch(/^persist:freebuff-hosted-v1-[a-f0-9]{64}$/)
    expect(f.partitions[0]).not.toContain('account-1')
    expect(f.cookies).toEqual([{
      url: HOSTED_ORIGIN, name: '__Secure-next-auth.session-token', value: 'native-session-secret',
      path: '/', secure: true, httpOnly: true, sameSite: 'lax',
    }])
    const win = f.windows[0]!
    expect(win.options.webPreferences).toMatchObject({ sandbox: true, contextIsolation: true,
      nodeIntegration: false, nodeIntegrationInSubFrames: false, nodeIntegrationInWorker: false,
      webviewTag: false, webSecurity: true })
    expect(win.options.webPreferences.preload).toEndWith('/hosted-preload.cjs')
    expect(f.local.hidden).toBe(true)
    expect(win.shown).toBe(1)
    expect(f.state.permissionCheck()).toBe(false)
    let allowed: unknown
    f.state.permissionRequest(null, 'geolocation', (value: boolean) => { allowed = value })
    expect(allowed).toBe(false)
    expect(await f.invoke('status', f.event())).toEqual(f.state.status)
  })

  test('refuses a changed bootstrap destination before handing out the cookie', async () => {
    const f = fixture()
    f.state.bootstrap.url = 'https://evil.example/'
    await expect(f.open()).rejects.toThrow('Couldn’t open Freebuff')
    expect(f.cookies).toEqual([])
    expect(f.windows).toEqual([])
  })

  test('composer audio permission belongs only to the current hosted main frame', async () => {
    const f = fixture()
    await f.open()
    const win = f.windows[0]!
    const details = { isMainFrame: true, requestingUrl: `${HOSTED_ORIGIN}/`, mediaType: 'audio', mediaTypes: ['audio'] }
    expect(f.state.permissionCheck(win.webContents, 'media', HOSTED_ORIGIN, details)).toBe(true)
    let allowed: unknown
    const request = (patch = {}) => {
      f.state.permissionRequest(win.webContents, 'media', (value: boolean) => { allowed = value }, { ...details, ...patch })
      return allowed
    }
    expect(request()).toBe(true)
    expect(request({ isMainFrame: false })).toBe(false)
    expect(request({ mediaTypes: ['audio', 'video'] })).toBe(false)
    win.destroy()
    expect(request()).toBe(false)
  })

  test('keeps the hosted window hidden until its authenticated UI reports ready', async () => {
    const f = fixture()
    f.state.autoReady = false
    const opening = f.open()
    await flush()
    expect(f.windows[0]!.loaded).toBe(`${HOSTED_ORIGIN}/`)
    expect(f.windows[0]!.shown).toBe(0)
    expect(f.local.hidden).toBe(false)
    expect(f.manager.focus()).toBe(true)
    expect(f.windows[0]!.shown).toBe(0)
    await f.invoke('ready', f.event())
    await opening
    expect(f.windows[0]!.shown).toBe(1)
    expect(f.local.hidden).toBe(true)
  })

  test('bounds startup readiness and restores an actionable native window', async () => {
    const f = fixture({ readyTimeoutMs: 5 })
    f.state.autoReady = false
    await expect(f.open()).rejects.toThrow('taking too long')
    expect(f.windows[0]!.destroyed).toBe(true)
    expect(f.local.hidden).toBe(false)
  })

  test('startup timeout also interrupts stalled navigation and authentication', async () => {
    for (const stage of ['navigation', 'authentication']) {
      const f = fixture({ readyTimeoutMs: 5 })
      if (stage === 'navigation') f.state.beforeLoad = () => new Promise(() => {})
      else f.state.beforeAuth = signal => new Promise(resolve => {
        signal.addEventListener('abort', () => resolve(), { once: true })
      })
      await expect(f.open()).rejects.toThrow('taking too long')
      expect(f.windows[0]!.destroyed).toBe(true)
      expect(f.local.hidden).toBe(false)
    }
  })

  test('account changes while hydration waits cannot reveal the workspace', async () => {
    const f = fixture()
    f.state.autoReady = false
    const opening = f.open()
    await flush()
    f.state.remoteUser = null
    await f.invoke('ready', f.event())
    await expect(opening).rejects.toThrow('account changed')
    expect(f.windows[0]!.shown).toBe(0)
    expect(f.windows[0]!.destroyed).toBe(true)
    expect(f.calls).toContainEqual({ operation: 'logout', value: { accountId: 'account-1' } })
  })

  test('a folder browser conflict does not retire unrelated enrollment', async () => {
    const f = fixture({ browserNative: () => ({}) })
    f.state.browserError = Object.assign(new Error('The local folder connection changed'), { status: 409 })
    await f.open()
    await flush()
    expect(f.windows[0]!.destroyed).toBe(false)
    expect(f.calls.some(call => call.operation === 'disconnect')).toBe(false)
  })

  test('native window controls and history accept only the hosted top frame', async () => {
    const f = fixture()
    await f.open()
    await expect(f.invoke('window-action', f.event({ subframe: true }), 'close')).rejects.toThrow('Untrusted')
    await f.invoke('window-action', f.event(), 'maximize')
    expect(await f.invoke('window-state', f.event())).toMatchObject({ maximized: true, canGoBack: true, canGoForward: true })
    await f.invoke('window-action', f.event(), 'back')
    await f.invoke('window-action', f.event(), 'forward')
    expect(f.windows[0]!.backs).toBe(1)
    expect(f.windows[0]!.forwards).toBe(1)
    await expect(f.invoke('window-action', f.event(), 'executeJavaScript')).rejects.toThrow('Unknown')
  })

  test('closing on macOS hides the hosted window and Dock focus restores it', async () => {
    const f = fixture({ platform: 'darwin' })
    await f.open()
    await f.invoke('window-action', f.event(), 'close')
    expect(f.windows[0]!.hidden).toBe(true)
    expect(f.windows[0]!.destroyed).toBe(false)
    expect(f.local.hidden).toBe(true)
    expect(f.manager.focus()).toBe(true)
  })

  test('closing a fullscreen hosted window on macOS leaves fullscreen before it hides', async () => {
    const f = fixture({ platform: 'darwin' })
    await f.open()
    const win = f.windows[0]!
    let fullScreen = true
    Object.assign(win, { isFullScreen: () => fullScreen, setFullScreen: (value: boolean) => { fullScreen = value } })
    await f.invoke('window-action', f.event(), 'close')
    expect(fullScreen).toBe(false)
    expect(win.hidden).toBe(false)
    win.emit('leave-full-screen')
    expect(win.hidden).toBe(true)
    expect(win.destroyed).toBe(false)
  })

  test('rejects subframes, other windows and documents on an untrusted origin', async () => {
    const f = fixture()
    await f.open()
    expect(f.manager.isTrusted(f.event())).toBe(true)
    for (const sender of [f.event({ subframe: true }), f.event({ otherWindow: true })]) {
      expect(f.manager.isTrusted(sender)).toBe(false)
      await expect(f.invoke('status', sender)).rejects.toThrow('Untrusted')
      await expect(f.invoke('enroll', sender)).rejects.toThrow('Untrusted')
      await expect(f.invoke('disconnect', sender, connection.sessionId)).rejects.toThrow('Untrusted')
      await expect(f.invoke('return', sender)).rejects.toThrow('Untrusted')
      await expect(f.invoke('sign-out', sender)).rejects.toThrow('Untrusted')
      for (const operation of ['runtime', 'ready', 'window-state', 'window-action', 'browser-snapshot', 'browser-action', 'browser-layout', 'browser-data'])
        await expect(f.invoke(operation, sender, {})).rejects.toThrow('Untrusted')
    }
    expect(f.manager.isTrusted(f.event({ url: 'https://evil.example/' }))).toBe(false)
    await expect(f.invoke('status', f.event())).rejects.toThrow('Untrusted')
    expect(f.state.pickerCalls).toBe(0)
  })

  test('denies popups, redirects and webviews; only safe external links reach the OS browser', async () => {
    const f = fixture()
    await f.open()
    const win = f.windows[0]!
    let blocked = 0
    const event = { preventDefault: () => { blocked++ } }
    win.webContents.emit('will-navigate', event, `${HOSTED_ORIGIN}/workspace`)
    expect(blocked).toBe(0)
    win.webContents.emit('will-navigate', event, 'https://external.example/')
    win.webContents.emit('will-redirect', event, 'file:///private/secret')
    win.webContents.emit('will-attach-webview', event)
    expect(blocked).toBe(3)
    expect(win.popup({ url: 'https://external.example/page' })).toEqual({ action: 'deny' })
    expect(win.popup({ url: 'custom:launch-command' })).toEqual({ action: 'deny' })
    expect(f.external).toEqual(['https://external.example/', 'https://external.example/page'])
  })

  test('preview iframe redirects keep their Electron session and never open the OS browser', async () => {
    const f = fixture()
    await f.open()
    const win = f.windows[0]!
    let blocked = 0
    const event = { preventDefault: () => { blocked++ } }
    const preview = 'https://preview.example/'
    // Electron exposes frame identity on the event and on the legacy args.
    win.webContents.emit('will-redirect', { ...event, isMainFrame: false }, preview)
    win.webContents.emit('will-redirect', event, preview, false, false)
    expect(blocked).toBe(0)
    expect(f.external).toEqual([])
    win.webContents.emit('will-redirect', { ...event, isMainFrame: true }, preview)
    expect(blocked).toBe(1)
    expect(f.external).toEqual([preview])
    win.webContents.emit('will-redirect', { ...event, isMainFrame: false }, 'file:///private/secret')
    win.webContents.emit('will-redirect', event, 'custom:launch-command', false, false)
    expect(blocked).toBe(3)
    expect(f.external).toEqual([preview])
  })

  test('opens only the native selection without an additional approval, ignoring page arguments', async () => {
    const f = fixture()
    await f.open()
    expect(await f.invoke('enroll', f.event(), { projectPath: '/page/chosen-secret' })).toEqual(connection)
    expect(f.state.pickerCalls).toBe(1)
    expect(f.state.consentCalls).toBe(0)
    expect(f.calls.filter(c => c.operation === 'enroll')).toEqual([
      { operation: 'enroll', value: { projectPath: '/native/chosen-folder', accountId: 'account-1', remember: true } },
    ])
  })

  test('browser data refuses a changed account before reaching native profile access', async () => {
    const f = fixture()
    await f.open()
    f.state.remoteUser = { id: 'different-account', banned: false }
    await expect(f.invoke('browser-data', f.event(), {
      projectId: 'project-1', threadId: 'chat-1', tabId: 'tab-1', request: { action: 'profiles' },
    })).rejects.toThrow('account changed')
    await flush()
    expect(f.windows[0]!.destroyed).toBe(true)
    expect(f.calls).toContainEqual({ operation: 'logout', value: { accountId: 'account-1' } })
  })

  test('cancelling the native folder picker opens no folder', async () => {
    const f = fixture()
    await f.open()
    f.state.picked.canceled = true
    expect(await f.invoke('enroll', f.event())).toBeNull()
    expect(f.state.consentCalls).toBe(0)
    expect(f.calls.some(c => c.operation === 'enroll')).toBe(false)
  })

  test('a sign-out while the folder picker is open cannot enroll and revokes the previous session', async () => {
    const f = fixture()
    await f.open()
    f.state.beforeConsent = async () => { f.state.remoteUser = null }
    await expect(f.invoke('enroll', f.event())).rejects.toThrow('account changed')
    await flush()
    expect(f.calls.some(c => c.operation === 'enroll')).toBe(false)
    expect(f.calls).toContainEqual({ operation: 'logout', value: { accountId: 'account-1' } })
    expect(f.windows[0]!.destroyed).toBe(true)
    expect(f.local.hidden).toBe(false)
    expect(f.state.clearCalls).toBe(2)
  })

  test('an account switch during enrollment revokes the newly connected folder before returning it', async () => {
    const f = fixture()
    await f.open()
    f.state.beforeEnroll = () => { f.state.remoteUser = { id: 'different-account', banned: false } }
    await expect(f.invoke('enroll', f.event())).rejects.toThrow('account changed')
    await flush()
    expect(f.calls).toContainEqual({ operation: 'logout', value: { accountId: 'account-1' } })
    expect(f.windows[0]!.destroyed).toBe(true)
  })

  test('serializes native folder selection so a second page call cannot stack folder pickers', async () => {
    const f = fixture()
    await f.open()
    let release!: () => void
    f.state.beforeConsent = () => new Promise<void>(resolve => { release = resolve })
    const pending = f.invoke('enroll', f.event())
    await flush()
    await expect(f.invoke('enroll', f.event())).rejects.toThrow('already open')
    release()
    await pending
    expect(f.state.pickerCalls).toBe(1)
  })

  test('disconnect accepts only a session owned by this native broker', async () => {
    const f = fixture()
    await f.open()
    await expect(f.invoke('disconnect', f.event(), 'other-session')).rejects.toThrow('Unknown')
    await expect(f.invoke('disconnect', f.event(), '../bad')).rejects.toThrow('Invalid')
    await f.invoke('disconnect', f.event(), connection.sessionId)
    expect(f.calls.filter(c => c.operation === 'disconnect')).toEqual([
      { operation: 'disconnect', value: { sessionId: connection.sessionId, accountId: 'account-1' } },
    ])
  })

  test('policy revocation is terminal, but a transient status failure preserves the window', async () => {
    const f = fixture()
    await f.open()
    f.state.localError = new Error('offline')
    await expect(f.invoke('status', f.event())).rejects.toThrow('offline')
    expect(f.windows[0]!.destroyed).toBe(false)
    f.state.localError = Object.assign(new Error('revoked'), { status: 403 })
    await expect(f.invoke('status', f.event())).rejects.toThrow('revoked')
    await flush()
    expect(f.windows[0]!.destroyed).toBe(true)
    expect(f.calls).toContainEqual({ operation: 'disconnect', value: { accountId: 'account-1' } })
  })

  test('web navigation after logout closes the hosted account and restores native controls', async () => {
    const f = fixture()
    await f.open()
    f.state.remoteUser = null
    f.windows[0]!.webContents.emit('did-navigate-in-page')
    await flush()
    expect(f.windows[0]!.destroyed).toBe(true)
    expect(f.local.hidden).toBe(false)
    expect(f.state.status.accountId).toBeNull()
    expect(f.calls).toContainEqual({ operation: 'logout', value: { accountId: 'account-1' } })
  })

  test('load failure leaves the native entry available and clears the hosted credential', async () => {
    const f = fixture()
    f.state.failLoad = true
    await expect(f.open()).rejects.toThrow('offline')
    await flush()
    expect(f.local.hidden).toBe(false)
    expect(f.windows[0]!.destroyed).toBe(true)
    expect(f.state.clearCalls).toBe(2)
  })

  test.each(['darwin', 'win32', 'linux'])('returning to Desktop or a renderer crash clears hosted cookies and preserves the broker on %s', async (platform) => {
    let quitRequests = 0
    const f = fixture({ platform, requestQuit: () => { quitRequests++ } })
    await f.open()
    await f.invoke('return', f.event())
    await flush()
    expect(f.windows[0]!.destroyed).toBe(true)
    expect(quitRequests).toBe(0)
    expect(f.local.hidden).toBe(false)
    expect(f.state.clearCalls).toBe(2)
    await f.open()
    f.windows[1]!.webContents.emit('render-process-gone')
    await flush()
    expect(f.local.hidden).toBe(false)
    expect(f.state.clearCalls).toBe(4)
    expect(f.partitions[0]).toBe(f.partitions[1])
  })

  test('closing aborts native auth, blocks new requests and clears cookies after the final response', async () => {
    const f = fixture()
    await f.open()
    f.state.networkEvents.length = 0
    f.state.beforeAuth = signal => new Promise<void>(resolve => {
      signal.addEventListener('abort', () => resolve(), { once: true })
    })
    const pending = f.invoke('status', f.event())
    await flush()
    f.manager.close()
    await expect(pending).rejects.toThrow()
    await flush()
    expect(f.state.authSignals.at(-1)?.aborted).toBe(true)
    expect(f.state.networkEvents).toEqual(['flush-storage', 'auth-response', 'close-connections', 'clear-auth-cache', 'clear', 'clear-cache'])
    let blocked: unknown
    f.state.requestBlocker({}, (value: unknown) => { blocked = value })
    expect(blocked).toEqual({ cancel: true })
    expect(f.state.clearCalls).toBe(2)
    expect(f.calls.some(call => call.operation === 'disconnect')).toBe(false)
  })

  test('persists only UI storage in an account-and-origin-scoped partition', async () => {
    const f = fixture()
    f.state.localStorage.set('policy-dismissed', '1')
    await f.open()
    expect(f.state.cookieJar).toEqual(['native-session-secret'])
    expect(f.state.networkEvents.indexOf('clear')).toBeLessThan(f.state.networkEvents.indexOf('set-cookie'))
    expect(f.state.requestBlocker).toBeNull()
    f.manager.close()
    await flush()
    expect(f.state.cookieJar).toEqual([])
    expect(f.state.localStorage.get('policy-dismissed')).toBe('1')
    f.state.bootstrap.sessionToken = 'fresh-native-session'
    await f.open()
    expect(f.state.cookieJar).toEqual(['fresh-native-session'])
    expect(f.state.localStorage.get('policy-dismissed')).toBe('1')
    expect(f.partitions[0]).toBe(f.partitions[1])
    for (const options of f.state.clearOptions) {
      expect(options.storages).not.toContain('localstorage')
      expect(options.storages).toEqual(['cookies', 'filesystem', 'indexdb', 'shadercache', 'websql', 'serviceworkers', 'cachestorage'])
    }
    expect(hostedPartition('account-1')).not.toBe(hostedPartition('account-2'))
    expect(hostedPartition('account-1')).not.toBe(hostedPartition('account-1', 'https://other-environment.invalid'))
  })

  test('reopening waits for old cleanup before bootstrapping a new cookie', async () => {
    const f = fixture()
    await f.open()
    let release!: () => void
    f.state.beforeClear = () => new Promise<void>(resolve => { release = resolve })
    f.manager.close()
    await flush()
    const opening = f.open()
    await flush()
    expect(f.windows).toHaveLength(1)
    expect(f.cookies).toHaveLength(1)
    f.state.beforeClear = null
    release()
    await opening
    expect(f.windows).toHaveLength(2)
    expect(f.state.cookieJar).toEqual(['native-session-secret'])
    expect(f.state.requestBlocker).toBeNull()
  })

  test('unremovable crash credentials prevent loading instead of reusing old authentication', async () => {
    const f = fixture()
    f.state.failClear = true
    await expect(f.open()).rejects.toThrow('Storage unavailable')
    expect(f.windows).toHaveLength(0)
    expect(f.cookies).toHaveLength(0)
    expect(f.state.authSignals).toHaveLength(0)
    let blocked: unknown
    f.state.requestBlocker({}, (value: unknown) => { blocked = value })
    expect(blocked).toEqual({ cancel: true })
  })

  test('an enrollment completing after close revokes only its new session and leaves a newer window intact', async () => {
    const f = fixture()
    await f.open()
    f.state.enrollResult = { ...connection, sessionId: 'new-enrollment-session' }
    let release!: () => void
    f.state.beforeEnroll = () => new Promise<void>(resolve => { release = resolve })
    const pending = f.invoke('enroll', f.event())
    await flush()
    f.manager.close()
    await f.open()
    release()
    await expect(pending).rejects.toThrow('Workspace closed')
    expect(f.calls.filter(call => call.operation === 'disconnect')).toEqual([
      { operation: 'disconnect', value: { sessionId: 'new-enrollment-session', accountId: 'account-1' } },
    ])
    expect(f.windows[1]!.destroyed).toBe(false)
    expect(await f.invoke('status', f.event())).toEqual(f.state.status)
  })

  test('returning to Desktop during a repeated enrollment preserves its already-connected work', async () => {
    const f = fixture()
    await f.open()
    let release!: () => void
    f.state.beforeEnroll = () => new Promise<void>(resolve => { release = resolve })
    const pending = f.invoke('enroll', f.event())
    await flush()
    f.manager.close()
    release()
    await expect(pending).rejects.toThrow('Workspace closed')
    expect(f.calls.some(call => call.operation === 'disconnect')).toBe(false)
  })
})


test('appearance bridge requires the hosted top frame, matching account, and a bounded selector', async () => {
  const f = fixture(); await f.open()
  await expect(f.invoke('appearance', f.event({ subframe: true }), {})).rejects.toThrow()
  await expect(f.invoke('appearance', f.event(), { source: 'x'.repeat(201) })).rejects.toThrow()
  await expect(f.invoke('appearance', f.event(), { accountId: 'other' })).rejects.toThrow()
  const result = await f.invoke('appearance', f.event(), {})
  expect(result.accountId).toBe('account-1')
  expect(f.calls.find(c => c.operation === 'appearance')?.value).toEqual({ accountId: 'account-1' })
  f.state.remoteUser = { id: 'other', banned: false }
  await expect(f.invoke('appearance', f.event(), {})).rejects.toThrow()
  expect(f.calls.filter(c => c.operation === 'appearance')).toHaveLength(1)
})

test('the window frame theme is accepted only from the trusted hosted frame, and only a valid report', async () => {
  const reports: unknown[][] = []
  const f = fixture({ onTheme: (...args: unknown[]) => { reports.push(args); return args[0] === 'light' } })
  await f.open()
  await expect(f.invoke('theme', f.event({ subframe: true }), 'light')).rejects.toThrow('Untrusted')
  await expect(f.invoke('theme', f.event({ otherWindow: true }), 'light')).rejects.toThrow('Untrusted')
  expect(reports).toEqual([])
  await f.invoke('theme', f.event(), 'light', { color: '#edeeed', symbolColor: '#181a19' })
  expect(reports).toEqual([['light', { color: '#edeeed', symbolColor: '#181a19' }, f.windows.at(-1)!.webContents.id]])
  await expect(f.invoke('theme', f.event(), 'sepia')).rejects.toThrow('Invalid theme')
})


test('explicit hosted sign-out clears native auth and hosted storage before returning', async () => {
  const f = fixture()
  await f.open()
  await f.invoke('sign-out', f.event())
  await flush()
  expect(f.calls).toContainEqual({ operation: 'logout', value: { accountId: 'account-1' } })
  expect(f.state.status.accountId).toBeNull()
  expect(f.windows[0]!.destroyed).toBe(true)
  expect(f.state.cookieJar).toHaveLength(0)
  expect(f.local.hidden).toBe(false)
})


test('native sign-out finishes before the signed-in launcher can be revealed', async () => {
  const f = fixture()
  await f.open()
  const pending = Promise.withResolvers<void>()
  f.state.beforeLogout = () => pending.promise
  const logout = f.invoke('sign-out', f.event())
  await flush()
  expect(f.local.hidden).toBe(true)
  expect(f.windows[0]!.destroyed).toBe(false)
  pending.resolve()
  await logout
  expect(f.state.status.accountId).toBeNull()
  expect(f.local.hidden).toBe(false)
})


test('failed native logout remains retryable instead of pretending sign-out succeeded', async () => {
  const f = fixture()
  await f.open()
  f.state.beforeLogout = async () => { throw new Error('Native unavailable') }
  await expect(f.invoke('sign-out', f.event())).rejects.toThrow('Native unavailable')
  expect(f.windows[0]!.destroyed).toBe(false)
  expect(f.local.hidden).toBe(true)
  f.state.beforeLogout = undefined
  await f.invoke('sign-out', f.event())
  expect(f.state.status.accountId).toBeNull()
})

test('hosted quit checks combine Cloud activity with native work and stay cautious when the broker is unavailable', async () => {
  const f = fixture()
  await f.open()
  expect(f.manager.isOpen()).toBe(true)
  expect((await f.manager.checkQuit()).busy).toBe(false)
  await f.invoke('activity', f.event(), true)
  expect((await f.manager.checkQuit()).busy).toBe(true)
  await f.invoke('activity', f.event(), false)
  f.state.nativeBusy = true
  expect((await f.manager.checkQuit()).busy).toBe(true)
  f.state.nativeBusy = false
  f.state.activityError = true
  expect((await f.manager.checkQuit()).busy).toBe(true)
  await expect(f.invoke('activity', f.event({ subframe: true }), false)).rejects.toThrow('Untrusted')
  f.windows[0]!.destroy()
  expect(f.manager.isOpen()).toBe(false)
  expect(await f.manager.checkQuit()).toBeNull()
})

describe('the updater in the hosted workspace', () => {
  const fakeUpdater = () => {
    const actions: string[] = []
    const checks: string[] = []
    return {
      actions, checks,
      card: { phase: 'armed', version: '2.0.0', currentVersion: '1.0.0' } as unknown,
      pending() { return this.card },
      act: (action: string) => { actions.push(action); return 'installing' },
      checkNow: async (mode: string) => { checks.push(mode); return { status: 'current' } },
    }
  }

  test('only the trusted hosted frame reads cards, acts and checks, and it reaches the updater', async () => {
    const updater = fakeUpdater()
    const f = fixture({ updates: () => updater })
    await f.open()
    expect(await f.invoke('update-pending', f.event())).toEqual(updater.card)
    expect(await f.invoke('update-action', f.event(), 'install')).toBe('installing')
    expect(await f.invoke('update-check', f.event())).toEqual({ status: 'current' })
    expect(updater.actions).toEqual(['install'])
    expect(updater.checks).toEqual(['settings'])
    for (const operation of ['update-pending', 'update-action', 'update-check', 'update-listening'])
      await expect(f.invoke(operation, f.event({ subframe: true }), 'install')).rejects.toThrow('Untrusted')
    await expect(f.invoke('update-action', f.event(), { install: true })).rejects.toThrow('Invalid update action')
    expect(updater.actions).toEqual(['install'])
  })

  test('before the updater starts, the page is told there is nothing rather than failing', async () => {
    const f = fixture()
    await f.open()
    expect(await f.invoke('update-pending', f.event())).toBeNull()
    expect(await f.invoke('update-action', f.event(), 'install')).toBe('ignored')
    expect(await f.invoke('update-check', f.event())).toEqual({ status: 'unavailable' })
  })

  test('the surface exists only while the workspace has replaced the local window', async () => {
    const f = fixture()
    const surface = f.manager.updateSurface
    expect(surface.isOpen()).toBe(false)
    expect(surface.window()).toBeNull()
    await f.open()
    expect(f.local.hidden).toBe(true)
    expect(surface.isOpen()).toBe(true)
    expect(surface.window()).toBe(f.windows[0])
    surface.send({ phase: 'ready', version: '2.0.0', currentVersion: '1.0.0' })
    expect(f.windows[0]!.sent.at(-1)).toEqual(['hosted-workspace:update-card', { phase: 'ready', version: '2.0.0', currentVersion: '1.0.0' }])
    f.windows[0]!.destroy()
    expect(surface.isOpen()).toBe(false)
    surface.send(null)
    expect(await surface.confirmIdle()).toBe(true)
  })

  test('a subscription counts until it ends, the document is replaced or the renderer dies', async () => {
    const f = fixture()
    await f.open()
    const surface = f.manager.updateSurface
    expect(surface.listening()).toBe(false)
    await f.invoke('update-listening', f.event(), true)
    await f.invoke('update-listening', f.event(), true)
    await f.invoke('update-listening', f.event(), false)
    expect(surface.listening()).toBe(true)
    await f.invoke('update-listening', f.event(), false)
    await f.invoke('update-listening', f.event(), false)
    expect(surface.listening()).toBe(false)
    await f.invoke('update-listening', f.event(), true)
    f.windows[0]!.webContents.emit('did-navigate-in-page')
    expect(surface.listening()).toBe(true)
    f.windows[0]!.webContents.emit('did-navigate')
    expect(surface.listening()).toBe(false)
    await f.invoke('update-listening', f.event(), true)
    f.windows[0]!.webContents.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 1 })
    expect(surface.listening()).toBe(false)
    await expect(f.invoke('update-listening', f.event(), 'yes')).rejects.toThrow()
  })

  test('idle comes from a fresh activity report, and each report reaches the updater', async () => {
    const reports: boolean[] = []
    const f = fixture({ onActivity: (lapsed: boolean) => reports.push(lapsed) })
    await f.open()
    const surface = f.manager.updateSurface
    const now = Date.now()
    expect(surface.activity(now)).toBeNull()
    await f.invoke('activity', f.event(), false)
    expect(surface.activity(Date.now())).toBe('idle')
    await f.invoke('activity', f.event(), true)
    expect(surface.activity(Date.now())).toBe('busy')
    // a page that stopped reporting proves nothing
    expect(surface.activity(Date.now() + 10 * 60_000)).toBeNull()
    // the first report follows a silence; the next does not
    expect(reports).toEqual([true, false])
    await expect(f.invoke('activity', f.event({ subframe: true }), false)).rejects.toThrow('Untrusted')
    expect(reports).toEqual([true, false])
  })

  test('before restarting on its own the updater gets the broker\'s word, as a quit does', async () => {
    const f = fixture()
    await f.open()
    const surface = f.manager.updateSurface
    expect(await surface.confirmIdle()).toBe(true)
    f.state.nativeBusy = true
    expect(await surface.confirmIdle()).toBe(false)
    f.state.nativeBusy = false
    await f.invoke('activity', f.event(), true)
    expect(await surface.confirmIdle()).toBe(false)
    await f.invoke('activity', f.event(), false)
    f.state.activityError = true
    expect(await surface.confirmIdle()).toBe(false)
  })
})

test('hosted administrator review shows one complete native prompt and never returns its contents to hosted code', async () => {
  const f = fixture()
  await f.open()
  f.state.approved = 0
  const request = { id: 'approval-1', command: 'whoami', reason: 'Audit', cwd: '/native/private-folder', createdAt: 1 }
  f.state.elevationRequests = [request]
  const pending = Promise.withResolvers<void>()
  f.state.beforeConsent = () => pending.promise
  const first = f.invoke('elevations', f.event())
  const second = f.invoke('elevations', f.event())
  await flush()
  expect(f.state.consentCalls).toBe(1)
  expect(f.state.consent).toMatchObject({ defaultId: 0, cancelId: 0, buttons: ['Deny', 'Approve command'] })
  expect(f.state.consent.message).toBe(request.reason)
  expect(f.state.consent.detail).toContain(`Command\n${request.command}`)
  expect(f.state.consent.detail).toContain(request.cwd)
  pending.resolve()
  expect(await first).toBeUndefined()
  expect(await second).toBeUndefined()
  expect(f.calls.filter(call => call.operation === 'elevations')).toEqual([
    { operation: 'elevations', value: { accountId: 'account-1' } },
    { operation: 'elevations', value: { accountId: 'account-1', requestId: request.id, approved: false } },
  ])
  await expect(f.invoke('elevations', f.event({ otherWindow: true }))).rejects.toThrow('Untrusted')
})

test('a native administrator prompt cannot approve after the Desktop account changes', async () => {
  const f = fixture()
  await f.open()
  f.state.elevationRequests = [{ id: 'approval-1', command: 'whoami', reason: 'Audit', cwd: '/native/private-folder', createdAt: 1 }]
  f.state.beforeConsent = async () => { f.state.status.accountId = 'replacement' }
  await expect(f.invoke('elevations', f.event())).rejects.toThrow('account changed')
  expect(f.calls.filter(call => call.operation === 'elevations')).toHaveLength(1)
})

test('first-project completion is fenced to the trusted hosted account', async () => {
  const f = fixture()
  await f.open()
  await f.invoke('project-setup', f.event())
  expect(f.calls).toContainEqual({ operation: 'project-setup', value: { accountId: 'account-1' } })
  const count = f.calls.length
  await expect(f.invoke('project-setup', f.event({ subframe: true }))).rejects.toThrow()
  await expect(f.invoke('project-setup', f.event({ otherWindow: true }))).rejects.toThrow()
  expect(f.calls).toHaveLength(count)
})

test('failed navigation reports its stage without credentials and successful launch has the same correlation id', async () => {
  const reports: any[] = []
  const f = fixture({ report: (value: unknown) => reports.push(value) })
  f.state.failLoad = true
  await expect(f.open()).rejects.toThrow()
  expect(reports.find(r => r.outcome === 'failed')).toMatchObject({ stage: 'navigation' })
  expect(JSON.stringify(reports)).not.toContain('native-session-secret')
  f.state.failLoad = false
  await f.open()
  const ready = reports.find(r => r.outcome === 'ready')
  expect(ready).toMatchObject({ stage: 'workspace' })
  expect(reports.some(r => r.outcome === 'started' && r.launchId === ready.launchId)).toBe(true)
  expect(f.windows.at(-1)!.options.webPreferences.additionalArguments).toContain(`--freebuff-launch-id=${ready.launchId}`)
})

describe('launch retries', () => {
  // What the Bun route answers when its API call times out or DNS is not up yet after boot.
  const timedOut = () => Object.assign(new Error('The operation timed out.'), { status: 400 })

  test('a transient launch failure opens on a later attempt instead of showing the error', async () => {
    const reports: any[] = []
    const f = fixture({ openRetryDelaysMs: [1, 1, 1], report: (value: unknown) => reports.push(value) })
    f.state.bootstrapFailures.push(timedOut(), Object.assign(new TypeError('fetch failed')))
    await f.open()
    expect(f.calls.filter(call => call.operation === 'bootstrap')).toHaveLength(3)
    expect(f.windows).toHaveLength(1)
    expect(f.windows[0]!.shown).toBe(1)
    expect(f.local.hidden).toBe(true)
    expect(reports.filter(r => r.outcome === 'failed').map(r => r.attempt)).toEqual([1, 2])
    expect(reports.find(r => r.outcome === 'ready')).toMatchObject({ stage: 'workspace', attempt: 3 })
  })

  test('a page that fails to load is reopened in a fresh window', async () => {
    const f = fixture({ openRetryDelaysMs: [1] })
    f.state.beforeLoad = async () => { f.state.failLoad = f.windows.length === 1 }
    await f.open()
    expect(f.windows).toHaveLength(2)
    expect(f.windows[0]!.destroyed).toBe(true)
    expect(f.windows[1]!.shown).toBe(1)
  })

  test('an outage still reaches the error screen once the attempts run out', async () => {
    const f = fixture({ openRetryDelaysMs: [1, 1] })
    f.state.bootstrapFailures.push(timedOut(), timedOut(), timedOut(), timedOut())
    await expect(f.open()).rejects.toThrow('The operation timed out.')
    expect(f.calls.filter(call => call.operation === 'bootstrap')).toHaveLength(3)
    expect(f.local.hidden).toBe(false)
  })

  test('no attempt starts after the retry window', async () => {
    const f = fixture({ openRetryDelaysMs: [1, 1], openRetryWindowMs: 0 })
    f.state.bootstrapFailures.push(timedOut(), timedOut())
    await expect(f.open()).rejects.toThrow('The operation timed out.')
    expect(f.calls.filter(call => call.operation === 'bootstrap')).toHaveLength(1)
  })

  test.each([401, 403, 409])('a refused launch (HTTP %s) is not retried', async status => {
    const f = fixture({ openRetryDelaysMs: [1, 1] })
    f.state.bootstrapFailures.push(Object.assign(new Error('Couldn’t connect. Try again.'), { status }))
    await expect(f.open()).rejects.toThrow('Couldn’t connect')
    expect(f.calls.filter(call => call.operation === 'bootstrap')).toHaveLength(1)
  })

  test('a changed destination or account is not retried', async () => {
    const destination = fixture({ openRetryDelaysMs: [1, 1] })
    destination.state.bootstrap.url = 'https://evil.example/'
    await expect(destination.open()).rejects.toThrow('Couldn’t open Freebuff')
    expect(destination.calls.filter(call => call.operation === 'bootstrap')).toHaveLength(1)

    const account = fixture({ openRetryDelaysMs: [1, 1] })
    account.state.remoteUser = { id: 'account-2', banned: false }
    await expect(account.open()).rejects.toThrow('account changed')
    expect(account.calls.filter(call => call.operation === 'bootstrap')).toHaveLength(1)
    expect(account.windows).toHaveLength(1)
  })

  test('quitting stops further attempts', async () => {
    let quitting = false
    const f = fixture({ openRetryDelaysMs: [1, 1], isQuitting: () => quitting })
    f.state.bootstrapFailures.push(timedOut(), timedOut())
    f.state.beforeLoad = async () => {}
    const opening = f.open()
    quitting = true
    await expect(opening).rejects.toThrow('The operation timed out.')
    expect(f.calls.filter(call => call.operation === 'bootstrap')).toHaveLength(1)
  })
})


test('closing the hosted window drains a pending terminal poll without output or an IPC error', async () => {
  const f = fixture()
  await f.open()
  const scope = { projectId: 'project-1', threadId: 'chat', sessionId: 'right' }
  await f.invoke('terminal', f.event(), { ...scope, operation: 'attach' })
  let reject!: (error: Error) => void
  f.state.terminalRead = () => new Promise((_, fail) => { reject = fail })
  const reading = f.invoke('terminal', f.event(), { ...scope, operation: 'read', viewerId: 'viewer-1' })
  f.manager.close()
  reject(new Error('Terminal view disconnected'))
  expect(await reading).toEqual({ frames: [], closed: true })
})

test('quitting drains terminal polls before the hosted window closes and skips further broker reads', async () => {
  let quitting = false
  const f = fixture({ isQuitting: () => quitting })
  await f.open()
  const scope = { projectId: 'project-1', threadId: 'chat', sessionId: 'right' }
  await f.invoke('terminal', f.event(), { ...scope, operation: 'attach' })
  let reject!: (error: Error) => void
  f.state.terminalRead = () => new Promise((_, fail) => { reject = fail })
  const read = { ...scope, operation: 'read', viewerId: 'viewer-1' }
  const reading = f.invoke('terminal', f.event(), read)
  quitting = true
  reject(new Error('fetch failed: broker stopped'))
  expect(await reading).toEqual({ frames: [], closed: true })
  expect(f.windows.at(-1)!.isDestroyed()).toBe(false)
  const calls = f.calls.length
  expect(await f.invoke('terminal', f.event(), read)).toEqual({ frames: [], closed: true })
  expect(f.calls.length).toBe(calls)
  await expect(f.invoke('terminal', f.event({ subframe: true }), read)).rejects.toThrow('Untrusted')
})

test('terminal read failures still surface while the hosted workspace is running', async () => {
  const f = fixture()
  await f.open()
  const scope = { projectId: 'project-1', threadId: 'chat', sessionId: 'right' }
  await f.invoke('terminal', f.event(), { ...scope, operation: 'attach' })
  f.state.terminalRead = async () => { throw new Error('broker unavailable') }
  await expect(f.invoke('terminal', f.event(), { ...scope, operation: 'read', viewerId: 'viewer-1' })).rejects.toThrow('broker unavailable')
})

test('local project creation accepts only window-scoped native folder receipts', async () => {
  const f = fixture()
  await f.open()
  const picked = await f.invoke('pick-project-folder', f.event())
  expect(picked).toEqual({ id: expect.any(String), name: 'chosen-folder' })
  expect(f.calls.some(c => c.operation === 'create-local-project' || c.operation === 'enroll')).toBe(false)
  const input = { id: crypto.randomUUID(), name: 'Garden', folderId: picked.id }
  await expect(f.invoke('create-local-project', f.event(), { ...input, projectPath: '/untrusted' })).rejects.toThrow('Invalid local project')
  await expect(f.invoke('create-local-project', f.event(), { ...input, folderId: 'unknown' })).rejects.toThrow('Choose the folder again')
  await expect(f.invoke('create-local-project', f.event(), { ...input, templateId: 'portfolio' })).rejects.toThrow('Invalid local project')
  expect(await f.invoke('create-local-project', f.event(), input)).toEqual(connection)
  expect(f.calls.find(c => c.operation === 'create-local-project')?.value).toEqual({
    id: input.id, name: 'Garden', projectPath: '/native/chosen-folder', accountId: 'account-1', templateId: undefined,
  })
  f.windows.at(-1)!.destroy()
  await f.open()
  await expect(f.invoke('create-local-project', f.event(), input)).rejects.toThrow('Choose the folder again')
})

test('agent project folders reach the page as names and window-scoped ids, and open by enrolling the folder', async () => {
  const f = fixture()
  f.state.recentFolders = [
    { path: '/Users/me/code/garden', name: 'garden', parentName: 'code', sources: ['claude-code', 'cursor'], lastActiveMs: Date.UTC(2026, 10, 1) },
    { path: 'relative/path', name: 'relative', parentName: '', sources: ['codex'], lastActiveMs: 0 },
    { path: '/Users/me/code/other', name: 'other', parentName: 'code', sources: ['unknown'], lastActiveMs: 0 },
  ]
  await f.open()
  const listed = await f.invoke('recent-project-folders', f.event())
  expect(f.calls.find(c => c.operation === 'recent-project-folders')?.value).toEqual({ accountId: 'account-1' })
  expect(listed).toEqual([{
    id: expect.stringMatching(/^[a-f0-9-]{36}$/), name: 'garden', parentName: 'code',
    sources: ['claude-code', 'cursor'], lastActiveAt: '2026-11-01T00:00:00.000Z',
  }])
  expect(JSON.stringify(listed)).not.toContain('/Users/me')
  await expect(f.invoke('recent-project-folders', f.event({ subframe: true }))).rejects.toThrow('Untrusted')
  await expect(f.invoke('open-recent-project-folder', f.event(), '/Users/me/code/garden')).rejects.toThrow('Invalid project folder')
  await expect(f.invoke('open-recent-project-folder', f.event(), crypto.randomUUID())).rejects.toThrow('Choose the folder again')
  expect(f.calls.some(c => c.operation === 'enroll')).toBe(false)
  expect(await f.invoke('open-recent-project-folder', f.event(), listed[0].id)).toEqual(connection)
  expect(f.calls.find(c => c.operation === 'enroll')?.value).toEqual({
    projectPath: '/Users/me/code/garden', accountId: 'account-1', remember: true,
  })
  expect(f.state.pickerCalls).toBe(0)
  f.windows.at(-1)!.destroy()
  await f.open()
  await expect(f.invoke('open-recent-project-folder', f.event(), listed[0].id)).rejects.toThrow('Choose the folder again')
})

test('local creation checks identity and disconnects a newly enrolled session if its window closes', async () => {
  const f = fixture()
  await f.open()
  f.state.enrollResult = { ...connection, sessionId: 'new-session' }
  f.state.beforeEnroll = () => { f.windows.at(-1)!.destroy() }
  await expect(f.invoke('create-local-project', f.event(), { id: crypto.randomUUID(), name: 'Garden', templateId: 'portfolio' })).rejects.toThrow()
  expect(f.calls).toContainEqual({ operation: 'disconnect', value: { sessionId: 'new-session', accountId: 'account-1' } })
})

test('a folder selection cannot survive an account change', async () => {
  const f = fixture()
  await f.open()
  f.state.beforeConsent = async () => { f.state.status.accountId = 'other' }
  await expect(f.invoke('pick-project-folder', f.event())).rejects.toThrow()
  expect(f.calls.some(c => c.operation === 'create-local-project')).toBe(false)
})

test('local Sites relay only a validated chat scope with the trusted account, streaming publish stages to that frame', async () => {
  const streamed: Array<{ operation: string; value: unknown }> = []
  const f = fixture({
    localStream: async (operation: string, value: unknown) => {
      streamed.push({ operation, value })
      return new Response([
        { type: 'stage', stage: 'building' }, { type: 'heartbeat' },
        { type: 'done', siteId: '8d0f7c62-4a5e-4b8a-9c1d-2e3f4a5b6c7d', environment: 'preview', url: 'https://x.page', extra: 'dropped' },
      ].map(line => JSON.stringify(line) + '\n').join(''), { headers: { 'content-type': 'application/x-ndjson' } })
    },
  })
  await f.open()
  const scope = { projectId: 'project-1', threadId: 'chat-1' }
  expect(await f.invoke('sites-context', f.event(), scope)).toEqual({ compatible: true, sites: [] })
  expect(f.calls.at(-1)).toEqual({ operation: 'sites-context', value: { ...scope, accountId: 'account-1' } })
  for (const invalid of [{ ...scope, projectPath: '/private' }, { ...scope, threadId: '../x' }, { ...scope, source: 'local-history' }])
    await expect(f.invoke('sites-context', f.event(), invalid)).rejects.toThrow('Invalid')
  await expect(f.invoke('sites-context', f.event({ subframe: true }), scope)).rejects.toThrow('Untrusted')
  const publishId = '11111111-1111-4111-8111-111111111111'
  const result = await f.invoke('sites-publish', f.event(), { ...scope, publishId, environment: 'preview', name: 'My app' })
  expect(result).toEqual({ type: 'done', siteId: '8d0f7c62-4a5e-4b8a-9c1d-2e3f4a5b6c7d', environment: 'preview', url: 'https://x.page' })
  expect(streamed).toEqual([{ operation: 'sites-publish', value: { ...scope, environment: 'preview', name: 'My app', accountId: 'account-1' } }])
  expect(f.windows.at(-1)!.sent).toContainEqual(['hosted-workspace:sites-publish-event', { publishId, event: { type: 'stage', stage: 'building' } }])
  for (const invalid of [
    { ...scope, publishId, environment: 'staging' },
    { ...scope, publishId, environment: 'preview', cwd: '/private' },
    { ...scope, publishId: 'nope', environment: 'preview' },
    { ...scope, publishId, environment: 'preview', siteId: 'slug' },
  ]) await expect(f.invoke('sites-publish', f.event(), invalid)).rejects.toThrow('Invalid')
  expect(streamed).toHaveLength(1)
})

test('a refused or interrupted local publish resolves to an error result', async () => {
  let reply = () => Response.json({ error: 'This chat is already publishing.' }, { status: 409 })
  const f = fixture({ localStream: async () => reply() })
  await f.open()
  const input = { projectId: 'project-1', threadId: 'chat-1', publishId: '11111111-1111-4111-8111-111111111111', environment: 'production' }
  expect(await f.invoke('sites-publish', f.event(), input)).toEqual({ type: 'error', message: 'This chat is already publishing.' })
  reply = () => new Response(JSON.stringify({ type: 'stage', stage: 'deploying' }) + '\n', { headers: { 'content-type': 'application/x-ndjson' } })
  expect((await f.invoke('sites-publish', f.event(), input)).message).toContain('stopped before it finished')
})

test('a playable file streams by range from the local server through an unguessable grant for this window', async () => {
  const streamed: Array<{ operation: string; value: unknown }> = []
  const bytes = new Uint8Array(100).map((_, i) => i)
  const f = fixture({
    localStream: async (operation: string, value: any) => {
      streamed.push({ operation, value })
      const [, start, end] = /^bytes=(\d+)-(\d+)$/.exec(value.range ?? 'bytes=0-99')!.map(Number)
      return new Response(bytes.slice(start, end + 1), { status: value.range ? 206 : 200, headers: {
        'content-type': 'video/mp4', 'content-length': String(end + 1 - start),
        ...(value.range ? { 'content-range': `bytes ${start}-${end}/100` } : {}), 'set-cookie': 'dropped' } })
    },
  })
  await f.open()
  const scope = { projectId: 'project-1', threadId: 'chat-1' }
  const serve = f.state.protocols.get(MEDIA_SCHEME)!
  f.state.fileRead = { ok: true, content: '', truncated: false, revision: 'r', readOnly: true, media: { kind: 'video', mimeType: 'video/mp4', size: 100 } }
  const url = await f.invoke('media-url', f.event(), { ...scope, path: 'out/V-M1.mp4', accountId: 'forged', cwd: '/private' })
  expect(url).toMatch(/^freebuff-media:\/\/file\/[A-Za-z0-9_-]{43}$/)
  expect(f.calls.at(-1)).toEqual({ operation: 'files', value: { ...scope, operation: 'read', path: 'out/V-M1.mp4', expanded: false, accountId: 'account-1' } })

  const partial = await serve(new Request(url, { headers: { range: 'bytes=10-19' } }))
  expect(partial.status).toBe(206)
  expect(partial.headers.get('content-range')).toBe('bytes 10-19/100')
  expect(partial.headers.get('set-cookie')).toBeNull()
  expect(new Uint8Array(await partial.arrayBuffer())).toEqual(bytes.slice(10, 20))
  expect(streamed.at(-1)).toEqual({ operation: 'media', value: { ...scope, path: 'out/V-M1.mp4', accountId: 'account-1', range: 'bytes=10-19' } })

  // Unknown grants, other hosts and writes never reach the local server.
  const count = streamed.length
  for (const request of [new Request('freebuff-media://file/guess'), new Request(url.replace('//file/', '//other/')), new Request(url, { method: 'POST', body: 'x' })])
    expect((await serve(request)).status).toBe(404)
  expect(streamed).toHaveLength(count)
  await expect(f.invoke('media-url', f.event({ subframe: true }), { ...scope, path: 'out/V-M1.mp4' })).rejects.toThrow('Untrusted')
  f.state.fileRead = { ok: true, content: 'text', truncated: false, revision: 'r' }
  await expect(f.invoke('media-url', f.event(), { ...scope, path: 'notes.md' })).rejects.toThrow('can’t be played')
  // A closed window's grants die with it.
  f.windows.at(-1)!.destroy()
  expect((await serve(new Request(url))).status).toBe(404)
})
