import { expect, test } from 'bun:test'
import { EventEmitter } from 'node:events'
import { createRequire } from 'node:module'

const { shownChat, openChat, createCloudNotifications, createNotificationFeed } = createRequire(import.meta.url)(
  './cloud-notifications.cjs',
)

const view = (id: string, extra: Record<string, unknown> = {}) => ({
  id, trigger: 'chat_finished', title: 'Fix the build', body: 'Freebuff finished working.',
  target: { kind: 'chat', workspaceId: 'chat-1' }, createdAt: '2026-11-18T00:00:00.000Z', readAt: null, ...extra,
})
const notify = (id: string, extra?: Record<string, unknown>, accountId = 'user-1') =>
  ({ kind: 'event', accountId, event: { type: 'notification', notification: view(id, extra) } })

function hostedWindow({ url = 'https://freebuff.com/', focused = false } = {}) {
  const scripts: string[] = []
  const loads: string[] = []
  const win = {
    focused,
    url,
    scripts,
    loads,
    isDestroyed: () => false,
    isFocused: () => win.focused,
    webContents: {
      getURL: () => win.url,
      executeJavaScript: async (script: string) => { scripts.push(script) },
      loadURL: async (next: string) => { loads.push(next); win.url = next },
    },
  }
  return win
}

function fixture({ supported = true, win = hostedWindow() as ReturnType<typeof hostedWindow> | null } = {}) {
  const shown: FakeNotification[] = []
  const reads: [string, string][] = []
  let surfaced = 0
  class FakeNotification extends EventEmitter {
    static isSupported = () => supported
    closed = false
    constructor(readonly options: { title: string; body: string; silent?: boolean }) { super() }
    show() { shown.push(this) }
    close() { this.closed = true; this.emit('close') }
  }
  const notifications = createCloudNotifications({
    Notification: FakeNotification,
    hostedWindow: () => win,
    surface: () => { surfaced++; return win },
    markRead: async (id: string, accountId: string) => { reads.push([id, accountId]) },
  })
  notifications.handle({ kind: 'account', accountId: 'user-1' })
  return { notifications, shown, reads, win, surfaced: () => surfaced }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

test('shownChat reads the hosted route for a chat', () => {
  expect(shownChat('https://freebuff.com/?thread=chat-1')).toBe('chat-1')
  expect(shownChat('https://freebuff.com/?project=p1')).toBeNull()
  expect(shownChat('https://freebuff.com/cli?thread=chat-1')).toBeNull()
  expect(shownChat('https://freebuff.com/?thread=..%2Fx')).toBeNull()
  expect(shownChat('nonsense')).toBeNull()
})

test('a notification is shown once, with its copy', () => {
  const f = fixture()
  f.notifications.handle(notify('n1'))
  f.notifications.handle(notify('n1'))
  expect(f.shown.map((n) => n.options)).toEqual([{ title: 'Fix the build', body: 'Freebuff finished working.' }])
})

test('skipped while the focused workspace shows that chat; shown when it shows another or is in the background', () => {
  const win = hostedWindow({ url: 'https://freebuff.com/?thread=chat-1', focused: true })
  const f = fixture({ win })
  f.notifications.handle(notify('n1'))
  expect(f.shown).toHaveLength(0)
  win.url = 'https://freebuff.com/?thread=chat-2'
  f.notifications.handle(notify('n2'))
  win.url = 'https://freebuff.com/?thread=chat-1'
  win.focused = false
  f.notifications.handle(notify('n3'))
  expect(f.shown).toHaveLength(2)
})

test('nothing is shown when already read, for another account, or without OS support', () => {
  const f = fixture()
  f.notifications.handle(notify('n1', { readAt: '2026-11-18T00:00:01.000Z' }))
  f.notifications.handle(notify('n2', {}, 'user-2'))
  f.notifications.handle({ kind: 'event', accountId: 'user-1', event: { type: 'notification', notification: { id: 'n3' } } })
  expect(f.shown).toHaveLength(0)
  const unsupported = fixture({ supported: false })
  unsupported.notifications.handle(notify('n4'))
  expect(unsupported.shown).toHaveLength(0)
})

test('a read event closes the notification; read-all closes every one of that account', () => {
  const f = fixture()
  f.notifications.handle(notify('n1'))
  f.notifications.handle(notify('n2'))
  f.notifications.handle(notify('n3'))
  f.notifications.handle({ kind: 'event', accountId: 'user-1', event: { type: 'read', ids: ['n1'] } })
  expect(f.shown.map((n) => n.closed)).toEqual([true, false, false])
  expect(f.notifications.live.has('n1')).toBe(false)
  f.notifications.handle({ kind: 'event', accountId: 'user-1', event: { type: 'read', ids: [], all: true } })
  expect(f.shown.map((n) => n.closed)).toEqual([true, true, true])
})

test('an account change closes the previous account\'s notifications', () => {
  const f = fixture()
  f.notifications.handle(notify('n1'))
  f.notifications.handle({ kind: 'account', accountId: null })
  expect(f.shown[0]!.closed).toBe(true)
})

test('a click surfaces the workspace, opens the chat in-page, then marks it read', async () => {
  const f = fixture()
  f.notifications.handle(notify('n1'))
  f.shown[0]!.emit('click')
  await settle()
  expect(f.surfaced()).toBe(1)
  expect(f.win!.scripts).toHaveLength(1)
  expect(f.win!.scripts[0]).toContain(`history.pushState({}, '', "/?thread=chat-1")`)
  expect(f.reads).toEqual([['n1', 'user-1']])
  expect(f.notifications.live.size).toBe(0)
})

test('a click with no workspace open leaves the chat unread; one with no target just marks read', async () => {
  const f = fixture({ win: null })
  f.notifications.handle(notify('n1'))
  f.notifications.handle(notify('n2', { target: null }))
  f.shown[0]!.emit('click')
  f.shown[1]!.emit('click')
  await settle()
  expect(f.surfaced()).toBe(2)
  expect(f.reads).toEqual([['n2', 'user-1']])
})

test('openChat loads the URL off the chat route, and does nothing when already there', async () => {
  const settings = hostedWindow({ url: 'https://freebuff.com/settings' })
  expect(await openChat(settings, 'chat-1')).toBe(true)
  expect(settings.loads).toEqual(['https://freebuff.com/?thread=chat-1'])
  const there = hostedWindow({ url: 'https://freebuff.com/?thread=chat-1' })
  expect(await openChat(there, 'chat-1')).toBe(true)
  expect(there.scripts).toEqual([])
  expect(await openChat(there, 'bad id')).toBe(false)
})

test('the feed reads NDJSON lines, skips keepalives and reconnects to a restarted orchestrator', async () => {
  const encoder = new TextEncoder()
  const requests: { url: string; headers: Record<string, string> }[] = []
  const messages: unknown[] = []
  const waits: number[] = []
  let server: { port: number; launchId: string } | null = null
  let releaseWait = () => {}
  const bodies = [
    ['{"kind":"account","accountId":"u"}\n{"kind":"keep', 'alive"}\nnot json\n{"kind":"event","accountId":"u","event":{"type":"read","ids":[]}}\n'],
  ]
  const feed = createNotificationFeed({
    server: () => server,
    random: () => 0.5,
    now: () => 0,
    onMessage: (message: unknown) => messages.push(message),
    wait: (ms: number) => new Promise<void>((resolve) => { waits.push(ms); releaseWait = resolve }),
    fetch: async (url: string, init: { headers: Record<string, string> }) => {
      requests.push({ url, headers: init.headers })
      const chunks = bodies.shift()
      if (!chunks) return new Response('gone', { status: 503 })
      return new Response(new ReadableStream({
        start(controller) {
          for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
          controller.close()
        },
      }))
    },
  })
  feed.start()
  await settle()
  expect(requests).toHaveLength(0)
  expect(waits).toEqual([2_000]) // still starting: a short poll, not a failure
  server = { port: 4100, launchId: 'launch-1' }
  releaseWait()
  await settle(); await settle()
  expect(requests[0]).toEqual({ url: 'http://127.0.0.1:4100/api/desktop-notifications/stream',
    headers: { 'x-freebuff-launch-id': 'launch-1' } })
  expect(messages).toEqual([
    { kind: 'account', accountId: 'u' },
    { kind: 'event', accountId: 'u', event: { type: 'read', ids: [] } },
  ])
  // that stream ended at once (now() never moves): back off rather than spin
  expect(waits.at(-1)).toBe(750)
  server = { port: 4200, launchId: 'launch-2' }
  releaseWait()
  await settle(); await settle()
  expect(requests[1]!.url).toBe('http://127.0.0.1:4200/api/desktop-notifications/stream')
  expect(waits.at(-1)).toBe(1_500)
  feed.stop()
  releaseWait()
})

test('a message marked silent shows a silent notification', () => {
  const f = fixture()
  f.notifications.handle({ ...notify('n1'), silent: true })
  f.notifications.handle(notify('n2'))
  expect(f.shown.map((n) => n.options)).toEqual([
    { title: 'Fix the build', body: 'Freebuff finished working.', silent: true },
    { title: 'Fix the build', body: 'Freebuff finished working.' },
  ])
})
