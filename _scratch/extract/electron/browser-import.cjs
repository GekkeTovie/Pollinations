'use strict'
const path = require('node:path')
const fs = require('node:fs/promises')
const os = require('node:os')
const crypto = require('node:crypto')
const { promisify } = require('node:util')
const execFile = promisify(require('node:child_process').execFile)
const { readSecretServicePassword } = require('./secret-service.cjs')

// Executed by the same bundled Bun as the orchestrator; stdout stays inside
// this process and is never logged. No database is opened for writing.
const READ_COOKIES = `
const { Database } = await import('bun:sqlite');
const db = new Database(process.argv[1], { readonly: true });
try {
 const firefox = !!db.query("SELECT name FROM sqlite_master WHERE name='moz_cookies'").get();
 const rows = db.query('SELECT * FROM ' + (firefox ? 'moz_cookies' : 'cookies') + ' LIMIT 10001').all();
 if (rows.length > 10000) throw new Error('Cookie profile exceeds the 10000-cookie import limit.');
 let version = 0; if (!firefox) { try { version = Number(db.query("SELECT value FROM meta WHERE key='version'").get()?.value || 0); } catch {} }
 console.log(JSON.stringify({ firefox, version, rows: rows.map(r => ({ ...r, encrypted_value: r.encrypted_value ? Buffer.from(r.encrypted_value).toString('base64') : undefined })) }));
} finally { db.close(); }
`
async function discoverProfiles(
  home = os.homedir(),
  platform = process.platform,
  env = process.env,
  io = fs,
) {
  const result = []
  const denied = (error) => error?.code === 'EPERM' || error?.code === 'EACCES'
  const blockedKeys = new Set()
  const pushBlocked = (browser, kind, profileName = 'Default') => {
    const key = `${kind}\0${browser}\0${profileName}`
    if (blockedKeys.has(key)) return
    blockedKeys.add(key)
    result.push({
      label: browser,
      browser,
      profileName,
      kind,
      access: 'blocked',
    })
  }
  // Two roots can be one directory (a symlinked ~/.mozilla, say): list it once.
  const seen = new Set()
  const firstVisit = async (directory) => {
    const real = io.realpath
      ? await io.realpath(directory).catch(() => directory)
      : directory
    if (seen.has(real)) return false
    seen.add(real)
    return true
  }
  const exists = async (p) => {
    try {
      return (await io.stat(p)).isFile()
    } catch (error) {
      if (denied(error)) throw error
      return false
    }
  }
  const base =
    platform === 'darwin'
      ? path.join(home, 'Library/Application Support')
      : platform === 'win32'
        ? env.LOCALAPPDATA || path.join(home, 'AppData/Local')
        : env.XDG_CONFIG_HOME || path.join(home, '.config')
  const browsers =
    platform === 'darwin'
      ? [
          ['Chrome', 'Google/Chrome', 'Chrome'],
          ['Chromium', 'Chromium', 'Chromium'],
          ['Brave', 'BraveSoftware/Brave-Browser', 'Brave'],
          ['Edge', 'Microsoft Edge', 'Microsoft Edge'],
          ['Vivaldi', 'Vivaldi', 'Vivaldi'],
          ['Opera', 'com.operasoftware.Opera', 'Opera'],
          ['Arc', 'Arc/User Data', 'Arc'],
          ['Helium', 'net.imput.helium', 'Helium'],
        ]
      : platform === 'win32'
        ? [
            ['Chrome', 'Google/Chrome/User Data', 'Chrome'],
            ['Chromium', 'Chromium/User Data', 'Chromium'],
            ['Brave', 'BraveSoftware/Brave-Browser/User Data', 'Brave'],
            ['Edge', 'Microsoft/Edge/User Data', 'Microsoft Edge'],
            ['Vivaldi', 'Vivaldi/User Data', 'Vivaldi'],
            ['Helium', 'imput/Helium/User Data', 'Helium'],
          ]
        : [
            ['Chrome', 'google-chrome', 'chrome'],
            ['Chromium', 'chromium', 'chromium'],
            ['Brave', 'BraveSoftware/Brave-Browser', 'brave'],
            ['Edge', 'microsoft-edge', 'microsoft-edge'],
            ['Vivaldi', 'vivaldi', 'vivaldi'],
            ['Opera', 'opera', 'opera'],
            ['Helium', 'helium', 'helium'],
          ]
  // Ubuntu installs Chromium as a snap (CHROME_CONFIG_HOME=~/snap/chromium/common),
  // and a Flatpak's XDG config lives under ~/.var/app/<id>/config.
  const linuxExtraRoots = {
    Chrome: ['.var/app/com.google.Chrome/config/google-chrome'],
    Chromium: [
      'snap/chromium/common/chromium',
      '.var/app/org.chromium.Chromium/config/chromium',
    ],
  }
  const chromiumRoots = browsers.flatMap(([browser, folder, keyService]) => [
    [browser, path.join(base, folder), keyService],
    ...(platform === 'linux' ? linuxExtraRoots[browser] || [] : []).map(
      (extra) => [browser, path.join(home, extra), keyService],
    ),
  ])
  for (const [browser, root, keyService] of chromiumRoots) {
    let entries
    try {
      entries = await io.readdir(root, { withFileTypes: true })
    } catch (error) {
      if (denied(error)) pushBlocked(browser, 'chromium')
      continue
    }
    if (!(await firstVisit(root))) continue
    // Only display names are used. Never expose account email, encryption keys,
    // absolute paths or other Local State fields to the renderer.
    const metadata = await io
      .readFile(path.join(root, 'Local State'), 'utf8')
      .then((text) => JSON.parse(text).profile?.info_cache || {})
      .catch(() => ({}))
    const addProfile = async (profilePath, folderName) => {
      try {
        let file
        for (const suffix of ['Network/Cookies', 'Cookies']) {
          const candidate = path.join(profilePath, suffix)
          if (await exists(candidate)) {
            file = candidate
            break
          }
        }
        // A newly created Chrome profile can have extensions but no cookie DB.
        if (
          !file &&
          !(await exists(path.join(profilePath, 'Preferences'))) &&
          !(await io
            .stat(path.join(profilePath, 'Extensions'))
            .then((s) => s.isDirectory())
            .catch((error) => {
              if (denied(error)) throw error
              return false
            }))
        )
          return
        const name = metadata[folderName]?.name
        const displayName =
          typeof name === 'string'
            ? name
                .replace(/[\u0000-\u001f\u007f]/g, '')
                .trim()
                .slice(0, 100)
            : ''
        const profileName = displayName || folderName || 'Default'
        result.push({
          label: folderName ? `${browser} — ${profileName}` : browser,
          browser,
          profileName,
          profilePath,
          file,
          root,
          keyService,
          kind: 'chromium',
        })
      } catch (error) {
        if (denied(error))
          pushBlocked(browser, 'chromium', folderName || 'Default')
        else throw error
      }
    }
    // Opera can keep its cookies directly in the profile root.
    await addProfile(root, '')
    for (const entry of entries.sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true }),
    )) {
      if (
        !entry.isDirectory() ||
        !(entry.name === 'Default' || /^Profile \d+$/.test(entry.name))
      )
        continue
      await addProfile(path.join(root, entry.name), entry.name)
    }
  }
  const firefoxRoots =
    platform === 'darwin'
      ? [path.join(base, 'Firefox/Profiles')]
      : platform === 'win32'
        ? [
            path.join(
              env.APPDATA || path.join(home, 'AppData/Roaming'),
              'Mozilla/Firefox/Profiles',
            ),
          ]
        : [
            path.join(home, '.mozilla/firefox'),
            // Firefox 147+ creates new profiles here when ~/.mozilla is absent.
            path.join(base, 'mozilla/firefox'),
            // Ubuntu's default Firefox is a snap run with HOME=~/snap/firefox/common.
            path.join(home, 'snap/firefox/common/.mozilla/firefox'),
            // Flatpak persists ~/.mozilla here, or uses its own XDG config.
            path.join(home, '.var/app/org.mozilla.firefox/.mozilla/firefox'),
            path.join(
              home,
              '.var/app/org.mozilla.firefox/config/mozilla/firefox',
            ),
          ]
  for (const firefoxRoot of firefoxRoots) {
    const firefoxEntries = await io
      .readdir(firefoxRoot, { withFileTypes: true })
      .catch((error) => {
        if (denied(error)) pushBlocked('Firefox', 'firefox')
        return []
      })
    for (const entry of firefoxEntries) {
      const profilePath = path.join(firefoxRoot, entry.name)
      const file = path.join(profilePath, 'cookies.sqlite')
      try {
        if (
          entry.isDirectory() &&
          (await exists(file)) &&
          (await firstVisit(profilePath))
        )
          result.push({
            label: `Firefox — ${entry.name}`,
            browser: 'Firefox',
            profileName: entry.name,
            profilePath,
            file,
            kind: 'firefox',
          })
      } catch (error) {
        if (denied(error)) pushBlocked('Firefox', 'firefox', entry.name)
        else throw error
      }
    }
  }
  if (platform === 'darwin') {
    const file = path.join(
      home,
      'Library/Containers/com.apple.Safari/Data/Library/Cookies/Cookies.binarycookies',
    )
    // Check access only; discovery never reads cookie contents.
    const access = await io.access(file, 4).then(
      () => undefined,
      (error) => (denied(error) ? 'blocked' : 'missing'),
    )
    if (access !== 'missing')
      result.push({
        label: 'Safari',
        access,
        browser: 'Safari',
        profileName: 'Default',
        file,
        kind: 'safari',
      })
  }
  return result
}
function chromiumValue(row, version, key, platform = process.platform) {
  if (row.value) return row.value
  const encrypted = Buffer.from(row.encrypted_value || '', 'base64')
  if (encrypted.length === 0) return ''
  const prefix = encrypted.subarray(0, 3).toString()
  if (!['v10', 'v11'].includes(prefix))
    throw new Error('Unsupported app-bound cookie encryption.')
  if (platform === 'linux' && prefix === 'v10')
    key = crypto.pbkdf2Sync('peanuts', 'saltysalt', 1, 16, 'sha1')
  if (!key) throw new Error('Browser encryption key unavailable.')
  let clear
  if (platform === 'win32') {
    const cipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      encrypted.subarray(3, 15),
    )
    cipher.setAuthTag(encrypted.subarray(-16))
    clear = Buffer.concat([
      cipher.update(encrypted.subarray(15, -16)),
      cipher.final(),
    ])
  } else {
    const cipher = crypto.createDecipheriv(
      'aes-128-cbc',
      key,
      Buffer.alloc(16, 32),
    )
    clear = Buffer.concat([
      cipher.update(encrypted.subarray(3)),
      cipher.final(),
    ])
  }
  if (version >= 24) {
    const digest = crypto.createHash('sha256').update(row.host_key).digest()
    if (
      clear.length < 32 ||
      !crypto.timingSafeEqual(digest, clear.subarray(0, 32))
    )
      throw new Error('Cookie host digest does not match.')
    clear = clear.subarray(32)
  }
  return clear.toString('utf8')
}
function safariCookies(bytes) {
  if (bytes.subarray(0, 4).toString() !== 'cook')
    throw new Error('Invalid Safari cookie file.')
  const pages = bytes.readUInt32BE(4)
  if (pages > 10000 || 8 + pages * 4 > bytes.length)
    throw new Error('Invalid Safari page count.')
  const result = []
  let offset = 8 + pages * 4
  for (let i = 0; i < pages; i++) {
    const size = bytes.readUInt32BE(8 + i * 4)
    const page = bytes.subarray(offset, offset + size)
    offset += size
    if (page.length !== size || size < 8)
      throw new Error('Truncated Safari page.')
    const count = page.readUInt32LE(4)
    if (count + result.length > 10000 || 8 + count * 4 > size)
      throw new Error('Invalid Safari cookie count.')
    for (let n = 0; n < count; n++) {
      const start = page.readUInt32LE(8 + n * 4)
      if (start + 56 > page.length)
        throw new Error('Invalid Safari cookie offset.')
      const cookie = page.subarray(start, start + page.readUInt32LE(start))
      const str = (pos) => {
        const at = cookie.readUInt32LE(pos)
        const end = cookie.indexOf(0, at)
        if (at < 48 || end < at) throw new Error('Invalid Safari string.')
        return cookie.subarray(at, end).toString()
      }
      const flags = cookie.readUInt32LE(8)
      result.push({
        domain: str(16),
        name: str(20),
        path: str(24),
        value: str(28),
        secure: !!(flags & 1),
        httpOnly: !!(flags & 4),
        ...(cookie.readDoubleLE(40) > 0
          ? { expirationDate: cookie.readDoubleLE(40) + 978307200 }
          : {}),
      })
    }
  }
  return result
}
// These OS APIs can ask the user to unlock the source browser's key. Call only
// after an explicit import, and only when a supported cookie actually needs it.
async function readChromiumKey(
  profile,
  platform,
  run = execFile,
  readSecret = readSecretServicePassword,
) {
  if (platform === 'darwin') {
    const { stdout } = await run(
      'security',
      [
        'find-generic-password',
        '-w',
        '-s',
        `${profile.keyService} Safe Storage`,
      ],
      { timeout: 30000 },
    )
    return crypto.pbkdf2Sync(
      stdout.replace(/\r?\n$/, ''),
      'saltysalt',
      1003,
      16,
      'sha1',
    )
  }
  if (platform === 'win32') {
    const state = JSON.parse(
      await fs.readFile(path.join(profile.root, 'Local State'), 'utf8'),
    )
    const wrapped = Buffer.from(state.os_crypt?.encrypted_key || '', 'base64')
    if (wrapped.subarray(0, 5).toString() !== 'DPAPI' || wrapped.length <= 5)
      throw new Error('No supported Windows browser key.')
    // This handles the user's legacy DPAPI key only. Never request elevation,
    // unwrap app-bound keys, or change the source browser's security settings.
    const encoded = wrapped.subarray(5).toString('base64')
    const script = `[System.Reflection.Assembly]::LoadWithPartialName('System.Security') | Out-Null; [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String('${encoded}'),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser))`
    const { stdout } = await run(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      {
        timeout: 15000,
        windowsHide: true,
      },
    )
    const key = Buffer.from(stdout.trim(), 'base64')
    if (key.length !== 32) throw new Error('Invalid Windows browser key.')
    return key
  }
  let password
  try {
    const { stdout } = await run(
      'secret-tool',
      ['lookup', 'application', profile.keyService],
      { timeout: 30000 },
    )
    password = Buffer.from(stdout.replace(/\r?\n$/, ''))
  } catch (error) {
    // Stock Ubuntu does not install libsecret-tools: ask the Secret Service
    // over D-Bus instead. Any other failure (a dismissed prompt, no stored key)
    // is final, so the OS never asks twice.
    if (error?.code !== 'ENOENT') throw error
    password = await readSecret(profile.keyService)
  }
  try {
    if (!password.length) throw new Error('Browser key unavailable.')
    return crypto.pbkdf2Sync(password, 'saltysalt', 1, 16, 'sha1')
  } finally {
    password.fill(0)
  }
}
function encryptedPrefix(row) {
  return Buffer.from(row.encrypted_value || '', 'base64')
    .subarray(0, 3)
    .toString()
}
function chromiumExpiry(row) {
  // Session cookies may retain a nonzero database expiry. Preserve the browser's
  // session flag so an import does not accidentally make those cookies durable.
  return row.has_expires !== 0 &&
    row.is_persistent !== 0 &&
    Number(row.expires_utc) > 0
    ? Number(row.expires_utc) / 1000000 - 11644473600
    : undefined
}
function unavailable(message) {
  // Only hardcoded, non-sensitive messages may carry this IPC-safe marker.
  return Object.assign(new Error(message), {
    code: 'BROWSER_IMPORT_UNAVAILABLE',
  })
}
async function importProfile({
  profile,
  bun,
  browserSession,
  platform = process.platform,
  readKey = readChromiumKey,
  now = Date.now() / 1000,
  assertCurrent = () => {},
}) {
  if (profile.access === 'blocked')
    throw Object.assign(
      unavailable(
        'Allow Freebuff to read this browser’s data, then try again.',
      ),
      { accessBlocked: true },
    )
  if (!profile.file)
    throw unavailable('This profile has no saved cookies to import.')
  const skippedReasons = {
    appBound: 0,
    encrypted: 0,
    partitioned: 0,
    expired: 0,
    invalid: 0,
    failed: 0,
  }
  const warnings = []
  let cookies
  if (profile.kind === 'safari') {
    try {
      cookies = safariCookies(await fs.readFile(profile.file))
    } catch (error) {
      const accessBlocked = error.code === 'EPERM' || error.code === 'EACCES'
      throw Object.assign(
        unavailable(
          accessBlocked
            ? 'Allow Freebuff Full Disk Access in System Settings to import Safari cookies.'
            : 'Safari cookies could not be read. Close Safari and try again.',
        ),
        { accessBlocked },
      )
    }
  } else {
    try {
      const file = await fs.open(profile.file, 'r')
      await file.close()
    } catch (error) {
      if (error.code === 'EPERM' || error.code === 'EACCES')
        throw Object.assign(
          unavailable(
            'Allow Freebuff to read this browser’s data, then try again.',
          ),
          { accessBlocked: true },
        )
    }
    let data
    try {
      const { stdout } = await execFile(
        bun,
        ['-e', READ_COOKIES, profile.file],
        {
          maxBuffer: 20 * 1024 * 1024,
          timeout: 15000,
          windowsHide: true,
        },
      )
      data = JSON.parse(stdout)
    } catch (error) {
      // Child-process errors include the command, paths and captured output.
      // Never forward those fields across IPC or into an agent transcript.
      if (String(error.stderr || '').includes('10000-cookie import limit'))
        throw unavailable(
          'This profile exceeds the 10,000-cookie import limit. Import a smaller cookie export instead.',
        )
      throw unavailable(
        'The browser cookies could not be read. Close the source browser and try again.',
      )
    }
    if (data.firefox) {
      cookies = []
      for (const row of data.rows) {
        if (row.originAttributes) {
          skippedReasons.partitioned++
          continue
        }
        cookies.push({
          domain: row.host,
          name: row.name,
          value: row.value,
          path: row.path,
          secure: !!row.isSecure,
          httpOnly: !!row.isHttpOnly,
          expirationDate: row.expiry,
          sameSite:
            { 0: 'no_restriction', 1: 'lax', 2: 'strict' }[row.sameSite] ||
            'unspecified',
        })
      }
    } else {
      const rows = []
      for (const row of data.rows) {
        if (row.top_frame_site_key) {
          skippedReasons.partitioned++
          continue
        }
        const expiry = chromiumExpiry(row)
        if (expiry !== undefined && expiry <= now) {
          skippedReasons.expired++
          continue
        }
        if (
          !row.value &&
          row.encrypted_value &&
          !['v10', 'v11'].includes(encryptedPrefix(row))
        ) {
          skippedReasons[
            encryptedPrefix(row) === 'v20' ? 'appBound' : 'encrypted'
          ]++
          continue
        }
        rows.push(row)
      }
      let key
      const needsKey = rows.some(
        (row) =>
          !row.value &&
          row.encrypted_value &&
          (platform !== 'linux' || encryptedPrefix(row) === 'v11'),
      )
      if (needsKey) {
        try {
          key = await readKey(profile, platform)
        } catch {
          /* Import supported plaintext / legacy cookies without leaking OS errors. */
        }
      }
      cookies = []
      try {
        for (const row of rows) {
          let value
          try {
            value = chromiumValue(row, data.version, key, platform)
          } catch {
            skippedReasons.encrypted++
            continue
          }
          cookies.push({
            domain: row.host_key,
            name: row.name,
            value,
            path: row.path,
            sameSite:
              { 0: 'no_restriction', 1: 'lax', 2: 'strict' }[row.samesite] ||
              'unspecified',
            secure: !!row.is_secure,
            httpOnly: !!row.is_httponly,
            expirationDate: chromiumExpiry(row),
          })
        }
      } finally {
        if (Buffer.isBuffer(key)) key.fill(0)
      }
    }
  }
  const { parseCookies } = require('./browser-cookies.cjs')
  let imported = 0
  for (const raw of cookies) {
    let cookie
    try {
      ;[cookie] = parseCookies(JSON.stringify([raw]))
    } catch {
      skippedReasons.invalid++
      continue
    }
    if (!cookie) {
      skippedReasons.invalid++
      continue
    }
    if (cookie.expirationDate !== undefined && cookie.expirationDate <= now) {
      skippedReasons.expired++
      continue
    }
    assertCurrent()
    try {
      await browserSession.cookies.set(cookie)
      imported++
    } catch {
      skippedReasons.failed++
    }
  }
  assertCurrent()
  if (imported && browserSession.cookies.flushStore) {
    try {
      await browserSession.cookies.flushStore()
    } catch {
      warnings.push(
        'Cookies were imported, but could not yet be saved to disk. Keep Freebuff open and try again.',
      )
    }
  }
  if (skippedReasons.appBound)
    warnings.push(
      'Chrome protects some Windows cookies with app-bound encryption. Sign in to those sites in Freebuff.',
    )
  if (skippedReasons.encrypted)
    warnings.push(
      'Some encrypted cookies could not be unlocked. Allow access to the browser’s key when your operating system asks, or sign in again.',
    )
  if (skippedReasons.partitioned)
    warnings.push(
      'Partitioned cookies and Firefox container sessions cannot be transferred.',
    )
  if (skippedReasons.invalid || skippedReasons.failed)
    warnings.push(
      'Some cookies are incompatible with the Freebuff browser and were skipped.',
    )
  if (!imported && !Object.values(skippedReasons).some(Boolean))
    warnings.push('This profile has no saved cookies to import.')
  return {
    imported,
    skipped: Object.values(skippedReasons).reduce(
      (sum, count) => sum + count,
      0,
    ),
    skippedReasons,
    warnings,
  }
}
module.exports = {
  discoverProfiles,
  chromiumValue,
  safariCookies,
  importProfile,
  readChromiumKey,
}
