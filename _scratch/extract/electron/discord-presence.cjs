/**
 * Discord Rich Presence: "Playing Freebuff" on the user's Discord profile.
 *
 * Discord detects games by process name against a list it maintains, and an app cannot put
 * itself on that list. What an app CAN do is talk to the local Discord client over its IPC
 * socket (`discord-ipc-N`) and set the activity itself, under a Discord application whose
 * NAME is what appears after "Playing". That protocol is small enough to speak directly —
 * an 8-byte header (opcode, length; little-endian u32s) and a JSON body — so there is no
 * library here: the npm clients pull in a REST client and a websocket stack for a feature
 * that needs neither, and anything the packaged main process requires has to be bundled
 * separately (electron-builder excludes node_modules).
 *
 * What it shows is deliberately generic — the app name, whether an agent is working, and
 * for how long. Never a project, repo, file or prompt: a Discord status is visible to
 * everyone who shares a server with the user.
 *
 * Closing the socket is how the activity is cleared: Discord drops an app's presence when
 * its connection goes away, so turning the feature off, quitting, and crashing all clear it
 * without a message of their own.
 */

// The "Freebuff" Discord application (discord.com/developers), whose name reads after "Playing".
// An application id is public — Discord prints it in every invite — so it lives in source; its
// public key and any secret are for bots and OAuth, which Rich Presence uses neither of. Empty
// would turn the feature off: no connection attempted, and the menu item hidden.
const FREEBUFF_DISCORD_CLIENT_ID = '1550689624509128784'

const OP_HANDSHAKE = 0
const OP_FRAME = 1
const OP_CLOSE = 2
const OP_PING = 3
const OP_PONG = 4

// Discord accepts ~5 activity updates per 20s and silently drops the rest, and an agent can
// start and finish turns faster than that. Updates are coalesced to one per window, the last
// state winning.
const MIN_UPDATE_GAP_MS = 15 * 1000
// Discord not running is the normal case, and a probe is a handful of failed socket opens.
const RETRY_MS = 30 * 1000
const HANDSHAKE_TIMEOUT_MS = 5 * 1000

function encodeFrame(op, payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8')
  const header = Buffer.alloc(8)
  header.writeUInt32LE(op, 0)
  header.writeUInt32LE(body.length, 4)
  return Buffer.concat([header, body])
}

/** Accumulates socket chunks and returns every complete frame; a frame may span chunks. */
function createFrameDecoder() {
  let pending = Buffer.alloc(0)
  return (chunk) => {
    pending = pending.length ? Buffer.concat([pending, chunk]) : chunk
    const frames = []
    while (pending.length >= 8) {
      const op = pending.readUInt32LE(0)
      const length = pending.readUInt32LE(4)
      if (pending.length < 8 + length) break
      const raw = pending.subarray(8, 8 + length).toString('utf8')
      pending = pending.subarray(8 + length)
      let data = null
      try {
        data = JSON.parse(raw)
      } catch {}
      frames.push({ op, data })
    }
    return frames
  }
}

/**
 * Every socket a Discord client may be listening on, in the order to try them. Discord takes
 * the first free `discord-ipc-N` of 0..9 (a second client — Canary, PTB — takes the next).
 * On Linux, Flatpak and Snap builds put the socket under their own runtime directories, and
 * a missing one of those is the usual reason presence "just doesn't show" there.
 */
function discordIpcPaths(platform, env) {
  const slots = Array.from({ length: 10 }, (_, i) => `discord-ipc-${i}`)
  if (platform === 'win32') return slots.map((slot) => `\\\\?\\pipe\\${slot}`)
  const roots = [env.XDG_RUNTIME_DIR, env.TMPDIR, env.TMP, env.TEMP, '/tmp']
    .filter(Boolean)
    .map((dir) => dir.replace(/\/+$/, ''))
  const subdirs = ['', '/app/com.discordapp.Discord', '/snap.discord', '/.flatpak/com.discordapp.Discord/xdg-run']
  const paths = []
  for (const root of new Set(roots)) {
    for (const sub of subdirs) {
      for (const slot of slots) paths.push(`${root}${sub}/${slot}`)
    }
  }
  return paths
}

/**
 * Opens one socket and completes the handshake. Resolves to a connection, or rejects — with
 * `fatal: true` when Discord answered and refused (a bad client id), which no retry fixes.
 */
function handshake({ path, clientId, connect, timeoutMs = HANDSHAKE_TIMEOUT_MS }) {
  return new Promise((resolve, reject) => {
    const socket = connect(path)
    const decode = createFrameDecoder()
    let ready = false
    let closeHandler = () => {}
    const fail = (error) => {
      clearTimeout(timer)
      socket.destroy()
      reject(error)
    }
    const timer = setTimeout(() => fail(new Error('handshake timed out')), timeoutMs)

    socket.on('connect', () => {
      socket.write(encodeFrame(OP_HANDSHAKE, { v: 1, client_id: clientId }))
    })
    socket.on('data', (chunk) => {
      for (const { op, data } of decode(chunk)) {
        if (op === OP_PING) socket.write(encodeFrame(OP_PONG, data))
        else if (op === OP_CLOSE) {
          const error = new Error(`discord closed: ${data?.code} ${data?.message ?? ''}`.trim())
          if (!ready) {
            error.fatal = true
            fail(error)
          } else socket.destroy()
        } else if (op === OP_FRAME && !ready && data?.evt === 'READY') {
          ready = true
          clearTimeout(timer)
          resolve({
            send: (payload) => {
              if (!socket.destroyed) socket.write(encodeFrame(OP_FRAME, payload))
            },
            close: () => socket.destroy(),
            onClose: (handler) => {
              closeHandler = handler
            },
          })
        }
        // a rejected SET_ACTIVITY answers with evt 'ERROR' and leaves the connection usable
      }
    })
    socket.on('error', (error) => {
      if (!ready) fail(error)
    })
    socket.on('close', () => {
      if (!ready) fail(new Error('closed before ready'))
      else closeHandler()
    })
  })
}

/** The activity for a state. Pure, so what appears on someone's profile is testable as data. */
function activityFor({ busy, startedAt }) {
  return {
    details: busy ? 'Agent at work' : 'Coding with Freebuff',
    timestamps: { start: Math.floor(startedAt / 1000) },
    assets: { large_image: 'freebuff', large_text: 'Freebuff' },
    buttons: [{ label: 'Get Freebuff', url: 'https://freebuff.com' }],
  }
}

/**
 * Keeps one connection to Discord while enabled, reconnecting when Discord starts or
 * restarts, and mirrors the app's busy state into the activity.
 */
function createDiscordPresence({
  clientId,
  pid = process.pid,
  paths,
  connect,
  enabled = true,
  startedAt = Date.now(),
  now = Date.now,
  timers = { setTimeout, clearTimeout },
  retryMs = RETRY_MS,
  minGapMs = MIN_UPDATE_GAP_MS,
  log = () => {},
}) {
  let on = enabled && !!clientId
  let busy = false
  let conn = null
  let connecting = false
  let retryTimer = null
  let flushTimer = null
  let lastSentAt = -Infinity
  let sentKey = null
  let nonce = 0
  let stopped = false
  let reportedFatal = false

  const flush = () => {
    flushTimer = null
    if (!conn) return
    const activity = activityFor({ busy, startedAt })
    const key = JSON.stringify(activity)
    if (key === sentKey) return
    conn.send({ cmd: 'SET_ACTIVITY', args: { pid, activity }, nonce: String(++nonce) })
    sentKey = key
    lastSentAt = now()
  }

  const scheduleFlush = () => {
    if (!conn || flushTimer) return
    const wait = Math.max(0, lastSentAt + minGapMs - now())
    if (wait === 0) flush()
    else flushTimer = timers.setTimeout(flush, wait)
  }

  const scheduleRetry = () => {
    if (!on || stopped || retryTimer) return
    retryTimer = timers.setTimeout(() => {
      retryTimer = null
      void attempt()
    }, retryMs)
  }

  const attempt = async () => {
    if (!on || stopped || conn || connecting) return
    connecting = true
    try {
      for (const path of paths) {
        try {
          const next = await handshake({ path, clientId, connect })
          if (!on || stopped) {
            next.close()
            return
          }
          conn = next
          sentKey = null
          next.onClose(() => {
            if (conn !== next) return
            conn = null
            if (flushTimer) timers.clearTimeout(flushTimer)
            flushTimer = null
            scheduleRetry()
          })
          log('discord presence connected')
          scheduleFlush()
          return
        } catch (error) {
          if (error && error.fatal) {
            // Discord is there and refuses this application — keep probing at the same slow
            // cadence (the id could be fixed by an update) but say so only once
            if (!reportedFatal) log(`discord presence refused: ${error.message}`)
            reportedFatal = true
            break
          }
        }
      }
      scheduleRetry()
    } finally {
      connecting = false
    }
  }

  const disconnect = () => {
    if (retryTimer) timers.clearTimeout(retryTimer)
    if (flushTimer) timers.clearTimeout(flushTimer)
    retryTimer = null
    flushTimer = null
    const current = conn
    conn = null
    current?.close()
  }

  if (on) void attempt()

  return {
    setEnabled(value) {
      const next = !!value && !!clientId
      if (next === on) return
      on = next
      if (on) void attempt()
      else disconnect()
    },
    setBusy(value) {
      busy = !!value
      scheduleFlush()
    },
    stop() {
      stopped = true
      disconnect()
    },
    /** for tests */
    connected: () => conn !== null,
  }
}

module.exports = {
  FREEBUFF_DISCORD_CLIENT_ID,
  activityFor,
  createDiscordPresence,
  createFrameDecoder,
  discordIpcPaths,
  encodeFrame,
  handshake,
}
