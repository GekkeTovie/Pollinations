/**
 * Discord Rich Presence over the local IPC socket. The protocol is spoken against a fake Discord
 * on a real Unix socket, so framing, the handshake, and "closing the socket clears the activity"
 * are exercised as bytes rather than asserted against a mock of ourselves.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'

const require_ = createRequire(import.meta.url)
const presenceModule = require_('./discord-presence.cjs')
const { activityFor, createDiscordPresence, createFrameDecoder, discordIpcPaths, encodeFrame } =
  presenceModule

type Frame = { op: number; data: any }

/** A stand-in for the Discord client: answers the handshake, records every frame it is sent. */
function fakeDiscord(socketPath: string, opts: { refuse?: boolean } = {}) {
  const received: Frame[] = []
  const sockets = new Set<net.Socket>()
  const server = net.createServer((socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
    const decode = createFrameDecoder()
    socket.on('data', (chunk) => {
      for (const frame of decode(chunk) as Frame[]) {
        received.push(frame)
        if (frame.op !== 0) continue
        if (opts.refuse) {
          socket.write(encodeFrame(2, { code: 4000, message: 'Invalid Client ID' }))
        } else {
          socket.write(encodeFrame(1, { cmd: 'DISPATCH', evt: 'READY', data: { v: 1 } }))
        }
      }
    })
  })
  const listening = new Promise<void>((resolve) => server.listen(socketPath, resolve))
  return {
    received,
    listening,
    activities: () => received.filter((f) => f.op === 1).map((f) => f.data),
    /** Discord quitting: every client connection drops */
    dropClients: () => {
      for (const socket of sockets) socket.destroy()
    },
    close: () =>
      new Promise<void>((resolve) => {
        for (const socket of sockets) socket.destroy()
        server.close(() => resolve())
      }),
  }
}

const until = async (check: () => boolean, ms = 2000) => {
  const deadline = Date.now() + ms
  while (!check()) {
    if (Date.now() > deadline) throw new Error('timed out waiting')
    await new Promise((r) => setTimeout(r, 5))
  }
}

const cleanups: (() => unknown)[] = []
afterEach(async () => {
  for (const fn of cleanups.splice(0).reverse()) await fn()
})

function tempSocketDir() {
  // short: a Unix socket path is capped near 104 bytes on macOS
  const dir = fs.mkdtempSync(path.join('/tmp', 'fbd-'))
  cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}

function start(opts: Record<string, unknown>) {
  const presence = createDiscordPresence({
    clientId: '123',
    pid: 42,
    connect: (p: string) => net.createConnection(p),
    retryMs: 20,
    minGapMs: 0,
    startedAt: 1_700_000_000_000,
    ...opts,
  })
  cleanups.push(() => presence.stop())
  return presence
}

describe('framing', () => {
  test('round-trips, including a frame split across chunks and two in one chunk', () => {
    const a = encodeFrame(1, { hello: 'wörld' })
    const b = encodeFrame(3, { n: 2 })
    const decode = createFrameDecoder()
    expect(decode(a.subarray(0, 5))).toEqual([])
    expect(decode(Buffer.concat([a.subarray(5), b]))).toEqual([
      { op: 1, data: { hello: 'wörld' } },
      { op: 3, data: { n: 2 } },
    ])
  })
})

describe('socket paths', () => {
  test('Windows uses the ten named pipes', () => {
    const paths = discordIpcPaths('win32', {})
    expect(paths).toHaveLength(10)
    expect(paths[0]).toBe('\\\\?\\pipe\\discord-ipc-0')
  })

  test('Unix tries the runtime dir first, then temp, and covers Flatpak and Snap', () => {
    const paths = discordIpcPaths('linux', { XDG_RUNTIME_DIR: '/run/user/1000/', TMPDIR: '/tmp' })
    expect(paths[0]).toBe('/run/user/1000/discord-ipc-0')
    expect(paths).toContain('/run/user/1000/app/com.discordapp.Discord/discord-ipc-0')
    expect(paths).toContain('/run/user/1000/snap.discord/discord-ipc-3')
    // /tmp appears twice in the inputs and once in the output
    expect(paths.filter((p: string) => p === '/tmp/discord-ipc-0')).toHaveLength(1)
  })
})

describe('what appears on the profile', () => {
  test('says nothing about the project, only whether an agent is working', () => {
    const idle = activityFor({ busy: false, startedAt: 1_700_000_000_500 })
    const busy = activityFor({ busy: true, startedAt: 1_700_000_000_500 })
    expect(idle.details).toBe('Coding with Freebuff')
    expect(busy.details).toBe('Agent at work')
    expect(idle.timestamps).toEqual({ start: 1_700_000_000 })
    expect(Object.keys(idle).sort()).toEqual(['assets', 'buttons', 'details', 'timestamps'])
  })
})

describe('presence', () => {
  test('handshakes with the client id and sets the activity for this pid', async () => {
    const dir = tempSocketDir()
    const discord = fakeDiscord(path.join(dir, 'discord-ipc-0'))
    cleanups.push(discord.close)
    await discord.listening

    start({ paths: [path.join(dir, 'discord-ipc-0')] })
    await until(() => discord.activities().length === 1)

    expect(discord.received[0]).toEqual({ op: 0, data: { v: 1, client_id: '123' } })
    const [set] = discord.activities()
    expect(set.cmd).toBe('SET_ACTIVITY')
    expect(set.args.pid).toBe(42)
    expect(set.args.activity.details).toBe('Coding with Freebuff')
  })

  test('skips slots nothing listens on and connects to the first that answers', async () => {
    const dir = tempSocketDir()
    const discord = fakeDiscord(path.join(dir, 'discord-ipc-1'))
    cleanups.push(discord.close)
    await discord.listening

    const presence = start({ paths: [path.join(dir, 'discord-ipc-0'), path.join(dir, 'discord-ipc-1')] })
    await until(() => presence.connected())
  })

  test('mirrors busy, and does not resend an unchanged activity', async () => {
    const dir = tempSocketDir()
    const discord = fakeDiscord(path.join(dir, 'discord-ipc-0'))
    cleanups.push(discord.close)
    await discord.listening

    const presence = start({ paths: [path.join(dir, 'discord-ipc-0')] })
    await until(() => discord.activities().length === 1)
    presence.setBusy(true)
    presence.setBusy(true) // the heartbeat repeats itself
    await until(() => discord.activities().length === 2)
    await new Promise((r) => setTimeout(r, 30))
    expect(discord.activities()).toHaveLength(2)
    expect(discord.activities()[1].args.activity.details).toBe('Agent at work')
  })

  test('turning it off closes the connection, which is what clears the activity', async () => {
    const dir = tempSocketDir()
    const discord = fakeDiscord(path.join(dir, 'discord-ipc-0'))
    cleanups.push(discord.close)
    await discord.listening

    const presence = start({ paths: [path.join(dir, 'discord-ipc-0')] })
    await until(() => presence.connected())
    presence.setEnabled(false)
    expect(presence.connected()).toBe(false)
    await new Promise((r) => setTimeout(r, 60))
    // no reconnect while off, despite the 20ms retry
    expect(discord.received.filter((f) => f.op === 0)).toHaveLength(1)

    presence.setEnabled(true)
    await until(() => presence.connected())
  })

  test('starting disabled never connects', async () => {
    const dir = tempSocketDir()
    const discord = fakeDiscord(path.join(dir, 'discord-ipc-0'))
    cleanups.push(discord.close)
    await discord.listening

    start({ paths: [path.join(dir, 'discord-ipc-0')], enabled: false })
    await new Promise((r) => setTimeout(r, 60))
    expect(discord.received).toHaveLength(0)
  })

  test('with no client id it is inert, and cannot be turned on', async () => {
    const dir = tempSocketDir()
    const discord = fakeDiscord(path.join(dir, 'discord-ipc-0'))
    cleanups.push(discord.close)
    await discord.listening

    const presence = start({ paths: [path.join(dir, 'discord-ipc-0')], clientId: '' })
    presence.setEnabled(true)
    await new Promise((r) => setTimeout(r, 60))
    expect(discord.received).toHaveLength(0)
  })

  test('reconnects when Discord starts late, and again after Discord restarts', async () => {
    const dir = tempSocketDir()
    const socketPath = path.join(dir, 'discord-ipc-0')
    const presence = start({ paths: [socketPath] })
    await new Promise((r) => setTimeout(r, 50))
    expect(presence.connected()).toBe(false)

    const first = fakeDiscord(socketPath)
    await first.listening
    await until(() => first.activities().length === 1)

    await first.close()
    await until(() => !presence.connected())
    const second = fakeDiscord(socketPath)
    cleanups.push(second.close)
    await second.listening
    // a fresh connection has no activity, so the same one is sent again rather than deduped
    await until(() => second.activities().length === 1)
  })

  test('a refused handshake is logged once, not every retry', async () => {
    const dir = tempSocketDir()
    const discord = fakeDiscord(path.join(dir, 'discord-ipc-0'), { refuse: true })
    cleanups.push(discord.close)
    await discord.listening

    const lines: string[] = []
    const presence = start({ paths: [path.join(dir, 'discord-ipc-0')], log: (l: string) => lines.push(l) })
    await until(() => discord.received.filter((f) => f.op === 0).length >= 3)
    expect(presence.connected()).toBe(false)
    expect(lines).toEqual(['discord presence refused: discord closed: 4000 Invalid Client ID'])
  })
})

describe('rate limit', () => {
  test('coalesces a burst into one trailing update carrying the last state', async () => {
    const dir = tempSocketDir()
    const discord = fakeDiscord(path.join(dir, 'discord-ipc-0'))
    cleanups.push(discord.close)
    await discord.listening

    const presence = start({ paths: [path.join(dir, 'discord-ipc-0')], minGapMs: 80 })
    await until(() => discord.activities().length === 1)
    presence.setBusy(true)
    presence.setBusy(false)
    presence.setBusy(true)
    await new Promise((r) => setTimeout(r, 30))
    expect(discord.activities()).toHaveLength(1)
    await until(() => discord.activities().length === 2)
    expect(discord.activities()[1].args.activity.details).toBe('Agent at work')
  })
})
