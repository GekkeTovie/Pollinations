'use strict'

// The installer transfers an opaque, signed analytics receipt. It is never an identity or an
// authentication capability. The web endpoint verifies its signature; this process only checks
// syntax before keeping it beside the profile and retrying a first-launch report while offline.
// A short-code download (`Freebuff-Setup-k7m2qx.exe`) transfers only its code: the first report
// sends the code and freebuff.com answers with the receipt it stands for, kept from then on.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { realStatePath } = require('./desktop-profile.cjs')

const UUID =
  '[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}'
const UUID_PATTERN = new RegExp(`^${UUID}$`)
const RECEIPT_PATTERN = new RegExp(
  `^v1\\.(${UUID})\\.([0-9a-z]{6,10})\\.(mac-arm64|mac-intel|windows|windows-arm64|windows-baseline|linux|linux-arm64|linux-appimage|linux-arm64-appimage)\\.([A-Za-z0-9_-]{43})$`,
)
// common/util/desktop-acquisition-receipt.ts DESKTOP_INSTALLER_CODE_ALPHABET, six long.
const CODE_PATTERN = /^[a-km-np-z2-9]{6}$/
const CODE_NAME =
  /^Freebuff-(?:Setup-|Installer-)?([a-km-np-z2-9]{6})(?: \([0-9]{1,9}\))?\.AppImage$/
const EXPECTED_PLATFORM = {
  darwin: /^mac-/,
  win32: /^windows(?:-|$)/,
  linux: /^linux(?:-|$)/,
}
const RETRY_MS = 30_000
const REQUEST_TIMEOUT_MS = 4_000
const MAX_FILE_BYTES = 4_096

// Deliberately self-contained: Electron's packaged CJS cannot import a workspace TS file. The
// test fixtures pin this parser to common/util/desktop-acquisition-receipt.ts.
function parseReceipt(value) {
  if (typeof value !== 'string' || value.length > 180) return null
  const match = RECEIPT_PATTERN.exec(value)
  if (!match || match[0] !== value) return null
  const issuedAt = parseInt(match[2], 36)
  if (
    !Number.isSafeInteger(issuedAt) ||
    issuedAt <= 0 ||
    issuedAt.toString(36) !== match[2]
  )
    return null
  return {
    acquisition_id: match[1],
    issued_at: issuedAt,
    platform: match[3],
    token: value,
  }
}

function receiptFromFilename(filename) {
  if (typeof filename !== 'string') return null
  const name = filename.split(/[\\/]/).pop() ?? ''
  const marker = name.lastIndexOf('--fb_')
  if (marker < 0) return null
  // An AppImage is the only executable artifact read here. Other platforms' installers write a
  // dedicated receipt file, so there is no search through Downloads, browser history or xattrs.
  const token = name
    .slice(marker + 5)
    .replace(/(?: \([0-9]+\))?\.(?:exe|app|zip|AppImage|deb)$/, '')
  return parseReceipt(token)
}

function isCode(value) {
  return typeof value === 'string' && CODE_PATTERN.test(value)
}

/** The short code in an AppImage's own name; the other installers write it to the receipt file. */
function codeFromFilename(filename) {
  if (typeof filename !== 'string') return null
  return CODE_NAME.exec(filename.split(/[\\/]/).pop() ?? '')?.[1] ?? null
}

function acquisitionFile(statePath) {
  return path.join(path.dirname(statePath), 'desktop-acquisition.json')
}

function installerReceiptFile({ platform, env, home }) {
  if (platform === 'win32')
    return env.LOCALAPPDATA
      ? path.join(env.LOCALAPPDATA, 'Freebuff', 'install-receipt.txt')
      : null
  if (platform === 'darwin')
    return path.join(
      home,
      'Library',
      'Application Support',
      'Freebuff',
      'install-receipt.txt',
    )
  if (platform === 'linux') return '/var/lib/freebuff/install-receipt.txt'
  return null
}

function readSmallFile(file, fsImpl) {
  if (!file) return null
  if (fsImpl.statSync(file).size > MAX_FILE_BYTES) return null
  return fsImpl.readFileSync(file, 'utf8')
}

function readRecord(file, fsImpl) {
  const text = readSmallFile(file, fsImpl)
  if (!text) return null
  const value = JSON.parse(text)
  // A code-only record is one whose receipt has not come back from freebuff.com yet.
  const source =
    value?.receipt === undefined
      ? isCode(value?.code)
      : parseReceipt(value.receipt)
  if (
    !source ||
    value.version !== 1 ||
    !UUID_PATTERN.test(value.event_id) ||
    typeof value.launched_at !== 'string' ||
    !Number.isFinite(Date.parse(value.launched_at)) ||
    typeof value.acknowledged !== 'boolean'
  )
    return null
  return value
}

function writeRecord(file, value, fsImpl, createOnly = false) {
  fsImpl.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  const temporary = `${file}.${randomUUID()}.tmp`
  try {
    const fd = fsImpl.openSync(temporary, 'wx', 0o600)
    try {
      fsImpl.writeFileSync(fd, JSON.stringify(value))
      fsImpl.fsyncSync(fd)
    } finally {
      fsImpl.closeSync(fd)
    }
    // Publish only a complete, flushed record. linkSync is an exclusive create: a competing
    // first launch cannot overwrite the winner, and a crash before publication leaves no broken
    // attribution file to mistake for an established receipt. Ack updates replace atomically.
    if (createOnly) fsImpl.linkSync(temporary, file)
    else fsImpl.renameSync(temporary, file)
  } finally {
    try {
      fsImpl.rmSync(temporary, { force: true })
    } catch {}
  }
}

function createDesktopAcquisition({
  isPackaged,
  statePath,
  fetchImpl,
  platform = process.platform,
  env = process.env,
  home = os.homedir(),
  fsImpl = fs,
  now = () => new Date(),
  uuid = randomUUID,
  retryMs = RETRY_MS,
  // Matches the other shell telemetry: the endpoint validates the receipt, no bearer is used.
  host = 'https://freebuff.com',
}) {
  const enabled = isPackaged && statePath === realStatePath(home)
  const file = acquisitionFile(statePath)
  let started = false
  let timer = null
  let inFlight = null
  let record = null

  function stopRetry() {
    if (timer) clearInterval(timer)
    timer = null
  }

  async function report() {
    if (!record || record.acknowledged) return true
    if (inFlight) return inFlight
    inFlight = (async () => {
      // Yield once so even a fetch implementation that throws synchronously cannot clear the
      // in-flight slot before this promise has been assigned to it.
      await Promise.resolve()
      try {
        const pending = record
        const response = await fetchImpl(
          `${host}/api/desktop/acquisition/launch`,
          {
            method: 'POST',
            credentials: 'omit',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              ...(pending.receipt
                ? { receipt: pending.receipt }
                : { code: pending.code }),
              event_id: pending.event_id,
              launched_at: pending.launched_at,
            }),
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          },
        )
        if (!pending.receipt) {
          // Keep the receipt the code stood for even when capture itself must be retried.
          const receipt = parseReceipt(
            (await response.json().catch(() => null))?.receipt,
          )
          if (receipt && EXPECTED_PLATFORM[platform]?.test(receipt.platform)) {
            const { code: _code, ...rest } = pending
            const resolved = { ...rest, receipt: receipt.token }
            writeRecord(file, resolved, fsImpl)
            record = resolved
          }
        }
        if (!response.ok) {
          if ([400, 401, 403, 410].includes(response.status)) stopRetry()
          return false
        }
        // Only the server's acknowledgement advances the queue. Replays after a disk error use
        // the same event id and timestamp, so ingest deduplicates them rather than inventing runs.
        // Accepted, but no receipt this install can use: nothing a retry would change.
        if (!record.receipt) {
          stopRetry()
          return false
        }
        const acknowledged = { ...record, acknowledged: true }
        writeRecord(file, acknowledged, fsImpl)
        record = acknowledged
        stopRetry()
        return true
      } catch {
        return false
      } finally {
        inFlight = null
      }
    })()
    return inFlight
  }

  return {
    started() {
      if (started || !enabled) return
      started = true
      try {
        if (fsImpl.existsSync(file)) {
          // A damaged or unreadable receipt is preserved. Never silently substitute a new
          // download for an established install because reading its state happened to fail.
          record = readRecord(file, fsImpl)
        } else if (!fsImpl.existsSync(statePath)) {
          const source = installerReceiptFile({ platform, env, home })
          let receipt = null
          let code = null
          // The currently launched AppImage owns its attribution. A leftover Debian receipt
          // belongs to a different install and must not fill in a renamed/unattributed AppImage.
          if (platform === 'linux' && env.APPIMAGE) {
            receipt = receiptFromFilename(env.APPIMAGE)
            if (!receipt) code = codeFromFilename(env.APPIMAGE)
          } else {
            try {
              const text = readSmallFile(source, fsImpl)?.trim()
              receipt = parseReceipt(text)
              if (!receipt && isCode(text)) code = text
            } catch {}
          }
          // A code's platform is checked when its receipt comes back.
          if (receipt && !EXPECTED_PLATFORM[platform]?.test(receipt.platform))
            receipt = null
          if (!receipt && !code) return
          record = {
            version: 1,
            ...(receipt ? { receipt: receipt.token } : { code }),
            event_id: uuid(),
            launched_at: now().toISOString(),
            acknowledged: false,
          }
          writeRecord(file, record, fsImpl, true)
        }
      } catch {
        record = null
      }
      if (!record || record.acknowledged) return
      timer = setInterval(() => {
        void report()
      }, retryMs)
      timer.unref?.()
      void report()
    },
    // The caller never awaits network while creating the window. A short code is the one
    // exception before spawning Bun, which reads the acquisition id once: a bounded wait for the
    // first report to bring the receipt back. Offline, Bun starts without it as before.
    async ready(timeoutMs = 3_000) {
      if (!record || record.receipt || record.acknowledged) return
      let timeout
      await Promise.race([
        report(),
        new Promise((resolve) => {
          timeout = setTimeout(resolve, timeoutMs)
        }),
      ])
      clearTimeout(timeout)
    },
    flush: report,
    dispose: stopRetry,
  }
}

module.exports = {
  acquisitionFile,
  codeFromFilename,
  createDesktopAcquisition,
  installerReceiptFile,
  parseReceipt,
  receiptFromFilename,
}
