import { afterEach, expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pbkdf2Sync } from 'node:crypto'
const {
  busAddress,
  decodeMessage,
  encodeMessage,
  openBus,
  readSecretServicePassword,
} = require('./secret-service.cjs')
const { readChromiumKey } = require('./browser-import.cjs')

const COLLECTION = '/org/freedesktop/secrets/collection/login'
const PROMPT_PATH = '/org/freedesktop/secrets/prompt/p1'
const SESSION = '/org/freedesktop/secrets/session/s1'
const CHROME_ITEM = `${COLLECTION}/1`
const LEAK = 'sensitive-dbus-error-detail'

const cleanups: (() => unknown)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})
function tempDir() {
  const dir = mkdtempSync(join(tmpdir(), 'ss-'))
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

type Reply = {
  signature?: string
  body?: unknown[]
  error?: string
  signal?: Record<string, unknown>
}
// A fake GNOME Keyring: one collection holding Chrome's and Chromium's keys.
function keyring({
  locked = [] as string[],
  prompt = 'unlock' as 'unlock' | 'dismiss' | 'ignore',
} = {}) {
  const state = { locked: new Set(locked), log: [] as string[] }
  const items: Record<string, { application: string; secret: string }> = {
    [CHROME_ITEM]: { application: 'chrome', secret: 'Y2hyb21lLWtleQ==' },
    [`${COLLECTION}/2`]: {
      application: 'chromium',
      secret: 'Y2hyb21pdW0ta2V5',
    },
  }
  // Like GNOME Keyring, unlocking a collection unlocks its items.
  const isLocked = (o: string) =>
    state.locked.has(o) ||
    (o.startsWith(`${COLLECTION}/`) && state.locked.has(COLLECTION))
  let waiting: string[] = []
  const handle = (m: any): Reply => {
    state.log.push(m.member)
    switch (m.member) {
      case 'ReadAlias':
        return { signature: 'o', body: [COLLECTION] }
      case 'Unlock': {
        const [objects] = m.body
        if (!objects.some(isLocked))
          return { signature: 'aoo', body: [objects, '/'] }
        waiting = objects
        return { signature: 'aoo', body: [[], PROMPT_PATH] }
      }
      case 'Prompt': {
        if (prompt === 'ignore') return {}
        const dismissed = prompt === 'dismiss'
        if (!dismissed) waiting.forEach((o) => state.locked.delete(o))
        return {
          signal: {
            path: PROMPT_PATH,
            interface: 'org.freedesktop.Secret.Prompt',
            member: 'Completed',
            signature: 'bv',
            body: [dismissed, { type: 'ao', value: dismissed ? [] : waiting }],
          },
        }
      }
      case 'Dismiss':
        return {}
      case 'OpenSession':
        return { signature: 'vo', body: [{ type: 's', value: '' }, SESSION] }
      case 'SearchItems':
        return {
          signature: 'ao',
          body: [
            Object.keys(items).filter(
              (p) => items[p].application === m.body[0].get('application'),
            ),
          ],
        }
      case 'GetSecrets': {
        const [paths, session] = m.body
        if (session !== SESSION || paths.some(isLocked))
          return { error: 'org.freedesktop.Secret.Error.IsLocked' }
        return {
          signature: 'a{o(oayays)}',
          body: [
            new Map(
              paths.map((p: string) => [
                p,
                [
                  session,
                  Buffer.alloc(0),
                  Buffer.from(items[p].secret),
                  'text/plain',
                ],
              ]),
            ),
          ],
        }
      }
      default:
        return { error: 'org.freedesktop.DBus.Error.UnknownMethod' }
    }
  }
  return { state, handle }
}
function reply(m: any, r: Reply, destination: string) {
  return r.error
    ? {
        type: 3,
        errorName: r.error,
        replySerial: m.serial,
        destination,
        signature: 's',
        body: [LEAK],
      }
    : {
        type: 2,
        replySerial: m.serial,
        destination,
        signature: r.signature,
        body: r.body,
      }
}

// A socket that plays both the bus daemon and the Secret Service.
async function fakeBus(handle: (m: any) => Reply, log: string[]) {
  const address = join(tempDir(), 'bus')
  const stats = { connections: 0 }
  const sockets: Socket[] = []
  const server: Server = createServer((socket) => {
    stats.connections++
    sockets.push(socket)
    socket.on('error', () => {})
    let input = Buffer.alloc(0)
    let authed = false
    let serial = 0
    const send = (m: Record<string, unknown>) =>
      socket.write(encodeMessage({ ...m, serial: ++serial }))
    socket.on('data', (chunk) => {
      input = Buffer.concat([input, chunk])
      while (!authed) {
        const end = input.indexOf('\r\n')
        if (end < 0) return
        const line = input.toString('latin1', 0, end)
        input = input.subarray(end + 2)
        if (line.startsWith('\0AUTH EXTERNAL '))
          socket.write('OK 0123456789abcdef0123456789abcdef\r\n')
        else if (line === 'BEGIN') authed = true
      }
      for (let next; (next = decodeMessage(input)); ) {
        input = input.subarray(next.size)
        const m = next.message
        if (m.destination === 'org.freedesktop.DBus') {
          log.push(m.member)
          send(
            reply(
              m,
              m.member === 'Hello' ? { signature: 's', body: [':1.7'] } : {},
              ':1.7',
            ),
          )
          continue
        }
        const r = handle(m)
        send(reply(m, r, ':1.7'))
        if (r.signal) send({ type: 4, destination: ':1.7', ...r.signal })
      }
    })
  })
  await new Promise<void>((resolve) => server.listen(address, resolve))
  cleanups.push(() => {
    sockets.forEach((s) => s.destroy())
    return new Promise((resolve) => server.close(resolve))
  })
  return { address, stats }
}

const derive = (secret: string) =>
  pbkdf2Sync(secret, 'saltysalt', 1, 16, 'sha1')
const missingSecretTool = async () => {
  throw Object.assign(new Error('spawn secret-tool ENOENT'), { code: 'ENOENT' })
}

test('without secret-tool, Linux reads the browser key from the Secret Service on one connection', async () => {
  const { state, handle } = keyring()
  const bus = await fakeBus(handle, state.log)
  const key = await readChromiumKey(
    { keyService: 'chrome' },
    'linux',
    missingSecretTool,
    (application: string) =>
      readSecretServicePassword(application, {
        address: bus.address,
        timeout: 2000,
      }),
  )
  expect(key).toEqual(derive('Y2hyb21lLWtleQ=='))
  expect(bus.stats.connections).toBe(1)
  expect(state.log).toEqual([
    'Hello',
    'ReadAlias',
    'Unlock',
    'OpenSession',
    'SearchItems',
    'Unlock',
    'GetSecrets',
  ])
  // Each browser reads only its own key.
  const chromium = await readSecretServicePassword('chromium', {
    address: bus.address,
    timeout: 2000,
  })
  expect(chromium.toString()).toBe('Y2hyb21pdW0ta2V5')
})

test('a locked keyring prompts once, and a dismissed prompt yields no key', async () => {
  const unlocked = keyring({ locked: [COLLECTION] })
  const bus = await fakeBus(unlocked.handle, unlocked.state.log)
  const secret = await readSecretServicePassword('chrome', {
    address: bus.address,
    timeout: 2000,
  })
  expect(secret.toString()).toBe('Y2hyb21lLWtleQ==')
  // The match is in place before Prompt, so an early Completed is not lost.
  expect(unlocked.state.log.slice(0, 5)).toEqual([
    'Hello',
    'ReadAlias',
    'Unlock',
    'AddMatch',
    'Prompt',
  ])
  expect(unlocked.state.log.filter((m) => m === 'Prompt')).toHaveLength(1)

  const dismissed = keyring({ locked: [COLLECTION], prompt: 'dismiss' })
  const other = await fakeBus(dismissed.handle, dismissed.state.log)
  const error = await readSecretServicePassword('chrome', {
    address: other.address,
    timeout: 2000,
  }).catch((e: Error) => e)
  expect(error.message).toBe('Secret Service unavailable.')
  expect(dismissed.state.log).not.toContain('OpenSession')
  expect(dismissed.state.log).not.toContain('GetSecrets')
})

test('a browser with no stored key fails without creating one, and an error reply exposes nothing', async () => {
  const { state, handle } = keyring()
  const bus = await fakeBus(handle, state.log)
  const missing = await readSecretServicePassword('brave', {
    address: bus.address,
    timeout: 2000,
  }).catch((e: Error) => e)
  expect(missing.message).toBe('Secret Service unavailable.')
  expect(state.log.at(-1)).toBe('SearchItems')

  const failing = keyring()
  const broken = await fakeBus(
    (m) =>
      m.member === 'GetSecrets' ? { error: 'x.Failed' } : failing.handle(m),
    failing.state.log,
  )
  const error = await readSecretServicePassword('chrome', {
    address: broken.address,
    timeout: 2000,
  }).catch((e: Error) => e)
  expect(String(error.message)).not.toContain(LEAK)
  expect(JSON.stringify(error)).not.toContain(LEAK)
})

test('a prompt nobody answers times out and is dismissed', async () => {
  const { state, handle } = keyring({ locked: [COLLECTION], prompt: 'ignore' })
  const bus = await fakeBus(handle, state.log)
  const error = await readSecretServicePassword('chrome', {
    address: bus.address,
    timeout: 2000,
    promptTimeout: 50,
  }).catch((e: Error) => e)
  expect(error.message).toBe('Secret Service unavailable.')
  for (let i = 0; i < 50 && !state.log.includes('Dismiss'); i++)
    await new Promise((resolve) => setTimeout(resolve, 10))
  expect(state.log).toContain('Dismiss')
})

test('secret-tool stays first, and its own failures never reach D-Bus', async () => {
  let asked = 0
  const readSecret = async () => {
    asked++
    return Buffer.from('unused')
  }
  const key = await readChromiumKey(
    { keyService: 'chrome' },
    'linux',
    async () => ({ stdout: 'from-secret-tool\n' }),
    readSecret,
  )
  expect(key).toEqual(derive('from-secret-tool'))
  const denied = await readChromiumKey(
    { keyService: 'chrome' },
    'linux',
    async () => {
      throw Object.assign(new Error('Command failed'), { code: 1 })
    },
    readSecret,
  ).catch((e: Error) => e)
  expect(denied).toBeInstanceOf(Error)
  expect(asked).toBe(0)
  // An empty secret is no key.
  const empty = await readChromiumKey(
    { keyService: 'chrome' },
    'linux',
    missingSecretTool,
    async () => Buffer.alloc(0),
  ).catch((e: Error) => e)
  expect(empty.message).toBe('Browser key unavailable.')
})

test('the session bus is found as libdbus finds it', () => {
  expect(
    busAddress({
      DBUS_SESSION_BUS_ADDRESS:
        'tcp:host=x,port=1;unix:path=/run/user/1000/b%2cus,guid=00',
    }),
  ).toBe('/run/user/1000/b,us')
  expect(
    busAddress({ DBUS_SESSION_BUS_ADDRESS: 'unix:abstract=/tmp/dbus-x' }),
  ).toBe('\0/tmp/dbus-x')
  expect(
    busAddress({
      DBUS_SESSION_BUS_ADDRESS: 'unix:runtime=yes',
      XDG_RUNTIME_DIR: '/run/user/1000',
    }),
  ).toBe('/run/user/1000/bus')
  expect(() => busAddress({})).toThrow('Secret Service unavailable.')
})

// The fake bus above shares this module's codec, so on its own it cannot catch
// a wire-format mistake both ends make. These bytes are worked out from the
// D-Bus specification; the Hello header is the one every libdbus client sends.
test('messages follow the D-Bus wire format', () => {
  const hello = encodeMessage({
    serial: 1,
    path: '/org/freedesktop/DBus',
    interface: 'org.freedesktop.DBus',
    member: 'Hello',
    destination: 'org.freedesktop.DBus',
  })
  expect(hello.subarray(0, 28).toString('hex')).toBe(
    '6c01000100000000010000006d00000001016f00150000002f6f7267',
  )
  expect(hello.length).toBe(128)
  const reply = encodeMessage({
    type: 2,
    serial: 2,
    replySerial: 1,
    signature: 'a{o(oayays)}',
    body: [new Map([['/a', ['/s', Buffer.alloc(0), Buffer.from('A'), 't']]])],
  })
  expect(reply.subarray(-42).toString('hex')).toBe(
    '22000000' +
      '00000000' +
      '020000002f610000' +
      '020000002f730000' +
      '000000000100000041000000' +
      '010000007400',
  )
  const { message, size } = decodeMessage(reply)
  expect(size).toBe(reply.length)
  expect(message).toMatchObject({ type: 2, replySerial: 1 })
  expect(message.body[0].get('/a')[2].toString()).toBe('A')
  expect(decodeMessage(reply.subarray(0, reply.length - 1))).toBeNull()
})

// A real dbus-daemon validates every message it routes and drops a client that
// sends a malformed one.
const dbusDaemon = Bun.which('dbus-daemon')
test.skipIf(!dbusDaemon)(
  'a real dbus-daemon routes the whole exchange, prompt included',
  async () => {
    const dir = tempDir()
    const address = join(dir, 'bus')
    const config = join(dir, 'bus.conf')
    writeFileSync(
      config,
      `<!DOCTYPE busconfig PUBLIC "-//freedesktop//DTD D-Bus Bus Configuration 1.0//EN"
 "http://www.freedesktop.org/standards/dbus/1.0/busconfig.dtd">
<busconfig>
  <type>session</type>
  <listen>unix:path=${address}</listen>
  <auth>EXTERNAL</auth>
  <policy context="default">
    <allow send_destination="*" eavesdrop="true"/>
    <allow eavesdrop="true"/>
    <allow own="*"/>
  </policy>
</busconfig>
`,
    )
    const daemon = Bun.spawn(
      [dbusDaemon!, `--config-file=${config}`, '--nofork', '--print-address'],
      { stdout: 'pipe', stderr: 'ignore' },
    )
    cleanups.push(() => daemon.kill())
    const reader = daemon.stdout.getReader()
    await reader.read()
    reader.releaseLock()

    const { state, handle } = keyring({ locked: [COLLECTION] })
    const service = await openBus(address, { timeout: 2000 })
    cleanups.push(() => service.close())
    const [owner] = await service.call(
      {
        destination: 'org.freedesktop.DBus',
        path: '/org/freedesktop/DBus',
        interface: 'org.freedesktop.DBus',
        member: 'RequestName',
        signature: 'su',
        body: ['org.freedesktop.secrets', 4],
      },
      2000,
    )
    expect(owner).toBe(1)
    service.onCall = (m: any) => {
      const r = handle(m)
      service.send(reply(m, r, m.sender))
      // Broadcast, so only the client's AddMatch rule delivers it.
      if (r.signal) service.send({ type: 4, ...r.signal })
    }

    const secret = await readSecretServicePassword('chrome', {
      address,
      timeout: 2000,
    })
    expect(secret.toString()).toBe('Y2hyb21lLWtleQ==')
    expect(state.log).toEqual([
      'ReadAlias',
      'Unlock',
      'Prompt',
      'OpenSession',
      'SearchItems',
      'Unlock',
      'GetSecrets',
    ])
  },
)
