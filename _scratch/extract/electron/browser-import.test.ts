import { afterEach, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, sep } from 'node:path'
import { createCipheriv, createHash, pbkdf2Sync } from 'node:crypto'
const {
  chromiumValue,
  discoverProfiles,
  importProfile,
  readChromiumKey,
  safariCookies,
} = require('./browser-import.cjs')
const dirs: string[] = []
afterEach(() =>
  dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })),
)
test('Chromium CBC import verifies the encrypted host digest', () => {
  const key = pbkdf2Sync('fixture', 'saltysalt', 1003, 16, 'sha1')
  const cipher = createCipheriv('aes-128-cbc', key, Buffer.alloc(16, 32))
  const plain = Buffer.concat([
    createHash('sha256').update('.example.org').digest(),
    Buffer.from('cookie-value'),
  ])
  const encrypted_value = Buffer.concat([
    Buffer.from('v10'),
    cipher.update(plain),
    cipher.final(),
  ]).toString('base64')
  expect(
    chromiumValue(
      { host_key: '.example.org', encrypted_value },
      24,
      key,
      'darwin',
    ),
  ).toBe('cookie-value')
  expect(() =>
    chromiumValue(
      { host_key: '.wrong.org', encrypted_value },
      24,
      key,
      'darwin',
    ),
  ).toThrow('host digest')
})
test('Firefox import reads a synthetic database without modifying it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'browser-import-'))
  dirs.push(dir)
  const file = join(dir, 'cookies.sqlite')
  const db = new Database(file)
  db.exec(
    'CREATE TABLE moz_cookies (host TEXT, name TEXT, value TEXT, path TEXT, isSecure INTEGER, isHttpOnly INTEGER, expiry INTEGER, originAttributes TEXT, sameSite INTEGER)',
  )
  db.query('INSERT INTO moz_cookies VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    '.example.org',
    'session',
    'fixture',
    '/',
    1,
    1,
    2000000000,
    '',
    2,
  )
  db.query('INSERT INTO moz_cookies VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    '.example.org',
    'partitioned',
    'fixture',
    '/',
    1,
    1,
    2000000000,
    '^userContextId=1',
    1,
  )
  db.close()
  const before = await Bun.file(file).arrayBuffer(),
    imported: unknown[] = []
  const result = await importProfile({
    profile: { kind: 'firefox', file },
    bun: process.execPath,
    browserSession: {
      cookies: {
        set: async (cookie: unknown) => {
          imported.push(cookie)
        },
      },
    },
  })
  expect(result).toMatchObject({
    imported: 1,
    skipped: 1,
    skippedReasons: { partitioned: 1 },
  })
  expect(imported[0]).toMatchObject({
    name: 'session',
    sameSite: 'strict',
    httpOnly: true,
    secure: true,
  })
  expect(await Bun.file(file).arrayBuffer()).toEqual(before)
})
test('a revoked browser authority prevents every subsequent cookie write', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'browser-import-revoked-'))
  dirs.push(dir)
  const file = join(dir, 'cookies.sqlite')
  const db = new Database(file)
  db.exec('CREATE TABLE moz_cookies (host TEXT, name TEXT, value TEXT, path TEXT, isSecure INTEGER, isHttpOnly INTEGER, expiry INTEGER, originAttributes TEXT, sameSite INTEGER)')
  for (const name of ['first', 'second']) db.query('INSERT INTO moz_cookies VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run('.example.org', name, 'fixture', '/', 1, 1, 2000000000, '', 2)
  db.close()
  const imported: unknown[] = []
  let live = true
  await expect(importProfile({ profile: { kind: 'firefox', file }, bun: process.execPath,
    browserSession: { cookies: { set: async (cookie: unknown) => { imported.push(cookie); live = false } } },
    assertCurrent() { if (!live) throw new Error('Browser authority revoked') },
  })).rejects.toThrow('Browser authority revoked')
  expect(imported).toHaveLength(1)
})

test('Safari parser rejects incomplete or hostile offsets', () => {
  expect(() => safariCookies(Buffer.from('not cookies'))).toThrow()
  const bytes = Buffer.alloc(20)
  bytes.write('cook')
  bytes.writeUInt32BE(1, 4)
  bytes.writeUInt32BE(8, 8)
  bytes.writeUInt32LE(10000, 16)
  expect(() => safariCookies(bytes)).toThrow()
})

test('Linux legacy v10 uses its fixed key without a keyring', () => {
  const key = pbkdf2Sync('peanuts', 'saltysalt', 1, 16, 'sha1')
  const cipher = createCipheriv('aes-128-cbc', key, Buffer.alloc(16, 32))
  const encrypted_value = Buffer.concat([
    Buffer.from('v10'),
    cipher.update('fixture'),
    cipher.final(),
  ]).toString('base64')
  expect(
    chromiumValue(
      { host_key: '.example.org', encrypted_value },
      23,
      undefined,
      'linux',
    ),
  ).toBe('fixture')
})

function fixtureDir() {
  const dir = mkdtempSync(join(tmpdir(), 'browser-import-'))
  dirs.push(dir)
  return dir
}

function chromiumFixture(rows: Record<string, unknown>[], version = 24) {
  const root = fixtureDir()
  const file = join(root, 'Cookies')
  const db = new Database(file)
  db.exec(
    'CREATE TABLE meta (key TEXT, value INTEGER); CREATE TABLE cookies (host_key TEXT, name TEXT, value TEXT, encrypted_value BLOB, path TEXT, is_secure INTEGER, is_httponly INTEGER, expires_utc INTEGER, top_frame_site_key TEXT, samesite INTEGER, has_expires INTEGER, is_persistent INTEGER)',
  )
  db.query('INSERT INTO meta VALUES (?, ?)').run('version', version)
  for (const row of rows) {
    const data = {
      host_key: 'example.com',
      name: 'session',
      value: 'fixture',
      encrypted_value: Buffer.alloc(0),
      path: '/',
      is_secure: 1,
      is_httponly: 1,
      expires_utc: 0,
      top_frame_site_key: '',
      samesite: 1,
      has_expires: 0,
      is_persistent: 0,
      ...row,
    }
    db.query(
      `INSERT INTO cookies VALUES (${Array(12).fill('?').join(', ')})`,
    ).run(...(Object.values(data) as any))
  }
  db.close()
  return { root, file, kind: 'chromium', keyService: 'Fixture' }
}

function destination() {
  const saved: Record<string, unknown>[] = []
  let flushed = 0
  return {
    saved,
    get flushed() {
      return flushed
    },
    session: {
      cookies: {
        set: async (cookie: Record<string, unknown>) => {
          saved.push(cookie)
        },
        flushStore: async () => {
          flushed++
        },
      },
    },
  }
}

test('Chrome discovery finds friendly profile names and extension-only profiles on Windows', async () => {
  const home = fixtureDir()
  const root = join(home, 'AppData/Local/Google/Chrome/User Data')
  mkdirSync(join(root, 'Default/Network'), { recursive: true })
  mkdirSync(join(root, 'Profile 2/Extensions'), { recursive: true })
  writeFileSync(join(root, 'Default/Network/Cookies'), '')
  writeFileSync(
    join(root, 'Local State'),
    JSON.stringify({
      profile: {
        info_cache: {
          Default: { name: 'Personal', user_name: 'never-return@example.org' },
          'Profile 2': { name: 'Work' },
        },
      },
    }),
  )
  const profiles = await discoverProfiles(home, 'win32', {})
  expect(profiles).toHaveLength(2)
  expect(profiles[0]).toMatchObject({
    browser: 'Chrome',
    profileName: 'Personal',
    label: 'Chrome — Personal',
    profilePath: join(root, 'Default'),
  })
  expect(profiles[1]).toMatchObject({
    browser: 'Chrome',
    profileName: 'Work',
    profilePath: join(root, 'Profile 2'),
  })
  expect(profiles[1].file).toBeUndefined()
  expect(JSON.stringify(profiles)).not.toContain('never-return')
})

test('Chromium import skips protected, partitioned and expired cookies without asking for a key', async () => {
  const profile = chromiumFixture([
    {},
    {
      name: 'app-bound',
      value: '',
      encrypted_value: Buffer.from('v20fixture'),
    },
    {
      name: 'partitioned',
      value: '',
      encrypted_value: Buffer.from('v10fixture'),
      top_frame_site_key: 'https://example.org',
    },
    {
      name: 'expired',
      value: '',
      encrypted_value: Buffer.from('v10fixture'),
      expires_utc: (11644473600 + 1) * 1000000,
      has_expires: 1,
      is_persistent: 1,
    },
    { name: 'invalid', host_key: 'example.com/@evil' },
  ])
  const target = destination()
  let keyReads = 0
  const before = await Bun.file(profile.file).arrayBuffer()
  const result = await importProfile({
    profile,
    bun: process.execPath,
    browserSession: target.session,
    platform: 'win32',
    readKey: async () => {
      keyReads++
      throw Error('must not run')
    },
  })
  expect(keyReads).toBe(0)
  expect(result).toMatchObject({
    imported: 1,
    skipped: 4,
    skippedReasons: { appBound: 1, partitioned: 1, expired: 1, invalid: 1 },
  })
  expect(result.warnings.join(' ')).toContain('app-bound encryption')
  expect(target.flushed).toBe(1)
  expect(target.saved[0]).toMatchObject({ name: 'session', sameSite: 'lax' })
  expect(target.saved[0].domain).toBeUndefined()
  expect(await Bun.file(profile.file).arrayBuffer()).toEqual(before)
})

test('a denied encryption key preserves plaintext cookies and never exposes the OS error', async () => {
  const profile = chromiumFixture([
    {},
    { value: '', encrypted_value: Buffer.from('v10fixture') },
  ])
  const target = destination()
  const result = await importProfile({
    profile,
    bun: process.execPath,
    browserSession: target.session,
    platform: 'darwin',
    readKey: async () => {
      throw Error('sensitive-keychain-error')
    },
  })
  expect(result).toMatchObject({
    imported: 1,
    skipped: 1,
    skippedReasons: { encrypted: 1 },
  })
  expect(JSON.stringify(result)).not.toContain('sensitive-keychain-error')
})

test('session-only Chromium cookies remain session-only even with a stored expiry', async () => {
  const profile = chromiumFixture([
    { expires_utc: 1, has_expires: 0, is_persistent: 0 },
  ])
  const target = destination()
  await importProfile({
    profile,
    bun: process.execPath,
    browserSession: target.session,
  })
  expect(target.saved).toHaveLength(1)
  expect(target.saved[0].expirationDate).toBeUndefined()
})

test('Windows legacy GCM cookies validate the host digest before importing', () => {
  const key = Buffer.alloc(32, 1)
  const cipher = createCipheriv('aes-256-gcm', key, Buffer.alloc(12, 2))
  const clear = Buffer.concat([
    createHash('sha256').update('.example.org').digest(),
    Buffer.from('fixture'),
  ])
  const encrypted_value = Buffer.concat([
    Buffer.from('v10'),
    Buffer.alloc(12, 2),
    cipher.update(clear),
    cipher.final(),
    cipher.getAuthTag(),
  ]).toString('base64')
  expect(
    chromiumValue(
      { host_key: '.example.org', encrypted_value },
      24,
      key,
      'win32',
    ),
  ).toBe('fixture')
  expect(() =>
    chromiumValue(
      { host_key: '.wrong.org', encrypted_value },
      24,
      key,
      'win32',
    ),
  ).toThrow('host digest')
})

test('SQLite failures expose no source path or subprocess details', async () => {
  const file = join(fixtureDir(), 'sensitive-profile-Cookies')
  writeFileSync(file, 'invalid database')
  const target = destination()
  await expect(
    importProfile({
      profile: { file, kind: 'chromium' },
      bun: process.execPath,
      browserSession: target.session,
    }),
  ).rejects.toThrow(
    'The browser cookies could not be read. Close the source browser and try again.',
  )
})

test('a profile without cookies exposes only a marked safe message', async () => {
  const result = importProfile({
    profile: { kind: 'chromium' },
    bun: process.execPath,
    browserSession: destination().session,
  })
  await expect(result).rejects.toMatchObject({
    code: 'BROWSER_IMPORT_UNAVAILABLE',
    message: 'This profile has no saved cookies to import.',
  })
})

test('Windows refuses a non-DPAPI key without running PowerShell', async () => {
  const root = fixtureDir()
  writeFileSync(
    join(root, 'Local State'),
    JSON.stringify({
      os_crypt: {
        encrypted_key: Buffer.from('APPBfixture').toString('base64'),
      },
    }),
  )
  let called = false
  await expect(
    readChromiumKey({ root }, 'win32', async () => {
      called = true
    }),
  ).rejects.toThrow('No supported Windows browser key')
  expect(called).toBe(false)
})

test('encrypted Chromium import verifies the host and clears its temporary key', async () => {
  const key = pbkdf2Sync('fixture', 'saltysalt', 1003, 16, 'sha1')
  const cipher = createCipheriv('aes-128-cbc', key, Buffer.alloc(16, 32))
  const encrypted_value = Buffer.concat([
    Buffer.from('v10'),
    cipher.update(
      Buffer.concat([
        createHash('sha256').update('example.com').digest(),
        Buffer.from('synthetic-session'),
      ]),
    ),
    cipher.final(),
  ])
  const profile = chromiumFixture([
    { value: '', encrypted_value },
    { host_key: 'wrong.example.com', value: '', encrypted_value },
  ])
  const target = destination()
  const result = await importProfile({
    profile,
    bun: process.execPath,
    browserSession: target.session,
    platform: 'darwin',
    readKey: async () => key,
  })
  expect(result).toMatchObject({
    imported: 1,
    skipped: 1,
    skippedReasons: { encrypted: 1 },
  })
  expect(target.saved[0]).toMatchObject({
    name: 'session',
    value: 'synthetic-session',
  })
  expect(key.equals(Buffer.alloc(16))).toBe(true)
  expect(JSON.stringify(result)).not.toContain('synthetic-session')
})

test('an entirely protected Windows profile returns an actionable partial result', async () => {
  const profile = chromiumFixture([
    { value: '', encrypted_value: Buffer.from('v20fixture') },
  ])
  const target = destination()
  const result = await importProfile({
    profile,
    bun: process.execPath,
    browserSession: target.session,
    platform: 'win32',
  })
  expect(result).toMatchObject({
    imported: 0,
    skipped: 1,
    skippedReasons: { appBound: 1 },
  })
  expect(result.warnings[0]).toContain('Sign in to those sites')
  expect(target.flushed).toBe(0)
})

test('discovery preserves browsers denied by OS privacy while omitting missing ones', async () => {
  const missing = () =>
    Promise.reject(Object.assign(new Error('missing'), { code: 'ENOENT' }))
  for (const [platform, suffix] of [
    ['darwin', 'Google/Chrome'],
    ['win32', 'Google/Chrome/User Data'],
    ['linux', 'google-chrome'],
  ]) {
    const profiles = await discoverProfiles(
      '/fixture',
      platform,
      {},
      {
        readdir: async (directory: string) => {
          if (directory.endsWith(suffix!))
            throw Object.assign(new Error('private path'), { code: 'EPERM' })
          return missing()
        },
        access: missing,
      },
    )
    expect(profiles).toEqual([
      {
        label: 'Chrome',
        browser: 'Chrome',
        profileName: 'Default',
        kind: 'chromium',
        access: 'blocked',
      },
    ])
  }
})

test('Safari access denial is discoverable without reading cookie contents', async () => {
  const profiles = await discoverProfiles(
    '/fixture',
    'darwin',
    {},
    {
      readdir: async () => [],
      readFile: async () => '{}',
      stat: async () => {
        throw Object.assign(new Error('missing'), { code: 'ENOENT' })
      },
      access: async () => {
        throw Object.assign(new Error('denied'), { code: 'EACCES' })
      },
    },
  )
  expect(profiles).toHaveLength(1)
  expect(profiles[0]).toMatchObject({ browser: 'Safari', access: 'blocked' })
})

function fakeLinuxFs(files: string[], links: Record<string, string> = {}) {
  const missing = () => Object.assign(new Error('missing'), { code: 'ENOENT' })
  const dirs = new Set<string>()
  for (const file of files)
    for (let d = dirname(file); d !== dirname(d); d = dirname(d)) dirs.add(d)
  const real = (p: string) => {
    for (const [from, to] of Object.entries(links))
      if (p === from || p.startsWith(from + sep))
        return to + p.slice(from.length)
    return p
  }
  const children = (directory: string) => {
    const names = new Set<string>()
    for (const p of [...dirs, ...files])
      if (dirname(p) === directory) names.add(basename(p))
    return [...names]
  }
  return {
    readdir: async (directory: string) => {
      const target = real(directory)
      if (!dirs.has(target)) throw missing()
      return children(target).map((name) => ({
        name,
        isDirectory: () => dirs.has(join(target, name)),
      }))
    },
    stat: async (p: string) => {
      const target = real(p)
      if (!dirs.has(target) && !files.includes(target)) throw missing()
      return {
        isFile: () => files.includes(target),
        isDirectory: () => dirs.has(target),
      }
    },
    readFile: async () => {
      throw missing()
    },
    access: async () => {
      throw missing()
    },
    realpath: async (p: string) => real(p),
  }
}

test('Linux discovery finds snap, Flatpak and XDG profiles and lists a symlinked root once', async () => {
  const home = join(sep, 'home', 'fixture')
  const at = (p: string) => join(home, p)
  const snapFirefox = at('snap/firefox/common/.mozilla/firefox/abc.default')
  const profiles = await discoverProfiles(
    home,
    'linux',
    {},
    fakeLinuxFs(
      [
        join(snapFirefox, 'cookies.sqlite'),
        at('.config/mozilla/firefox/xdg.default-release/cookies.sqlite'),
        at(
          '.var/app/org.mozilla.firefox/.mozilla/firefox/flat.default/cookies.sqlite',
        ),
        at(
          '.var/app/org.mozilla.firefox/config/mozilla/firefox/flatxdg.default/cookies.sqlite',
        ),
        at('snap/chromium/common/chromium/Default/Network/Cookies'),
        at('.var/app/com.google.Chrome/config/google-chrome/Default/Cookies'),
        at('.var/app/org.chromium.Chromium/config/chromium/Profile 1/Cookies'),
      ],
      // ~/.mozilla is a symlink into the snap: one profile, listed once.
      { [at('.mozilla')]: at('snap/firefox/common/.mozilla') },
    ),
  )
  expect(
    profiles.map(({ label, profilePath, keyService }) => ({
      label,
      profilePath,
      keyService,
    })),
  ).toEqual([
    {
      label: 'Chrome — Default',
      profilePath: at(
        '.var/app/com.google.Chrome/config/google-chrome/Default',
      ),
      keyService: 'chrome',
    },
    {
      label: 'Chromium — Default',
      profilePath: at('snap/chromium/common/chromium/Default'),
      keyService: 'chromium',
    },
    {
      label: 'Chromium — Profile 1',
      profilePath: at(
        '.var/app/org.chromium.Chromium/config/chromium/Profile 1',
      ),
      keyService: 'chromium',
    },
    {
      label: 'Firefox — abc.default',
      profilePath: at('.mozilla/firefox/abc.default'),
      keyService: undefined,
    },
    {
      label: 'Firefox — xdg.default-release',
      profilePath: at('.config/mozilla/firefox/xdg.default-release'),
      keyService: undefined,
    },
    {
      label: 'Firefox — flat.default',
      profilePath: at(
        '.var/app/org.mozilla.firefox/.mozilla/firefox/flat.default',
      ),
      keyService: undefined,
    },
    {
      label: 'Firefox — flatxdg.default',
      profilePath: at(
        '.var/app/org.mozilla.firefox/config/mozilla/firefox/flatxdg.default',
      ),
      keyService: undefined,
    },
  ])
})

test('Linux Firefox discovery follows XDG_CONFIG_HOME', async () => {
  const home = join(sep, 'home', 'fixture')
  const config = join(sep, 'xdg')
  const profiles = await discoverProfiles(
    home,
    'linux',
    { XDG_CONFIG_HOME: config },
    fakeLinuxFs([
      join(config, 'mozilla/firefox/xdg.default/cookies.sqlite'),
      join(home, '.config/mozilla/firefox/ignored.default/cookies.sqlite'),
    ]),
  )
  expect(profiles.map((p: { profilePath: string }) => p.profilePath)).toEqual([
    join(config, 'mozilla/firefox/xdg.default'),
  ])
})
