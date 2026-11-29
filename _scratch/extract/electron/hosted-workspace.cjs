'use strict'

const { registerLocalConversations } = require('./hosted-local-conversations.cjs')

const path = require('node:path')
const { createHash, randomBytes, randomUUID } = require('node:crypto')
const { isTrustedAppSender } = require('./ipc-sender.cjs')
const { runTextEdit } = require('./text-context-menu.cjs')
const { createHostedBrowser } = require('./hosted-browser.cjs')
const { createHostedTerminal } = require('./hosted-terminal.cjs')
const { filesRequest, gitRequest, tasksRequest, openInRequest } = require('./hosted-project-tools.cjs')
const { installDictationPermissions } = require('./dictation-permissions.cjs')
const { localWorkspaceOrigin } = require('./hosted-workspace-environment.cjs')
const { createBusySignal } = require('./busy.cjs')
const { hideWindow } = require('./close-guard.cjs')

// Reviewed workspace destinations, never a URL supplied by page script or a new
// environment knob. Broadening this requires shipping a new native boundary.
const HOSTED_ORIGIN = 'https://staging-2-auth.freebuffweb.site'
const HOSTED_ORIGINS = [HOSTED_ORIGIN, 'https://staging-auth.freebuff.com', 'https://freebuff.com']
// AWS slots serve auth/web on N.staging.freebuff.com (the API is on N.staging.codebuff.com).
// A rule rather than another list, so a new slot needs no new build of this native boundary.
const SLOT_AUTH_ORIGIN = /^https:\/\/([1-9][0-9]?)\.staging\.freebuff\.com$/
const isHostedAuthOrigin = origin => HOSTED_ORIGINS.includes(origin) || SLOT_AUTH_ORIGIN.test(origin)
const hostedPartition = (accountId, origin = HOSTED_ORIGIN) =>
  `persist:freebuff-hosted-v1-${createHash('sha256').update(JSON.stringify([origin, accountId])).digest('hex')}`
// Persist UI preferences only. Credentials, service workers, cached responses
// and application databases must not survive a hosted workspace lifetime.
const transientStorage = ['cookies', 'filesystem', 'indexdb', 'shadercache', 'websql', 'serviceworkers', 'cachestorage']
async function clearHostedRuntime(hostedSession) {
  await hostedSession.closeAllConnections()
  await hostedSession.clearAuthCache()
  await hostedSession.clearStorageData({ storages: transientStorage })
  await hostedSession.clearCache()
}
const onHostedOrigin = (value, origin = HOSTED_ORIGIN, localOrigin = null) => {
  try {
    const url = new URL(value)
    return (isHostedAuthOrigin(origin) || origin === localOrigin) && url.origin === origin && !url.username && !url.password
  } catch { return false }
}

// Playable project files stream to the hosted page from this computer's local server through a
// private scheme, so their bytes never cross a network. main.cjs registers it before ready:
// `secure` keeps an https page from treating it as mixed content, `stream` lets media seek.
const MEDIA_SCHEME = 'freebuff-media'
const MEDIA_SCHEME_PRIVILEGES = { standard: true, secure: true, stream: true }
const MEDIA_GRANT_MS = 6 * 60 * 60_000
const MEDIA_GRANTS_MAX = 64

// A launch failure that another attempt cannot fix: a refused account or destination.
const DEFINITIVE = Symbol('definitive launch failure')
const definitive = (error) => {
  if (error && typeof error === 'object') error[DEFINITIVE] = true
  return error
}
/**
 * Opening needs the Bun service, its API call, the page and two sign-in checks. Any
 * one failing at launch (DNS not up after boot, a 10 s API timeout, a cold service)
 * showed "Couldn't open Freebuff" until the user pressed Try again, which usually
 * worked: 15-20% of Windows first opens failed, against 7% later in a session
 * (2026-11-02). Attempts start only inside a bounded window, so an outage still
 * reaches the error screen within about a minute and a half at worst.
 */
const OPEN_RETRY_DELAYS_MS = [1_000, 3_000, 8_000]
const OPEN_RETRY_WINDOW_MS = 45_000
const retryableOpenFailure = (error) => !error?.[DEFINITIVE] && ![401, 403, 409].includes(error?.status)

/** Separate window/session and preload; the local app remains the native broker. */
function createHostedWorkspace({ BrowserWindow, session, ipcMain, dialog, localRequest, localStream, openExternal, showItemInFolder,
  getLocalWindow, isLocalSender, isQuitting = () => false, onFocus = () => {}, onShortcuts = () => {}, appVersion = '', buildSha = '',
  platform = process.platform, requestQuit, browserNative, getInterfaceSize, windowOptions = () => ({}),
  // Successful Windows opens reach p99 27 s, and this clock also covers the sign-in
  // checks; a retry is no faster, because each lifetime starts with an empty HTTP cache.
  attachWindow = () => {}, report = () => {}, readyTimeoutMs = 45_000,
  openRetryDelaysMs = OPEN_RETRY_DELAYS_MS, openRetryWindowMs = OPEN_RETRY_WINDOW_MS,
  packaged = true, apiOrigin, authOrigin, updates = () => null, onActivity = () => {}, onTheme = () => false,
  diagnoseFolders = () => ({}), displayCaches = () => null, openTargets = () => [], openIn }) {
  const localOrigin = localWorkspaceOrigin(apiOrigin, authOrigin, !packaged)
  const onWorkspaceOrigin = (value, origin) => onHostedOrigin(value, origin, localOrigin)
  let current = null
  let opening = null
  let choosing = false
  let retiring = null
  let cleaning = null
  const emit = (stage, outcome, context = {}, error) => {
    try {
      report({ stage, outcome, ...context,
        errorType: typeof error?.name === 'string' && /^[A-Za-z0-9_]{1,64}$/.test(error.name) ? error.name : undefined,
        code: /^[A-Z_0-9-]{1,64}$/.test(error?.code) ? error.code : undefined,
        status: typeof error?.status === 'number' ? error.status : undefined,
        fingerprint: error ? createHash('sha256').update(String(error?.message ?? error)).digest('hex').slice(0, 20) : undefined })
    } catch { /* Telemetry cannot interfere with launch or cleanup. */ }
  }

  // A media URL names an unguessable grant for one file in this window's lifetime; the page never
  // chooses a root or account. Every range re-authorizes the chat through the local server.
  const serveMedia = async (request) => {
    const state = current
    const url = new URL(request.url)
    const grant = url.hostname === 'file' && state && !state.closed && !state.retired
      ? state.media.get(url.pathname.slice(1))
      : undefined
    if (!grant || grant.expiresAt < Date.now() || !['GET', 'HEAD'].includes(request.method))
      return new Response(null, { status: 404 })
    const range = request.headers.get('range')
    let upstream
    try {
      upstream = await localStream('media', { ...grant.request, accountId: state.accountId, ...(range ? { range } : {}) },
        state.abort.signal)
    } catch {
      return new Response(null, { status: 502 })
    }
    if (![200, 206, 416].includes(upstream.status) ||
        (upstream.status !== 416 && upstream.headers.get('content-type')?.split(';')[0] !== grant.mimeType)) {
      await upstream.body?.cancel().catch(() => {})
      return new Response(null, { status: upstream.status === 200 ? 502 : upstream.status })
    }
    const headers = { 'Content-Type': grant.mimeType, 'Cache-Control': 'no-store', 'Accept-Ranges': 'bytes',
      'X-Content-Type-Options': 'nosniff' }
    for (const name of ['content-length', 'content-range']) {
      const value = upstream.headers.get(name)
      if (value) headers[name] = value
    }
    if (request.method === 'HEAD' || upstream.status === 416) await upstream.body?.cancel().catch(() => {})
    return new Response(request.method === 'HEAD' || upstream.status === 416 ? null : upstream.body,
      { status: upstream.status, headers })
  }

  const restoreLocal = () => {
    const local = getLocalWindow()
    if (!isQuitting() && local && !local.isDestroyed()) {
      if (local.isMinimized()) local.restore()
      local.show()
      local.focus()
    }
  }
  const trusted = (event, state = current) => !!state && !state.retired && !state.window.isDestroyed() &&
    event.sender === state.window.webContents && isTrustedAppSender(event, url => onWorkspaceOrigin(url, state.origin))
  const assertTrusted = (event, state = current) => {
    if (!state || current !== state || !trusted(event, state)) throw new Error('Untrusted desktop request')
    return state
  }
  const retire = (state, signedOut = false) => {
    if (state.retired || current !== state) return retiring
    state.retired = true
    // Complete native logout before revealing the native sign-in window.
    // The route is account-fenced so a stale window cannot log out a new user.
    const operation = signedOut ? 'logout' : 'disconnect'
    retiring = Promise.resolve().then(() => localRequest(operation, { accountId: state.accountId }))
      .catch(error => {
        if (signedOut && error?.status !== 409) { state.retired = false; throw error }
      })
      .then(() => { if (!state.window.isDestroyed()) state.window.destroy() })
      .finally(() => { retiring = null })
    // Identity probes may retire without awaiting; explicit sign-out awaits the same task.
    void retiring.catch(() => {})
    return retiring
  }
  const identity = async (state, projectId, trigger) => {
    if (current !== state || state.closed || state.retired) throw new Error('Workspace closed during the request')
    let status, response
    const authentication = state.session.fetch(`${state.origin}/api/workspace/auth`, {
      redirect: 'error', signal: AbortSignal.any([AbortSignal.timeout(10_000), state.abort.signal]),
      cache: 'no-store', credentials: 'include',
    })
    state.network.add(authentication)
    void authentication.then(() => state.network.delete(authentication), () => state.network.delete(authentication))
    try {
      [status, response] = await Promise.all([
        localRequest('status', projectId ? { accountId: state.accountId, projectId, ...(trigger ? { trigger } : {}) } : undefined),
        authentication,
      ])
    } catch (error) {
      if ([401, 403, 409].includes(error?.status)) retire(state)
      throw error
    }
    if (!response.ok) {
      if ([401, 403].includes(response.status)) retire(state, true)
      throw new Error('The workspace sign-in could not be verified. Reopen the workspace.')
    }
    const auth = await response.json()
    if (current !== state || status.accountId !== state.accountId || !status.enabled ||
      auth?.user?.id !== state.accountId || auth.user.banned) {
      retire(state, auth?.user?.id !== state.accountId)
      throw new Error('The workspace account changed or desktop access was disabled. Reopen Freebuff Desktop and sign in again.')
    }
    return status
  }
  const close = () => current?.window.close()
  const windowState = (state) => ({
    fullScreen: state.window.isFullScreen?.() ?? false,
    maximized: state.window.isMaximized?.() ?? false,
    canGoBack: state.window.webContents.canGoBack?.() ?? false,
    canGoForward: state.window.webContents.canGoForward?.() ?? false,
  })

  async function open(attempt = 1) {
    const launchId = randomUUID()
    const started = Date.now()
    let stage = 'bootstrap'
    let opened = null
    emit(stage, 'started', { launchId, attempt })
    try {
    if (retiring) await retiring
    // A close may still be receiving an auth response. Never let its cleanup
    // erase a newly bootstrapped cookie in the same persistent partition.
    if (cleaning) await cleaning.catch(() => {})
    if (current) {
      const state = current
      await identity(state)
      if (current !== state || state.closed) throw new Error('Workspace closed while opening')
      state.window.show()
      state.window.focus()
      return
    }
    const bootstrap = await localRequest('bootstrap', { launchId })
    const origin = typeof bootstrap?.url === 'string' && bootstrap.url.endsWith('/') ? bootstrap.url.slice(0, -1) : null
    const hostable = origin !== null && (isHostedAuthOrigin(origin) || origin === localOrigin)
    if (!bootstrap || !hostable ||
      typeof bootstrap.accountId !== 'string' || !bootstrap.accountId ||
      typeof bootstrap.sessionToken !== 'string' || !bootstrap.sessionToken || bootstrap.sessionToken.length > 4096) {
      throw definitive(new Error('Couldn’t open Freebuff.'))
    }
    const hostedSession = session.fromPartition(hostedPartition(bootstrap.accountId, origin))
    // The handler reads the current window's grants, so one registration serves every lifetime.
    if (localStream && hostedSession.protocol && !hostedSession.protocol.isProtocolHandled(MEDIA_SCHEME))
      hostedSession.protocol.handle(MEDIA_SCHEME, serveMedia)
    hostedSession.setPermissionCheckHandler(() => false)
    hostedSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
    let win
    try {
      // Mandatory on every open, including after a crash that skipped cleanup.
      // The previous lifetime's request blocker stays installed until this ends.
      hostedSession.webRequest.onBeforeRequest((_details, callback) => callback({ cancel: true }))
      stage = 'session-cleanup'
      await clearHostedRuntime(hostedSession)
      stage = 'session-cookie'
      const secure = new URL(origin).protocol === 'https:'
      await hostedSession.cookies.set({
        url: origin, name: `${secure ? '__Secure-' : ''}next-auth.session-token`, value: bootstrap.sessionToken,
        path: '/', secure, httpOnly: true, sameSite: 'lax',
      })
      hostedSession.webRequest.onBeforeRequest(null)
      stage = 'window-create'
      win = new BrowserWindow({
        width: 1440, height: 900, minWidth: 720, minHeight: 480, show: false,
        title: 'Freebuff', backgroundColor: '#1a1b1b', autoHideMenuBar: true,
        ...windowOptions(),
        ...(getLocalWindow()?.getBounds?.() ?? {}),
        webPreferences: {
          session: hostedSession, preload: path.join(__dirname, 'hosted-preload.cjs'),
          sandbox: true, contextIsolation: true, nodeIntegration: false,
          nodeIntegrationInSubFrames: false, nodeIntegrationInWorker: false,
          webviewTag: false, webSecurity: true,
          additionalArguments: [`--freebuff-launch-id=${launchId}`, `--freebuff-host-version=${appVersion}`, `--freebuff-build-sha=${buildSha}`, `--custom-title-bar=${platform === 'linux' ? '1' : '0'}`],
        },
      })
      const state = { window: win, session: hostedSession, origin, accountId: bootstrap.accountId,
        closed: false, complete: false, abort: new AbortController(), network: new Set(),
        // The page's activity reports, which the updater reads for idle (updater.cjs), and how
        // many update-card subscriptions the current document holds.
        activity: createBusySignal(), updateListeners: 0, media: new Map() }
      opened = state
      state.ready = new Promise((resolve, reject) => { state.rendered = resolve; state.rejectReady = reject })
      void state.ready.catch(() => {})
      state.failed = new Promise((_resolve, reject) => { state.rejectOpening = reject })
      void state.failed.catch(() => {})
      const openingStep = (operation) => Promise.race([operation, state.failed])
      state.readyTimer = setTimeout(() => {
        state.rejectOpening(new Error('The workspace is taking too long to open. Please try again.'))
        if (!win.isDestroyed()) win.destroy()
      }, readyTimeoutMs)
      state.readyTimer.unref?.()
      current = state
      installDictationPermissions(hostedSession, {
        isAppUrl: url => onWorkspaceOrigin(url, state.origin),
        isAppContents: (contents) => current === state && !state.closed && !state.retired &&
          !win.isDestroyed() && contents === win.webContents,
      })
      attachWindow(win)
      const sendWindowState = () => {
        if (!state.closed && !win.isDestroyed()) win.webContents.send?.('hosted-workspace:window-state', windowState(state))
      }
      for (const event of ['enter-full-screen', 'leave-full-screen', 'maximize', 'unmaximize']) win.on(event, sendWindowState)
      for (const event of ['did-navigate', 'did-navigate-in-page', 'did-finish-load']) win.webContents.on(event, sendWindowState)
      // A new document starts with none of the old one's subscriptions; an unload never says so.
      win.webContents.on('did-navigate', () => { state.updateListeners = 0 })
      win.on('close', (event) => {
        if (isQuitting() || !state.complete || state.retired) return
        // Match the ordinary Desktop window: macOS keeps work alive in the Dock;
        // other platforms use the app's existing quit confirmation.
        if (platform === 'darwin') { event.preventDefault(); hideWindow(win, platform) }
        else if (requestQuit) { event.preventDefault(); requestQuit(win) }
      })
      win.on('focus', onFocus)
      win.on('closed', () => {
        state.closed = true
        clearTimeout(state.readyTimer)
        clearInterval(state.identityTimer)
        state.rejectReady(new Error('Workspace closed while opening'))
        state.rejectOpening(new Error('Workspace closed while opening'))
        state.browser?.close()
        state.terminal?.close()
        if (current === state) current = null
        // Stop new requests and settle old ones before deleting cookies: an
        // in-flight auth response can otherwise set a fresh cookie after clear.
        hostedSession.webRequest.onBeforeRequest((_details, callback) => callback({ cancel: true }))
        state.abort.abort()
        hostedSession.flushStorageData()
        const cleanup = Promise.allSettled([...state.network]).then(() => clearHostedRuntime(hostedSession))
        cleaning = cleanup
        void cleanup.catch(() => {}).finally(() => { if (cleaning === cleanup) cleaning = null })
        restoreLocal()
      })
      const external = (url) => {
        try {
          const parsed = new URL(url)
          if (parsed.protocol === 'http:' || parsed.protocol === 'https:') void openExternal(parsed.href)
        } catch { /* No custom schemes, file URLs or malformed targets. */ }
      }
      const guard = (event, url, _isInPlace, isMainFrame) => {
        // Preview authentication redirects stay in their iframe/session. Only
        // navigation of the hosted app itself may open the external browser.
        if (event.isMainFrame === false || isMainFrame === false) {
          try {
            const protocol = new URL(url).protocol
            if (protocol === 'http:' || protocol === 'https:') return
          } catch { /* Invalid frame navigation stays blocked. */ }
          event.preventDefault()
          return
        }
        if (onWorkspaceOrigin(url, state.origin)) return
        event.preventDefault()
        external(url)
      }
      win.webContents.on('will-navigate', guard)
      win.webContents.on('will-redirect', guard)
      win.webContents.on('will-attach-webview', (event) => event.preventDefault())
      win.webContents.setWindowOpenHandler(({ url }) => {
        external(url)
        return { action: 'deny' }
      })
      // A crashed hosted renderer must not strand its native controls offscreen.
      win.webContents.on('render-process-gone', (_event, details) => {
        state.updateListeners = 0
        emit('renderer', 'failed', { launchId, reason: details?.reason, exitCode: details?.exitCode })
        win.destroy()
      })
      win.webContents.on('unresponsive', () => emit('renderer-unresponsive', 'failed', { launchId }))
      win.webContents.on('did-fail-load', (_event, code, _description, _url, mainFrame) => {
        if (mainFrame !== false && code !== -3) emit('navigation', 'failed', { launchId, netError: code })
      })
      stage = 'identity'
      await openingStep(identity(state))
      state.terminal = createHostedTerminal({
        isCurrent: () => current === state && !state.closed && !state.retired,
        request: (body) => localRequest('terminal', { ...body, accountId: state.accountId }),
      })
      if (browserNative) {
        state.browser = createHostedBrowser({
          window: win, browserNative: browserNative(), isCurrent: () => current === state && !state.retired,
          request: (body) => localRequest('browser', { ...body, accountId: state.accountId }),
          onError: (error) => {
            if ([401, 403].includes(error?.status)) retire(state)
            // A folder rebind/disconnect also returns 409. Recheck the account;
            // reconciliation will remove that folder without revoking others.
            else if (error?.status === 409) void identity(state).catch(() => {})
          },
          onChanged: (scope, snapshot) => {
            if (current === state && !state.closed) win.webContents.send('hosted-workspace:browser-state', { scope, snapshot })
          },
          onFocusAddress: (scope, tabId) => {
            if (current === state && !state.closed && !state.retired)
              win.webContents.send('hosted-workspace:browser-focus-address', { scope, tabId })
          },
        })
        state.browser.start()
      }
      stage = 'navigation'
      await openingStep(win.loadURL(bootstrap.url).catch(error => {
        // Next dev can reload an already committed local page before its first
        // load finishes. Keep waiting for the renderer-ready/account gates below
        // instead of destroying the replacement navigation. The ready timer
        // still bounds a page that aborts without ever becoming usable.
        if (error?.code !== 'ERR_ABORTED' || origin !== localOrigin || win.isDestroyed() ||
            !onWorkspaceOrigin(win.webContents.getURL(), origin)) throw error
      }))
      if (current !== state || win.isDestroyed()) throw new Error('Workspace closed while loading')
      stage = 'renderer-ready'
      await openingStep(state.ready)
      await openingStep(identity(state))
      clearTimeout(state.readyTimer)
      if (current !== state || win.isDestroyed()) throw new Error('Workspace closed while rendering')
      const recheckNavigation = () => { void identity(state).catch(() => {}) }
      win.webContents.on('did-navigate', recheckNavigation)
      win.webContents.on('did-navigate-in-page', recheckNavigation)
      const local = getLocalWindow()
      if (local) hideWindow(local, platform)
      state.complete = true
      emit('workspace', 'ready', { launchId, attempt, elapsedMs: Date.now() - started })
      win.show()
      win.focus()
      // A profile inside OneDrive/Dropbox/iCloud is damaged by sync; the orchestrator answers once per profile.
      // Otherwise what Desktop repaired on its own since the last window, said once (self-heal-notices.ts).
      void localRequest('profile-notice', { accountId: state.accountId }).then(result => {
        const notice = result?.notice
        if (!notice || typeof notice.title !== 'string' || typeof notice.detail !== 'string' || !Array.isArray(notice.steps) ||
            current !== state || win.isDestroyed()) return
        return dialog.showMessageBox(win, { type: notice.type === 'info' ? 'info' : 'warning', title: notice.title, message: notice.title,
          detail: [notice.detail, ...notice.steps.filter(step => typeof step === 'string')].join('\n\n'), buttons: ['OK'], noLink: true })
      }).catch(() => {})
      let checking = false
      state.identityTimer = setInterval(() => {
        if (checking || state.closed) return
        checking = true
        void identity(state).catch(error => emit('identity', 'failed', { launchId }, error)).finally(() => { checking = false })
      }, 10_000)
      state.identityTimer.unref?.()
    } catch (error) {
      if (retiring) await retiring.catch(() => {})
      if (win && !win.isDestroyed()) win.destroy()
      else if (!win) await clearHostedRuntime(hostedSession).catch(() => {})
      restoreLocal()
      throw error
    }
    } catch (error) {
      // An account change or sign-out during the attempt retired its window.
      if (opened?.retired) definitive(error)
      emit(stage, 'failed', { launchId, attempt, elapsedMs: Date.now() - started }, error)
      throw error
    }
  }

  async function openWithRetry() {
    const started = Date.now()
    for (let attempt = 1; ; attempt++) {
      try {
        return await open(attempt)
      } catch (error) {
        const delay = openRetryDelaysMs[attempt - 1]
        if (delay === undefined || !retryableOpenFailure(error) || isQuitting() ||
            Date.now() - started + delay > openRetryWindowMs) throw error
        await new Promise(resolve => setTimeout(resolve, delay))
        if (isQuitting()) throw error
      }
    }
  }

  ipcMain.handle('hosted-workspace:open', async (event) => {
    if (!isLocalSender(event)) throw new Error('Untrusted desktop request')
    if (!opening) opening = openWithRetry().finally(() => { opening = null })
    await opening
    // In particular, never return bootstrap (it contains the native credential).
  })
  ipcMain.handle('hosted-workspace:sign-out', async (event) => {
    const state = assertTrusted(event)
    await retire(state, true)
  })
  ipcMain.handle('hosted-workspace:native-agents', async (event, input) => {
    const state = assertTrusted(event)
    if (!input || typeof input !== 'object' || Object.keys(input).some(key => !['operation', 'harness'].includes(key)) ||
        !['status', 'recheck', 'install'].includes(input.operation) ||
        (input.harness !== undefined && !['claude-code', 'codex'].includes(input.harness)) ||
        (input.operation === 'install' && !input.harness)) throw new Error('Invalid agent request')
    await identity(state)
    assertTrusted(event, state)
    const result = await localRequest('native-agents', { ...input, accountId: state.accountId })
    await identity(state)
    assertTrusted(event, state)
    return result
  })
  ipcMain.handle('hosted-workspace:appearance', async (event, input) => {
    const state = assertTrusted(event)
    if (!input || typeof input !== 'object' || Object.keys(input).some(key => key !== 'source') ||
        (input.source !== undefined && (typeof input.source !== 'string' || input.source.length > 200)))
      throw new Error('Invalid appearance request')
    await identity(state)
    assertTrusted(event, state)
    const result = await localRequest('appearance', { ...input, accountId: state.accountId })
    await identity(state)
    assertTrusted(event, state)
    return result
  })
  ipcMain.handle('hosted-workspace:project-setup', async (event) => {
    const state = assertTrusted(event)
    await identity(state)
    assertTrusted(event, state)
    await localRequest('project-setup', { accountId: state.accountId })
    await identity(state)
    assertTrusted(event, state)
  })
  ipcMain.handle('hosted-workspace:status', async (event, projectId, trigger) => {
    const state = assertTrusted(event)
    if (projectId !== undefined && (typeof projectId !== 'string' || !/^[a-zA-Z0-9_-]{1,120}$/.test(projectId)))
      throw new Error('Invalid project selector')
    if (trigger !== undefined && !['startup', 'project-selection', 'automatic-retry', 'manual-retry'].includes(trigger))
      throw new Error('Invalid status trigger')
    const status = await identity(state, projectId, trigger)
    assertTrusted(event, state)
    return status
  })
  ipcMain.handle('hosted-workspace:ready', async (event) => {
    assertTrusted(event).rendered()
  })
  ipcMain.handle('hosted-workspace:activity', async (event, busy) => {
    const state = assertTrusted(event)
    if (typeof busy !== 'boolean') throw new Error('Invalid workspace activity')
    state.activityBusy = busy
    const now = Date.now()
    const lapsed = !state.activity.fresh(now)
    state.activity.record(busy, now)
    onActivity(lapsed)
  })
  // The updater's cards and buttons (updater.cjs). Actions are the updater's own vocabulary;
  // it ignores anything else, so this boundary checks only the sender and the type.
  ipcMain.handle('hosted-workspace:update-pending', async (event) => {
    assertTrusted(event)
    return updates()?.pending() ?? null
  })
  ipcMain.handle('hosted-workspace:update-action', async (event, action) => {
    assertTrusted(event)
    if (typeof action !== 'string' || action.length > 40) throw new Error('Invalid update action')
    return updates()?.act(action) ?? 'ignored'
  })
  ipcMain.handle('hosted-workspace:update-check', async (event) => {
    assertTrusted(event)
    return (await updates()?.checkNow('settings')) ?? { status: 'unavailable' }
  })
  ipcMain.handle('hosted-workspace:update-listening', async (event, listening) => {
    const state = assertTrusted(event)
    if (typeof listening !== 'boolean') throw new Error('Invalid update subscription')
    state.updateListeners = Math.max(0, state.updateListeners + (listening ? 1 : -1))
  })
  ipcMain.handle('hosted-workspace:elevations', async (event) => {
    const state = assertTrusted(event)
    // One native prompt owns the entire decision. Hosted code receives neither
    // its contents nor an API that could choose a request or approve it itself.
    state.elevationReview ??= (async () => {
      const requests = await localRequest('elevations', { accountId: state.accountId })
      assertTrusted(event, state)
      const request = requests?.[0]
      if (!request) return
      const answer = await dialog.showMessageBox(state.window, {
        type: 'question', title: 'Administrator access requested',
        message: request.reason,
        detail: `Command\n${request.command}\n\nRuns from ${request.cwd}\n\nThis command will have full administrator access. Freebuff will invoke your operating system’s native authentication prompt only after you approve it here.`,
        buttons: ['Deny', 'Approve command'], defaultId: 0, cancelId: 0, noLink: true,
      })
      await identity(state)
      assertTrusted(event, state)
      await localRequest('elevations', { accountId: state.accountId, requestId: request.id, approved: answer.response === 1 })
      assertTrusted(event, state)
    })().finally(() => { state.elevationReview = null })
    await state.elevationReview
  })
  // Settings > General > Diagnose. Main adds its own folders (logs, crash dumps, Chromium
  // profile) so the page never names a path, and owns the one repair only Chromium can do.
  // No identity() round trip: it needs the network, which may be the thing being diagnosed;
  // the orchestrator still checks the account against the registered workspace.
  ipcMain.handle('hosted-workspace:diagnose', async (event, input) => {
    const state = assertTrusted(event)
    const flags = ['deep', 'includePaths', 'includeChatTitles']
    if (!input || typeof input !== 'object' || Object.keys(input).some(key => !['operation', 'options', 'kind', 'ref', 'undoRef'].includes(key)) ||
        !['scan', 'repair', 'undo'].includes(input.operation) ||
        (input.options !== undefined && (!input.options || typeof input.options !== 'object' ||
          Object.keys(input.options).some(key => !flags.includes(key) || typeof input.options[key] !== 'boolean'))) ||
        (input.kind !== undefined && !['clear-display-caches', 'trust-git-folder', 'relink-worktree', 'clear-git-lock'].includes(input.kind)) ||
        (input.ref !== undefined && (typeof input.ref !== 'string' || !/^[a-f0-9-]{36}$/.test(input.ref))) ||
        (input.undoRef !== undefined && (typeof input.undoRef !== 'string' || input.undoRef.length > 64)))
      throw new Error('Invalid diagnostics request')
    const caches = displayCaches()
    if (input.operation === 'repair' && input.kind === 'clear-display-caches') {
      if (!caches) return { ok: false, message: 'This repair is not available here.' }
      return caches.clear([session.defaultSession, state.session].filter(Boolean))
    }
    if (input.operation === 'undo' && caches && input.undoRef === caches.UNDO_REF) return caches.undo()
    const body = input.operation === 'scan'
      ? { operation: 'scan', options: input.options ?? {}, native: diagnoseFolders() }
      : input.operation === 'repair' ? { operation: 'repair', kind: input.kind, ref: input.ref } : { operation: 'undo', undoRef: input.undoRef }
    const result = await localRequest('diagnose', { ...body, accountId: state.accountId })
    assertTrusted(event, state)
    return result
  })
  // Integrations > Custom: MCP servers on this computer. Main checks only the shape; the
  // orchestrator validates the server and runs it (services/mcp.ts, addLocal).
  ipcMain.handle('hosted-workspace:local-mcp', async (event, input) => {
    const state = assertTrusted(event)
    const id = (value) => typeof value === 'string' && value.length > 0 && value.length <= 200
    if (!input || typeof input !== 'object' ||
        Object.keys(input).some(key => !['operation', 'id', 'enabled', 'server'].includes(key)) ||
        !['list', 'add', 'remove', 'set-enabled'].includes(input.operation) ||
        (input.operation === 'add' && (!input.server || typeof input.server !== 'object' || JSON.stringify(input.server).length > 64_000)) ||
        (['remove', 'set-enabled'].includes(input.operation) && !id(input.id)) ||
        (input.operation === 'set-enabled' && typeof input.enabled !== 'boolean'))
      throw new Error('Invalid MCP request')
    const result = await localRequest('local-mcp', { ...input, accountId: state.accountId })
    assertTrusted(event, state)
    return result
  })
  ipcMain.handle('hosted-workspace:runtime', async (event, input) => {
    const state = assertTrusted(event)
    if (!input || typeof input.projectId !== 'string' || !/^[a-zA-Z0-9_-]{1,120}$/.test(input.projectId) ||
        (input.threadId !== undefined && (typeof input.threadId !== 'string' || !/^[a-zA-Z0-9_-]{1,120}$/.test(input.threadId))) ||
        (input.sourceBranch !== undefined && (input.location !== 'worktree' || typeof input.sourceBranch !== 'string' || !input.sourceBranch || input.sourceBranch.length > 1024 || input.sourceBranch.startsWith('-'))) ||
        // a new worktree chat's first message, titled to name its branch (THREAD_TITLE_INPUT_MAX_CHARS)
        (input.prompt !== undefined && (input.location !== 'worktree' || typeof input.prompt !== 'string' || !input.prompt || input.prompt.length > 2000)) ||
        (input.location !== undefined && !input.threadId) ||
        (input.location !== undefined && !['local', 'worktree', 'cloud', 'remote'].includes(input.location)) ||
        // a worktree chat's Fork: the fork's id, minted by the page (hosted-runtime.ts `worktreeFork`)
        (input.fork !== undefined && (!input.threadId || input.location !== undefined || !input.fork ||
          Object.keys(input.fork).some(key => key !== 'chatId') || typeof input.fork.chatId !== 'string' ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.fork.chatId)))) throw new Error('Invalid runtime request')
    await identity(state)
    assertTrusted(event, state)
    const result = await localRequest('runtime', { projectId: input.projectId, ...(input.threadId ? { threadId: input.threadId } : {}),
      ...(input.location ? { location: input.location } : {}),
      ...(input.sourceBranch !== undefined ? { sourceBranch: input.sourceBranch } : {}),
      ...(input.prompt !== undefined ? { prompt: input.prompt } : {}),
      ...(input.fork !== undefined ? { fork: { chatId: input.fork.chatId } } : {}), accountId: state.accountId })
    assertTrusted(event, state)
    return result
  })
  const chatScope = (input) => !!input && ['projectId', 'threadId'].every(key => typeof input[key] === 'string' && /^[a-zA-Z0-9_-]{1,120}$/.test(input[key]))
  ipcMain.handle('hosted-workspace:sites-context', async (event, input) => {
    const state = assertTrusted(event)
    if (!chatScope(input) || Object.keys(input).some(key => !['projectId', 'threadId'].includes(key))) throw new Error('Invalid Sites request')
    const result = await localRequest('sites-context', { projectId: input.projectId, threadId: input.threadId, accountId: state.accountId })
    assertTrusted(event, state)
    return result
  })
  // Progress rides `hosted-workspace:sites-publish-event` to this frame, tagged
  // with the preload's id; the invoke resolves with the final result. Closing
  // the window aborts the native build's request.
  ipcMain.handle('hosted-workspace:sites-publish', async (event, input) => {
    const state = assertTrusted(event)
    if (!chatScope(input) || typeof input.publishId !== 'string' || !/^[a-f0-9-]{36}$/.test(input.publishId) ||
        !['preview', 'production'].includes(input.environment) ||
        (input.siteId !== undefined && (typeof input.siteId !== 'string' || !/^[a-f0-9-]{36}$/i.test(input.siteId))) ||
        (input.name !== undefined && (typeof input.name !== 'string' || !input.name.trim() || input.name.length > 80)) ||
        Object.keys(input).some(key => !['projectId', 'threadId', 'publishId', 'environment', 'siteId', 'name'].includes(key)))
      throw new Error('Invalid publish request')
    if (!localStream) throw new Error('Publishing is unavailable in this Desktop')
    await identity(state)
    assertTrusted(event, state)
    const { publishId, ...body } = input
    const response = await localStream('sites-publish', { ...body, accountId: state.accountId }, state.abort.signal)
    if (!response.ok || !response.body) {
      const refused = await response.json().catch(() => null)
      return { type: 'error', message: typeof refused?.error === 'string' ? refused.error.slice(0, 4096) : 'Publishing is unavailable. Try again.' }
    }
    const decoder = new TextDecoder()
    const reader = response.body.getReader()
    let buffered = ''
    try {
      while (true) {
        const next = await reader.read()
        buffered += next.done ? decoder.decode() : decoder.decode(next.value, { stream: true })
        const lines = buffered.split('\n')
        buffered = next.done ? '' : lines.pop()
        for (const line of lines) {
          let value
          try { value = JSON.parse(line) } catch { continue }
          if (value?.type === 'done' && typeof value.siteId === 'string' && typeof value.url === 'string')
            return { type: 'done', siteId: value.siteId, environment: value.environment, url: value.url }
          if (value?.type === 'error') return { type: 'error', message: String(value.message ?? 'Publishing failed. Try again.').slice(0, 4096) }
          if (value?.type === 'stage' && trusted(event, state)) event.sender.send('hosted-workspace:sites-publish-event', { publishId, event: value })
        }
        if (next.done) break
      }
    } catch {
      if (state.abort.signal.aborted) throw new Error('Workspace closed during the request')
    } finally {
      void reader.cancel().catch(() => {})
    }
    return { type: 'error', message: 'Publishing stopped before it finished. Check deployment activity in Manage site, then try again.' }
  })
  ipcMain.handle('hosted-workspace:project-branches', async (event, input) => {
    const state = assertTrusted(event)
    if (!input || typeof input.projectId !== 'string' || !/^[a-zA-Z0-9_-]{1,120}$/.test(input.projectId) ||
        (input.branch !== undefined && (typeof input.branch !== 'string' || !input.branch || input.branch.length > 1024 || input.branch.startsWith('-'))))
      throw new Error('Invalid branch request')
    await identity(state)
    assertTrusted(event, state)
    const result = await localRequest('project-branches', {
      projectId: input.projectId, ...(input.branch !== undefined ? { branch: input.branch } : {}), accountId: state.accountId,
    })
    assertTrusted(event, state)
    return result
  })
  ipcMain.handle('hosted-workspace:prepare-chat', async (event, scope) => {
    const state = assertTrusted(event)
    if (!scope || scope.source !== undefined || !['projectId', 'threadId'].every((key) => typeof scope[key] === 'string' && /^[a-zA-Z0-9_-]{1,120}$/.test(scope[key]))) throw new Error('Invalid local chat scope')
    await identity(state)
    assertTrusted(event, state)
    const result = await localRequest('prepare-chat', { projectId: scope.projectId, threadId: scope.threadId, accountId: state.accountId })
    assertTrusted(event, state)
    return result
  })
  // The hosted page archived this chat: close its device connection if nothing runs in it.
  ipcMain.handle('hosted-workspace:release-chat', async (event, scope) => {
    const state = assertTrusted(event)
    if (!chatScope(scope) || Object.keys(scope).some(key => !['projectId', 'threadId'].includes(key))) throw new Error('Invalid local chat scope')
    await identity(state)
    assertTrusted(event, state)
    await localRequest('release-chat', { projectId: scope.projectId, threadId: scope.threadId, accountId: state.accountId })
  })
  ipcMain.handle('hosted-workspace:terminal', async (event, input) => {
    const state = assertTrusted(event)
    // before-quit stops the broker while this window is still alive. Finish
    // trusted read polls locally instead of sending them to a stopped broker.
    if (isQuitting() && input?.operation === 'read') return { frames: [], closed: true }
    if (input?.operation === 'attach') { await identity(state); assertTrusted(event, state) }
    if (!state.terminal) throw new Error('Local terminal is not ready')
    try {
      const result = await state.terminal.request(input)
      assertTrusted(event, state)
      return result
    } catch (error) {
      // The broker can disappear before Electron closes the window on quit.
      // Drop output from an interrupted poll; live failures still surface.
      if ((state.closed || isQuitting()) && input?.operation === 'read') return { frames: [], closed: true }
      throw error
    }
  })
  for (const [operation, normalize] of [['files', filesRequest], ['git', gitRequest], ['tasks', tasksRequest]]) {
    ipcMain.handle(`hosted-workspace:${operation}`, async (event, input) => {
      const state = assertTrusted(event)
      const request = normalize(input)
      if (request.operation === 'save' || request.operation === 'create') {
        await identity(state)
        assertTrusted(event, state)
      }
      const result = await localRequest(operation, { ...request, accountId: state.accountId })
      assertTrusted(event, state)
      return result
    })
  }
  ipcMain.handle('hosted-workspace:open-targets', (event) => {
    assertTrusted(event)
    return openTargets().map(({ id, label, kind }) => ({ id, label, kind }))
  })
  // Native resolves the folder; the page learns only whether it opened.
  ipcMain.handle('hosted-workspace:open-in', async (event, input) => {
    const state = assertTrusted(event)
    const { targetId, path, line, ...scope } = openInRequest(input)
    if (!openIn) throw new Error('Open in is unavailable in this Desktop')
    const { root } = await localRequest('open-in-root', { ...scope, accountId: state.accountId })
    assertTrusted(event, state)
    const result = await openIn({ targetId, root, relativePath: path, line })
    return result.ok ? { ok: true, fallback: result.fallback } : { ok: false, error: result.error }
  })
  // Native resolves the path inside the chat's checkout; the page names only a relative path.
  ipcMain.handle('hosted-workspace:reveal-file', async (event, input) => {
    const state = assertTrusted(event)
    const request = filesRequest({ ...input, operation: 'locate' })
    const { path: target } = await localRequest('files', { ...request, accountId: state.accountId })
    assertTrusted(event, state)
    showItemInFolder(target)
  })
  // Grants a media URL only after the local server reads the path as a playable file of this
  // computer's chat. A chat on another computer is refused here, as every native file request is.
  ipcMain.handle('hosted-workspace:media-url', async (event, input) => {
    const state = assertTrusted(event)
    if (!localStream) throw new Error('Playing files needs the latest Freebuff Desktop')
    const read = filesRequest({ ...input, operation: 'read', expanded: false })
    const result = await localRequest('files', { ...read, accountId: state.accountId })
    assertTrusted(event, state)
    if (!result?.ok || !result.media) throw new Error('This file can’t be played here.')
    const { operation: _operation, expanded: _expanded, ...request } = read
    const token = randomBytes(32).toString('base64url')
    state.media.set(token, { request, mimeType: result.media.mimeType, expiresAt: Date.now() + MEDIA_GRANT_MS })
    while (state.media.size > MEDIA_GRANTS_MAX) state.media.delete(state.media.keys().next().value)
    return `${MEDIA_SCHEME}://file/${token}`
  })
  ipcMain.handle('hosted-workspace:window-state', async (event) => windowState(assertTrusted(event)))
  ipcMain.handle('hosted-workspace:text-edit', async (event, command, word) => {
    assertTrusted(event)
    return runTextEdit(event, command, word)
  })
  ipcMain.handle('hosted-workspace:window-action', async (event, action) => {
    const state = assertTrusted(event), win = state.window, wc = win.webContents
    if (action === 'minimize') win.minimize()
    else if (action === 'maximize') { if (win.isMaximized()) win.unmaximize(); else win.maximize() }
    else if (action === 'close') win.close()
    else if (action === 'back') { if (wc.canGoBack()) wc.goBack() }
    else if (action === 'forward') { if (wc.canGoForward()) wc.goForward() }
    else throw new Error('Unknown window action')
  })
  ipcMain.handle('hosted-workspace:open-external', async (event, value) => {
    const state = assertTrusted(event)
    if (typeof value !== 'string' || value.length > 16_384) throw new Error('Invalid authorization link')
    const url = new URL(value)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
      throw new Error('Invalid authorization link')
    await identity(state)
    assertTrusted(event, state)
    await openExternal(url.href)
  })
  ipcMain.handle('hosted-workspace:menu-shortcuts', (event, bindings) => {
    const state = assertTrusted(event)
    if (!bindings || typeof bindings !== 'object' || Array.isArray(bindings)) throw new Error('Invalid shortcuts')
    const ids = ['settings', 'new-tab', 'close-tab', 'reopen-tab', 'open-project']
    state.menuShortcuts = Object.fromEntries(ids.flatMap(id => {
      const value = bindings[id]
      return value === null || (typeof value === 'string' && value.length <= 80 &&
        /^(?:(?:Command|Control|Alt|Shift)\+)*(?:[A-Za-z0-9`,./\\;"'\[\]\-=]|F(?:[1-9]|1[0-2])|Tab|Space|Enter|Backspace|Delete|Home|End|PageUp|PageDown|Left|Right|Up|Down)$/.test(value))
        ? [[id, value]] : []
    }))
    onShortcuts(state.menuShortcuts)
  })
  // The account appearance this page paints; the window frame follows it (shell-theme.cjs).
  ipcMain.handle('hosted-workspace:theme', async (event, theme, colors) => {
    const state = assertTrusted(event)
    if (!onTheme(theme, colors, state.window.webContents.id)) throw new Error('Invalid theme')
  })
  ipcMain.handle('hosted-workspace:shortcut-recording', (event, recording) => {
    const state = assertTrusted(event)
    if (typeof recording !== 'boolean') throw new Error('Invalid shortcut recording state')
    state.window.webContents.setIgnoreMenuShortcuts(recording)
  })
  ipcMain.handle('hosted-workspace:browser-snapshot', async (event, scope) => {
    const state = assertTrusted(event)
    if (!state.browser) throw new Error('Local browser is not ready')
    const snapshot = await state.browser.snapshot(scope)
    assertTrusted(event, state)
    return snapshot
  })
  ipcMain.handle('hosted-workspace:browser-action', async (event, input) => {
    const state = assertTrusted(event)
    await identity(state)
    assertTrusted(event, state)
    if (!state.browser) throw new Error('Local browser is not ready')
    const snapshot = await state.browser.action(input, async () => {
      await identity(state)
      assertTrusted(event, state)
    })
    assertTrusted(event, state)
    return snapshot
  })
  ipcMain.handle('hosted-workspace:browser-layout', async (event, input) => {
    const state = assertTrusted(event)
    if (!state.browser) throw new Error('Local browser is not ready')
    return state.browser.layout(input)
  })
  ipcMain.handle('hosted-workspace:browser-data', async (event, input) => {
    const state = assertTrusted(event)
    await identity(state)
    assertTrusted(event, state)
    if (!state.browser) throw new Error('Local browser is not ready')
    const result = await state.browser.data(input, () => assertTrusted(event, state), async () => {
      await identity(state)
      assertTrusted(event, state)
    })
    assertTrusted(event, state)
    return result
  })
  const projectFolders = new WeakMap()
  ipcMain.handle('hosted-workspace:pick-project-folder', async event => {
    const state = assertTrusted(event)
    if (choosing) throw new Error('A folder selection is already open')
    choosing = true
    try {
      await identity(state)
      assertTrusted(event, state)
      const picked = await dialog.showOpenDialog(state.window, {
        title: 'Choose project folder', properties: ['openDirectory', 'createDirectory'],
      })
      await identity(state)
      assertTrusted(event, state)
      if (picked.canceled || picked.filePaths.length !== 1) return null
      const id = randomUUID()
      const folders = projectFolders.get(state) ?? new Map()
      if (folders.size >= 32) folders.delete(folders.keys().next().value)
      folders.set(id, picked.filePaths[0])
      projectFolders.set(state, folders)
      return { id, name: path.basename(picked.filePaths[0]) }
    } finally { choosing = false }
  })
  ipcMain.handle('hosted-workspace:create-local-project', async (event, input) => {
    const state = assertTrusted(event)
    if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some(key => !['id', 'name', 'folderId', 'templateId'].includes(key)) ||
      typeof input.id !== 'string' || !/^[a-f0-9-]{36}$/.test(input.id) ||
      typeof input.name !== 'string' || !input.name.trim() || input.name.length > 100 ||
      (input.templateId !== undefined && (typeof input.templateId !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(input.templateId))) ||
      (input.folderId !== undefined && (typeof input.folderId !== 'string' || input.templateId !== undefined)))
      throw new Error('Invalid local project')
    const projectPath = input.folderId === undefined ? undefined : projectFolders.get(state)?.get(input.folderId)
    if (input.folderId !== undefined && !projectPath) throw new Error('Choose the folder again')
    const beforeEnrollment = await identity(state)
    assertTrusted(event, state)
    const result = await localRequest('create-local-project', {
      id: input.id, name: input.name.trim(), templateId: input.templateId,
      projectPath, accountId: state.accountId,
    })
    try {
      await identity(state)
      assertTrusted(event, state)
      return result
    } catch (error) {
      if (state.closed && !state.retired && result?.sessionId &&
        !beforeEnrollment.connections?.some(connection => connection.sessionId === result.sessionId)) {
        await localRequest('disconnect', { sessionId: result.sessionId, accountId: state.accountId }).catch(() => {})
      }
      throw error
    }
  })
  async function enrollFolder(event, state, folder) {
    const beforeEnrollment = await identity(state)
    assertTrusted(event, state)
    const result = await localRequest('enroll', { projectPath: folder, accountId: state.accountId, remember: true })
    try {
      await identity(state)
      assertTrusted(event, state)
      return result
    } catch (error) {
      // A close can race the native enrollment HTTP request. Undo only a
      // newly returned session, never existing work or a newer window's other
      // folders. Account-switch retirement already revokes the old account.
      if (state.closed && !state.retired && result?.sessionId &&
        !beforeEnrollment.connections?.some((connection) => connection.sessionId === result.sessionId)) {
        await localRequest('disconnect', { sessionId: result.sessionId, accountId: state.accountId }).catch(() => {})
      }
      throw error
    }
  }
  ipcMain.handle('hosted-workspace:enroll', async (event) => {
    const state = assertTrusted(event)
    if (choosing) throw new Error('A folder selection is already open')
    choosing = true
    try {
      await identity(state)
      assertTrusted(event, state)
      const picked = await dialog.showOpenDialog(state.window, {
        title: 'Open a local project', buttonLabel: 'Choose project', properties: ['openDirectory', 'createDirectory'],
      })
      assertTrusted(event, state)
      if (picked.canceled || picked.filePaths.length !== 1) return null
      return await enrollFolder(event, state, picked.filePaths[0])
    } finally { choosing = false }
  })
  // Folders Claude Code, Codex and Cursor worked in, for the first-project screen. The local server
  // finds them (src/server/services/agent-project-folders.ts says what is read); the page gets a
  // name, the parent folder's name and an id scoped to this window, never a path. Opening one
  // enrolls it exactly as the native picker would.
  const recentFolders = new WeakMap()
  const sources = ['claude-code', 'codex', 'cursor']
  const validFolder = folder => folder && typeof folder.path === 'string' && path.isAbsolute(folder.path) &&
    typeof folder.name === 'string' && folder.name.length > 0 && folder.name.length <= 255 &&
    typeof folder.parentName === 'string' && folder.parentName.length <= 255 &&
    Array.isArray(folder.sources) && folder.sources.length > 0 && folder.sources.every(source => sources.includes(source))
  ipcMain.handle('hosted-workspace:recent-project-folders', async event => {
    const state = assertTrusted(event)
    await identity(state)
    assertTrusted(event, state)
    const result = await localRequest('recent-project-folders', { accountId: state.accountId })
    assertTrusted(event, state)
    const found = Array.isArray(result?.folders) ? result.folders.filter(validFolder).slice(0, 8) : []
    const folders = new Map()
    const listed = found.map(folder => {
      const id = randomUUID()
      folders.set(id, folder.path)
      return { id, name: folder.name, parentName: folder.parentName, sources: folder.sources,
        lastActiveAt: Number.isFinite(folder.lastActiveMs) ? new Date(folder.lastActiveMs).toISOString() : null }
    })
    recentFolders.set(state, folders)
    return listed
  })
  ipcMain.handle('hosted-workspace:open-recent-project-folder', async (event, id) => {
    const state = assertTrusted(event)
    if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) throw new Error('Invalid project folder')
    const folder = recentFolders.get(state)?.get(id)
    if (!folder) throw new Error('Choose the folder again')
    if (choosing) throw new Error('A folder selection is already open')
    choosing = true
    try {
      await identity(state)
      assertTrusted(event, state)
      return await enrollFolder(event, state, folder)
    } finally { choosing = false }
  })
  registerLocalConversations({ ipcMain, assertTrusted, identity, localRequest, dialog, getInterfaceSize })
  ipcMain.handle('hosted-workspace:forget-local-project', async (event, input) => {
    const state = assertTrusted(event)
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => key !== 'projectId') ||
      typeof input.projectId !== 'string' || !/^[a-zA-Z0-9_-]{1,120}$/.test(input.projectId))
      throw new Error('Invalid local project')
    await identity(state)
    assertTrusted(event, state)
    return localRequest('forget-local-project', { projectId: input.projectId, accountId: state.accountId })
  })
  ipcMain.handle('hosted-workspace:disconnect', async (event, sessionId) => {
    const state = assertTrusted(event)
    if (typeof sessionId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(sessionId)) throw new Error('Invalid device session')
    const status = await identity(state)
    assertTrusted(event, state)
    if (!status.connections?.some((connection) => connection.sessionId === sessionId)) throw new Error('Unknown device session')
    await localRequest('disconnect', { sessionId, accountId: state.accountId })
  })
  ipcMain.handle('hosted-workspace:return', async (event) => {
    const state = assertTrusted(event)
    // Explicitly returning switches experiences; normal close hides on macOS
    // or asks to quit elsewhere. Destroy only the hosted window so its closed
    // handler clears the hosted session and restores the still-running broker UI.
    state.window.destroy()
  })
  const shown = () => current?.complete && !current.closed && !current.retired && !current.window.isDestroyed()
    ? current : null
  async function checkQuit() {
    const state = current
    if (!state || state.closed || state.window.isDestroyed()) return null
    let nativeBusy = true
    try {
      const activity = await localRequest('activity', { accountId: state.accountId })
      nativeBusy = activity?.busy !== false
    } catch { /* An unavailable broker must not silently authorize stopping device work. */ }
    if (current !== state || state.closed || state.window.isDestroyed()) return null
    return { window: state.window, busy: nativeBusy || state.activityBusy === true }
  }
  /** Whether an agent is working on this computer, by the broker's word. False with no open
   * workspace or when the broker cannot answer: keep-awake.cjs must never hold on an unknown. */
  async function working() {
    const state = shown()
    if (!state) return false
    const activity = await localRequest('activity', { accountId: state.accountId })
    return activity?.working === true
  }
  return {
    close,
    checkQuit,
    working,
    /** What the updater needs while this window, not the hidden local one, is the workspace. */
    updateSurface: {
      isOpen: () => !!shown(),
      window: () => shown()?.window ?? null,
      /** 'busy' | 'idle' from a fresh report; null when the page has not spoken lately. */
      activity: (now) => {
        const state = shown()
        if (!state?.activity.fresh(now)) return null
        return state.activity.busy(now) ? 'busy' : 'idle'
      },
      listening: () => (shown()?.updateListeners ?? 0) > 0,
      send: (card) => { shown()?.window.webContents.send('hosted-workspace:update-card', card) },
      /** The broker's word on device work, as a quit asks for it. A closed workspace has none. */
      confirmIdle: async () => {
        const state = await checkQuit()
        return state === null || !state.busy
      },
    },
    shortcutBindings: () => current?.menuShortcuts ?? {},
    sendMenuCommand: (command) => {
      if (!['settings', 'new-tab', 'close-tab', 'reopen-tab', 'open-project', 'zoom-in', 'zoom-out', 'zoom-reset'].includes(command) ||
        !current?.complete || current.closed || current.retired || current.window.isDestroyed()) return
      current.window.webContents.send('hosted-workspace:menu-command', command)
    },
    isTrusted: event => trusted(event),
    ownsWindow: (window) => !!current && current.window === window,
    isOpen: () => !!current && !current.closed && !current.window.isDestroyed(),
    focus: () => {
      if (!current || current.window.isDestroyed()) return false
      if (!current.complete) { restoreLocal(); return true }
      if (current.window.isMinimized()) current.window.restore()
      current.window.show()
      current.window.focus()
      return true
    },
  }
}

module.exports = { HOSTED_ORIGINS, HOSTED_ORIGIN, MEDIA_SCHEME, MEDIA_SCHEME_PRIVILEGES, hostedPartition, isHostedAuthOrigin, onHostedOrigin, createHostedWorkspace }
