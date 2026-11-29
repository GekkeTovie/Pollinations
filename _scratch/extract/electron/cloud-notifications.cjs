'use strict'

const { postMutation } = require('./orchestrator-request.cjs')
const { surfaceWindow } = require('./surface-window.cjs')

/**
 * The account's notifications as OS notifications (docs/freebuff-notifications.md).
 *
 * The orchestrator holds the server's stream, because the sign-in token never leaves it, and hands
 * main one JSON line per message on `GET /api/desktop-notifications/stream`
 * (src/server/http/notifications.controller.ts). Main shows each one unless the user is already
 * looking at its chat, closes it when the server says it was read anywhere, and on a click brings
 * the hosted workspace forward at that chat, then marks it read through the orchestrator.
 *
 * Linux needs a notification daemon; without one `show()` does nothing. Windows needs the
 * AppUserModelId main.cjs sets at startup, matching the installer's shortcut.
 */

const CHAT_ID = /^[a-zA-Z0-9_-]{1,120}$/
const NOTIFICATION_ID = /^[a-zA-Z0-9_-]{1,128}$/
/** Electron drops a notification's click handler once nothing references it; this bounds the references. */
const MAX_LIVE = 50
const MAX_SEEN = 500

/** The chat a hosted workspace URL shows (freebuff/web chat-location.ts: `/?thread=<workspaceId>`). */
function shownChat(url) {
  try {
    const parsed = new URL(url)
    if (parsed.pathname !== '/') return null
    const thread = parsed.searchParams.get('thread')
    return thread && CHAT_ID.test(thread) ? thread : null
  } catch { return null }
}

/**
 * Opens the chat in the hosted page. The page follows `popstate` (workspace-app.tsx), so an in-page
 * history entry switches chats without reloading the workspace; any other page loads the URL.
 */
async function openChat(win, workspaceId) {
  if (!CHAT_ID.test(workspaceId)) return false
  const contents = win.webContents
  let current
  try { current = new URL(contents.getURL()) } catch { return false }
  if (shownChat(current.href) === workspaceId) return true
  const path = `/?thread=${workspaceId}`
  if (current.pathname === '/') {
    try {
      await contents.executeJavaScript(
        `(() => { history.pushState({}, '', ${JSON.stringify(path)}); dispatchEvent(new PopStateEvent('popstate', { state: {} })) })()`,
        true,
      )
      return true
    } catch { /* a page that cannot run it loads the chat instead */ }
  }
  await contents.loadURL(new URL(path, current.origin).href)
  return true
}

/**
 * @param {{
 *   Notification: any,
 *   hostedWindow: () => any,
 *   surface: () => any,
 *   markRead: (id: string, accountId: string) => Promise<unknown>,
 *   open?: typeof openChat,
 * }} deps
 */
function createCloudNotifications({ Notification, hostedWindow, surface, markRead, open = openChat }) {
  /** @type {Map<string, { notification: any, accountId: string }>} */
  const live = new Map()
  const seen = new Set()
  let account = null

  const forget = (id) => {
    const entry = live.get(id)
    live.delete(id)
    return entry
  }
  const close = (id) => {
    const entry = forget(id)
    try { entry?.notification.close() } catch { /* already gone */ }
  }

  async function click(id, accountId, chat) {
    forget(id)
    const win = surface()
    // A chat that cannot be opened yet (the workspace is signed out or still loading) stays unread.
    if (chat) {
      if (!win || win.isDestroyed()) return
      if (!await open(win, chat).catch(() => false)) return
    }
    await Promise.resolve(markRead(id, accountId)).catch(() => {})
  }

  function show(accountId, view, silent) {
    if (!view || typeof view.id !== 'string' || !NOTIFICATION_ID.test(view.id) ||
        typeof view.title !== 'string' || typeof view.body !== 'string') return false
    if (view.readAt || seen.has(view.id) || accountId !== account) return false
    seen.add(view.id)
    if (seen.size > MAX_SEEN) seen.delete(seen.values().next().value)
    if (typeof Notification.isSupported === 'function' && !Notification.isSupported()) return false
    const chat = view.target?.kind === 'chat' && typeof view.target.workspaceId === 'string' &&
      CHAT_ID.test(view.target.workspaceId) ? view.target.workspaceId : null
    const win = hostedWindow()
    if (chat && win && !win.isDestroyed() && win.isFocused() && shownChat(win.webContents.getURL()) === chat) return false
    // `silent`: the account turned notification sounds off (the orchestrator read the preference).
    const notification = new Notification({ title: view.title || 'Freebuff', body: view.body, ...(silent ? { silent: true } : {}) })
    live.set(view.id, { notification, accountId })
    if (live.size > MAX_LIVE) forget(live.keys().next().value)
    notification.on('close', () => { if (live.get(view.id)?.notification === notification) live.delete(view.id) })
    notification.on('click', () => { void click(view.id, accountId, chat) })
    notification.show()
    return true
  }

  function handle(message) {
    if (!message || typeof message !== 'object') return
    if (message.kind === 'account') {
      account = typeof message.accountId === 'string' ? message.accountId : null
      for (const [id, entry] of live) if (entry.accountId !== account) close(id)
      return
    }
    if (message.kind !== 'event' || typeof message.accountId !== 'string') return
    const event = message.event
    if (event?.type === 'notification') show(message.accountId, event.notification, message.silent === true)
    else if (event?.type === 'read') {
      if (event.all === true) {
        for (const [id, entry] of live) if (entry.accountId === message.accountId) close(id)
      } else if (Array.isArray(event.ids)) {
        for (const id of event.ids) if (live.get(id)?.accountId === message.accountId) close(id)
      }
    }
  }

  return { handle, live }
}

/**
 * Reads the orchestrator's NDJSON stream for as long as the app runs. The orchestrator can restart
 * (a crash, an idle restart onto a new bundle) on a new port, so each attempt asks `server()` again.
 *
 * @param {{
 *   fetch: typeof fetch,
 *   server: () => ({ port: number, launchId: string } | null),
 *   onMessage: (message: unknown) => void,
 *   wait?: (ms: number) => Promise<void>,
 *   random?: () => number,
 *   now?: () => number,
 *   baseDelayMs?: number,
 *   maxDelayMs?: number,
 *   startingPollMs?: number,
 * }} deps
 */
function createNotificationFeed({ fetch, server, onMessage, wait, random = Math.random, now = Date.now,
  baseDelayMs = 1_000, maxDelayMs = 30_000, startingPollMs = 2_000 }) {
  const sleep = wait ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms).unref?.()))
  let stopped = false
  let controller = null

  async function attempt() {
    const target = server()
    if (!target) return 'starting'
    controller = new AbortController()
    const response = await fetch(`http://127.0.0.1:${target.port}/api/desktop-notifications/stream`, {
      headers: { 'x-freebuff-launch-id': target.launchId }, redirect: 'error', signal: controller.signal,
    })
    if (!response.ok || !response.body) {
      await response.body?.cancel().catch(() => {})
      return false
    }
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    for (;;) {
      const { value, done } = await reader.read()
      if (done) return true
      buffer += decoder.decode(value, { stream: true })
      let newline
      while ((newline = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, newline)
        buffer = buffer.slice(newline + 1)
        if (!line) continue
        let message
        try { message = JSON.parse(line) } catch { continue }
        if (message?.kind === 'keepalive') continue
        try { onMessage(message) } catch { /* one bad message must not end the feed */ }
      }
    }
  }

  async function run() {
    let failures = 0
    while (!stopped) {
      const started = now()
      let connected = false
      try { connected = await attempt() } catch { connected = false }
      if (stopped) return
      // The orchestrator is still starting (or restarting): poll briefly, it is not failing.
      if (connected === 'starting') { await sleep(startingPollMs); continue }
      // A stream that held a while was healthy; one that ended at once is a failure to back off from.
      failures = connected && now() - started > 10_000 ? 0 : failures + 1
      const ceiling = Math.min(maxDelayMs, baseDelayMs * 2 ** Math.max(0, failures - 1))
      await sleep(failures === 0 ? random() * baseDelayMs : ceiling / 2 + random() * (ceiling / 2))
    }
  }

  return {
    start() { void run() },
    stop() {
      stopped = true
      controller?.abort()
    },
  }
}

/**
 * main.cjs's one call. `hostedWorkspace` is createHostedWorkspace's handle; with no hosted window
 * open, a click brings the app back the way a Dock click does.
 */
function installCloudNotifications({ fetch, Notification, server, hostedWorkspace, getMainWindow, openMainWindow,
  focusApp, platform = process.platform }) {
  const notifications = createCloudNotifications({
    Notification,
    hostedWindow: () => hostedWorkspace.updateSurface.window(),
    surface: () => {
      if (hostedWorkspace.focus()) {
        if (platform === 'darwin') focusApp()
        return hostedWorkspace.updateSurface.window()
      }
      const main = getMainWindow()
      if (!main || main.isDestroyed()) void Promise.resolve(openMainWindow()).catch(() => {})
      else surfaceWindow({ mainWindow: main, threadWindows: new Map(), focusApp, platform })
      return null
    },
    markRead: async (id, accountId) => {
      const target = server()
      if (!target) return
      const response = await postMutation(fetch, `http://127.0.0.1:${target.port}/api/desktop-notifications/read`,
        target.launchId, { id, accountId })
      await response.body?.cancel().catch(() => {})
    },
  })
  const feed = createNotificationFeed({ fetch, server, onMessage: notifications.handle })
  feed.start()
  return { notifications, feed }
}

module.exports = { shownChat, openChat, createCloudNotifications, createNotificationFeed, installCloudNotifications }
