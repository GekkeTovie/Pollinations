'use strict'
// Reads one stored password from the freedesktop Secret Service (GNOME Keyring,
// KeePassXC) over the session D-Bus, for machines without libsecret's
// `secret-tool` (stock Ubuntu does not install libsecret-tools). It speaks just
// enough of the D-Bus wire protocol for this exchange, on one connection for all
// of it: the service closes a session when its client disconnects, so separate
// `gdbus`/`busctl` calls cannot share one. The exchange follows Chromium's
// components/os_crypt/async/browser/freedesktop_secret_key_provider.cc, read-only:
// it never creates a collection or an item. Errors carry no D-Bus error text.
const net = require('node:net')
const path = require('node:path')

const DBUS = {
  destination: 'org.freedesktop.DBus',
  path: '/org/freedesktop/DBus',
  interface: 'org.freedesktop.DBus',
}
const SECRETS = 'org.freedesktop.secrets'
const SERVICE = {
  destination: SECRETS,
  path: '/org/freedesktop/secrets',
  interface: 'org.freedesktop.Secret.Service',
}
const PROMPT = 'org.freedesktop.Secret.Prompt'
const OBJECT_PATH = /^\/(?:[A-Za-z0-9_]+(?:\/[A-Za-z0-9_]+)*)?$/
const MAX_MESSAGE = 1 << 20
// prettier-ignore
const ALIGN = { y: 1, g: 1, v: 1, n: 2, q: 2, b: 4, i: 4, u: 4, h: 4, s: 4, o: 4, a: 4, x: 8, t: 8, d: 8, '(': 8, '{': 8 }
// prettier-ignore
const FIELDS = [[1, 'path', 'o'], [2, 'interface', 's'], [3, 'member', 's'], [4, 'errorName', 's'], [5, 'replySerial', 'u'], [6, 'destination', 's'], [7, 'sender', 's'], [8, 'signature', 'g']]

const unavailable = () => new Error('Secret Service unavailable.')

// Index just past the one complete type that starts at sig[i].
function typeEnd(sig, i) {
  const c = sig[i]
  if (c === 'a') return typeEnd(sig, i + 1)
  if (c === '(' || c === '{') {
    const close = c === '(' ? ')' : '}'
    for (i++; sig[i] !== close; i = typeEnd(sig, i))
      if (i >= sig.length) throw unavailable()
    return i + 1
  }
  if (!Object.hasOwn(ALIGN, c)) throw unavailable()
  return i + 1
}
function splitTypes(sig, start = 0, end = sig.length) {
  const types = []
  for (let i = start; i < end; ) {
    const next = typeEnd(sig, i)
    types.push(sig.slice(i, next))
    i = next
  }
  return types
}

class Writer {
  constructor() {
    this.buf = Buffer.alloc(256)
    this.len = 0
  }
  room(n) {
    if (this.len + n <= this.buf.length) return
    const next = Buffer.alloc(Math.max(this.buf.length * 2, this.len + n))
    this.buf.copy(next, 0, 0, this.len)
    this.buf = next
  }
  align(n) {
    const pad = (n - (this.len % n)) % n
    this.room(pad)
    this.len += pad
  }
  raw(bytes) {
    this.room(bytes.length)
    Buffer.from(bytes).copy(this.buf, this.len)
    this.len += bytes.length
  }
  u32(n) {
    this.align(4)
    this.room(4)
    this.buf.writeUInt32LE(n, this.len)
    this.len += 4
  }
  value(type, v) {
    switch (type[0]) {
      case 'y':
        return this.raw([v])
      case 'b':
        return this.u32(v ? 1 : 0)
      case 'u':
        return this.u32(v)
      case 's':
      case 'o': {
        const bytes = Buffer.from(v)
        this.u32(bytes.length)
        return this.raw(Buffer.concat([bytes, Buffer.of(0)]))
      }
      case 'g':
        return this.raw(
          Buffer.concat([Buffer.of(v.length), Buffer.from(v), Buffer.of(0)]),
        )
      case 'v':
        this.value('g', v.type)
        return this.value(v.type, v.value)
      case 'a': {
        this.u32(0)
        const at = this.len - 4
        const item = type.slice(1)
        this.align(ALIGN[item[0]])
        const start = this.len
        if (item === 'y') this.raw(v)
        else
          for (const element of item[0] === '{' && !Array.isArray(v)
            ? v instanceof Map
              ? [...v]
              : Object.entries(v)
            : v)
            this.value(item, element)
        this.buf.writeUInt32LE(this.len - start, at)
        return
      }
      case '(':
      case '{':
        this.align(8)
        splitTypes(type, 1, type.length - 1).forEach((t, k) =>
          this.value(t, v[k]),
        )
        return
      default:
        throw unavailable()
    }
  }
  done() {
    return this.buf.subarray(0, this.len)
  }
}

class Reader {
  constructor(buf, le, pos) {
    Object.assign(this, { buf, le, pos })
  }
  take(n) {
    if (this.pos + n > this.buf.length) throw unavailable()
    this.pos += n
    return this.pos - n
  }
  align(n) {
    this.take((n - (this.pos % n)) % n)
  }
  number(size, method) {
    this.align(size)
    return this.buf[method + (this.le ? 'LE' : 'BE')](this.take(size))
  }
  string(length) {
    const at = this.take(length + 1)
    return this.buf.toString('utf8', at, at + length)
  }
  value(type) {
    switch (type[0]) {
      case 'y':
        return this.buf[this.take(1)]
      case 'b':
        return this.number(4, 'readUInt32') !== 0
      case 'u':
      case 'h':
        return this.number(4, 'readUInt32')
      case 'i':
        return this.number(4, 'readInt32')
      case 'n':
        return this.number(2, 'readInt16')
      case 'q':
        return this.number(2, 'readUInt16')
      case 'x':
        return this.number(8, 'readBigInt64')
      case 't':
        return this.number(8, 'readBigUInt64')
      case 'd':
        return this.number(8, 'readDouble')
      case 's':
      case 'o':
        return this.string(this.number(4, 'readUInt32'))
      case 'g':
        return this.string(this.buf[this.take(1)])
      case 'v': {
        const t = this.value('g')
        if (!t || typeEnd(t, 0) !== t.length) throw unavailable()
        return { type: t, value: this.value(t) }
      }
      case 'a': {
        const length = this.number(4, 'readUInt32')
        const item = type.slice(1)
        this.align(ALIGN[item[0]])
        const start = this.take(length)
        if (item === 'y') return this.buf.subarray(start, this.pos)
        const end = this.pos
        const out = []
        for (this.pos = start; this.pos < end; ) out.push(this.value(item))
        if (this.pos !== end) throw unavailable()
        return item[0] === '{' ? new Map(out) : out
      }
      case '(':
      case '{':
        this.align(8)
        return splitTypes(type, 1, type.length - 1).map((t) => this.value(t))
      default:
        throw unavailable()
    }
  }
}

function encodeMessage({
  type = 1,
  flags = 0,
  serial,
  signature = '',
  body = [],
  ...header
}) {
  const payload = new Writer()
  splitTypes(signature).forEach((t, k) => payload.value(t, body[k]))
  const bytes = payload.done()
  const w = new Writer()
  w.raw([0x6c, type, flags, 1])
  w.u32(bytes.length)
  w.u32(serial)
  w.value(
    'a(yv)',
    FIELDS.flatMap(([code, key, t]) => {
      const value = key === 'signature' ? signature || undefined : header[key]
      return value === undefined ? [] : [[code, { type: t, value }]]
    }),
  )
  w.align(8)
  w.raw(bytes)
  return w.done()
}

// One complete message from the front of `buf`, or null until more arrives.
function decodeMessage(buf) {
  if (buf.length < 16) return null
  const le = buf[0] === 0x6c
  if (!le && buf[0] !== 0x42) throw unavailable()
  const head = new Reader(buf, le, 4)
  const bodyLength = head.number(4, 'readUInt32')
  const serial = head.number(4, 'readUInt32')
  const fieldsEnd = 16 + head.number(4, 'readUInt32')
  const size = fieldsEnd + ((8 - (fieldsEnd % 8)) % 8) + bodyLength
  if (size > MAX_MESSAGE) throw unavailable()
  if (buf.length < size) return null
  const r = new Reader(buf.subarray(0, size), le, 12)
  const fields = new Map(r.value('a(yv)').map(([code, v]) => [code, v.value]))
  r.align(8)
  const message = { type: buf[1], flags: buf[2], serial }
  for (const [code, key] of FIELDS)
    if (fields.has(code)) message[key] = fields.get(code)
  message.body = splitTypes(message.signature || '').map((t) => r.value(t))
  return { message, size }
}

// One SASL EXTERNAL-authenticated connection. Every received byte is zeroed on
// close, since a GetSecrets reply carries the secret in the clear.
class Bus {
  constructor(socket) {
    this.socket = socket
    this.received = []
    this.input = Buffer.alloc(0)
    this.serial = 0
    this.calls = new Map()
    this.watchers = new Set()
    this.onCall = null
    this.authenticated = new Promise((resolve, reject) => {
      this.ready = resolve
      this.abort = reject
    })
    socket.on('data', (chunk) => this.receive(chunk))
    socket.on('error', () => this.close())
    socket.on('close', () => this.close())
  }
  receive(chunk) {
    if (this.closed) return chunk.fill(0)
    this.received.push(chunk)
    this.input = this.input.length ? Buffer.concat([this.input, chunk]) : chunk
    this.received.push(this.input)
    try {
      if (this.ready) {
        const end = this.input.indexOf('\r\n')
        if (end < 0) return
        const ok = this.input.toString('latin1', 0, 3) === 'OK '
        this.input = this.input.subarray(end + 2)
        if (!ok) return this.close()
        this.socket.write('BEGIN\r\n')
        this.ready()
        this.ready = null
      }
      for (let next; (next = decodeMessage(this.input)); ) {
        this.input = this.input.subarray(next.size)
        this.dispatch(next.message)
      }
    } catch {
      this.close()
    }
  }
  dispatch(m) {
    if (m.type === 2 || m.type === 3) {
      const call = this.calls.get(m.replySerial)
      if (!call) return
      this.calls.delete(m.replySerial)
      clearTimeout(call.timer)
      if (m.type === 2) call.resolve(m.body)
      else call.reject(unavailable())
    } else if (m.type === 4) {
      for (const w of this.watchers)
        if (
          w.path === m.path &&
          w.interface === m.interface &&
          w.member === m.member
        ) {
          this.watchers.delete(w)
          clearTimeout(w.timer)
          w.resolve(m.body)
        }
    } else if (m.type === 1) this.onCall?.(m)
  }
  send(message) {
    if (this.closed) return
    this.socket.write(
      encodeMessage({ type: 1, ...message, serial: ++this.serial }),
    )
  }
  call(message, timeout) {
    if (this.closed) return Promise.reject(unavailable())
    const serial = ++this.serial
    const bytes = encodeMessage({ ...message, type: 1, serial })
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.calls.delete(serial)
        reject(unavailable())
      }, timeout)
      this.calls.set(serial, { resolve, reject, timer })
      this.socket.write(bytes)
    })
  }
  // Register before the call that triggers the signal; a signal that arrives
  // first is otherwise lost.
  watch(match, timeout) {
    const promise = new Promise((resolve, reject) => {
      if (this.closed) return reject(unavailable())
      const watcher = { ...match, resolve, reject }
      watcher.timer = setTimeout(() => {
        this.watchers.delete(watcher)
        reject(unavailable())
      }, timeout)
      this.watchers.add(watcher)
    })
    promise.catch(() => {})
    return promise
  }
  close() {
    if (this.closed) return
    this.closed = true
    if (!this.socket.destroyed) this.socket.end(() => this.socket.destroy())
    for (const call of this.calls.values()) {
      clearTimeout(call.timer)
      call.reject(unavailable())
    }
    for (const w of this.watchers) {
      clearTimeout(w.timer)
      w.reject(unavailable())
    }
    this.calls.clear()
    this.watchers.clear()
    this.abort(unavailable())
    for (const bytes of this.received) bytes.fill(0)
    this.received = []
    this.input = Buffer.alloc(0)
  }
}

async function openBus(
  address,
  { uid = process.getuid?.(), timeout = 10000 } = {},
) {
  const bus = new Bus(net.createConnection({ path: address }))
  bus.authenticated.catch(() => {})
  bus.socket.write(
    `\0AUTH EXTERNAL ${Buffer.from(String(uid)).toString('hex')}\r\n`,
  )
  const timer = setTimeout(() => bus.close(), timeout)
  try {
    await bus.authenticated
    ;[bus.name] = await bus.call({ ...DBUS, member: 'Hello' }, timeout)
    return bus
  } catch (error) {
    bus.close()
    throw error
  } finally {
    clearTimeout(timer)
  }
}

// The session bus socket, as libdbus and sd-bus find it.
function busAddress(env = process.env) {
  for (const address of String(env.DBUS_SESSION_BUS_ADDRESS || '').split(';')) {
    const colon = address.indexOf(':')
    if (address.slice(0, colon) !== 'unix') continue
    const params = new Map(
      address
        .slice(colon + 1)
        .split(',')
        .map((pair) => {
          const eq = pair.indexOf('=')
          return [pair.slice(0, eq), decodeURIComponent(pair.slice(eq + 1))]
        }),
    )
    if (params.get('path')) return params.get('path')
    if (params.get('abstract')) return `\0${params.get('abstract')}`
  }
  if (env.XDG_RUNTIME_DIR) return path.join(env.XDG_RUNTIME_DIR, 'bus')
  throw unavailable()
}

// A locked object answers with a prompt; the OS shows it when we call Prompt,
// and the result arrives later in its Completed signal.
async function completePrompt(bus, prompt, { timeout, promptTimeout }) {
  if (!OBJECT_PATH.test(prompt)) throw unavailable()
  const target = { destination: SECRETS, path: prompt, interface: PROMPT }
  await bus.call(
    {
      ...DBUS,
      member: 'AddMatch',
      signature: 's',
      body: [
        `type='signal',sender='${SECRETS}',interface='${PROMPT}',member='Completed',path='${prompt}'`,
      ],
    },
    timeout,
  )
  const completed = bus.watch(
    { path: prompt, interface: PROMPT, member: 'Completed' },
    promptTimeout,
  )
  await bus.call(
    { ...target, member: 'Prompt', signature: 's', body: [''] },
    timeout,
  )
  let dismissed, result
  try {
    ;[dismissed, result] = await completed
  } catch (error) {
    bus.send({ ...target, member: 'Dismiss' })
    throw error
  }
  if (dismissed || !Array.isArray(result?.value)) throw unavailable()
  return result.value
}

// Returns a copy of the stored secret; the caller zeroes it after use.
async function readSecretServicePassword(
  application,
  {
    env = process.env,
    address,
    uid,
    timeout = 10000,
    promptTimeout = 120000,
  } = {},
) {
  const bus = await openBus(address ?? busAddress(env), { uid, timeout })
  try {
    const call = (target, member, signature, body) =>
      bus.call({ ...target, member, signature, body }, timeout)
    const unlock = async (object) => {
      let [unlocked, prompt] = await call(SERVICE, 'Unlock', 'ao', [[object]])
      if (prompt !== '/')
        unlocked = await completePrompt(bus, prompt, { timeout, promptTimeout })
      if (!unlocked.length) throw unavailable()
    }
    const [collection] = await call(SERVICE, 'ReadAlias', 's', ['default'])
    if (collection === '/') throw unavailable()
    await unlock(collection)
    const [, session] = await call(SERVICE, 'OpenSession', 'sv', [
      'plain',
      { type: 's', value: '' },
    ])
    const [items] = await call(
      {
        destination: SECRETS,
        path: collection,
        interface: 'org.freedesktop.Secret.Collection',
      },
      'SearchItems',
      'a{ss}',
      [{ application }],
    )
    if (!items.length) throw unavailable()
    await unlock(items[0])
    const [secrets] = await call(SERVICE, 'GetSecrets', 'aoo', [
      [items[0]],
      session,
    ])
    const value = secrets.get(items[0])?.[2]
    if (!value?.length) throw unavailable()
    return Buffer.from(value)
  } finally {
    // Disconnecting closes the session.
    bus.close()
  }
}

module.exports = {
  busAddress,
  decodeMessage,
  encodeMessage,
  openBus,
  readSecretServicePassword,
}
