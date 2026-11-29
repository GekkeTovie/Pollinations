import { describe, expect, test } from 'bun:test'

const { createBrowserData } = require('./browser-data.cjs')
const { macAppBundle } = require('./browser-access.cjs')
const extensionId = 'a'.repeat(32)

function fixture(overrides: Record<string, unknown> = {}) {
  const mainFrame = { url: 'http://app.local/' }
  const host = { mainFrame }
  const event = { sender: host, senderFrame: mainFrame }
  const state = {
    host,
    partition: 'persist:freebuff-browser-test',
    wc: { session: {} },
  }
  const imports: unknown[] = []
  const extensions = {
    discover: async () => [
      {
        id: extensionId,
        name: 'Fixture',
        version: '1',
        permissions: [],
        warnings: [],
      },
    ],
    list: async () => [],
    import: async (args: unknown) => {
      imports.push(args)
      return { imported: 1, skipped: 0, warnings: [] }
    },
    remove: async () => ({ removed: true }),
  }
  const manager = createBrowserData({
    getGuest: (id: number) => {
      if (id !== 7) throw new Error('Not registered')
      return state
    },
    isAppUrl: (url: string) => url === mainFrame.url,
    getBun: () => 'bun',
    extensions,
    prepare: async () => {},
    discover: async () => [
      {
        label: 'Chrome — Personal',
        browser: 'Chrome',
        profileName: 'Personal',
        kind: 'chromium',
        profilePath: '/private/chrome',
        file: '/private/chrome/Cookies',
        root: '/private',
      },
    ],
    importCookies: async () => ({ imported: 3, skipped: 0, warnings: [] }),
    ...overrides,
  })
  const call = (request: Record<string, unknown>) =>
    manager.handle(event, { webContentsId: 7, ...request })
  return { manager, call, event, state, imports, extensions }
}

describe('browser data IPC authority', () => {
  test('discovery returns opaque source ids without paths or secrets', async () => {
    const f = fixture()
    const result = await f.call({ action: 'profiles' })
    expect(result.profiles[0]).toMatchObject({
      label: 'Chrome — Personal',
      hasCookies: true,
      supportsExtensions: true,
    })
    expect(JSON.stringify(result)).not.toContain('/private')
    expect(JSON.stringify(result)).not.toContain('keyService')
    expect(result.profiles[0].id).not.toContain('chrome')
  })

  test('rejects guest frames, other windows, unknown tabs and private tabs', async () => {
    const f = fixture()
    await expect(
      f.manager.handle(
        { ...f.event, senderFrame: { url: f.event.senderFrame.url } },
        { action: 'profiles', webContentsId: 7 },
      ),
    ).rejects.toThrow('Desktop app')
    const otherFrame = { url: f.event.senderFrame.url }
    await expect(
      f.manager.handle(
        { sender: { mainFrame: otherFrame }, senderFrame: otherFrame },
        { action: 'profiles', webContentsId: 7 },
      ),
    ).rejects.toThrow('another window')
    await expect(
      f.call({ action: 'profiles', webContentsId: 8 }),
    ).rejects.toThrow('Not registered')
    f.state.partition = 'freebuff-browser-private'
    await expect(f.call({ action: 'profiles' })).rejects.toThrow('Private tabs')
  })

  test('rejects supplied file paths and expired discovery ids', async () => {
    const f = fixture()
    await expect(
      f.call({ action: 'source', sourceId: '/private/chrome' }),
    ).rejects.toThrow('Choose')
    const first = await f.call({ action: 'profiles' })
    await f.call({ action: 'profiles' })
    await expect(
      f.call({ action: 'source', sourceId: first.profiles[0].id }),
    ).rejects.toThrow('Choose')
  })

  test('rechecks guest ownership after asynchronous preparation', async () => {
    let release!: () => void
    const ready = new Promise<void>((resolve) => {
      release = resolve
    })
    const f = fixture({ prepare: () => ready })
    const result = f.call({ action: 'profiles' })
    f.state.host = { mainFrame: { url: 'http://app.local/' } }
    release()
    await expect(result).rejects.toThrow('another window')
  })
})

test('partial cookie failure still imports selected extensions without forwarding secrets', async () => {
  const f = fixture({
    importCookies: async () => {
      throw new Error('stdout: secret-cookie-value')
    },
  })
  const { profiles } = await f.call({ action: 'profiles' })
  const result = await f.call({
    action: 'import',
    sourceId: profiles[0].id,
    cookies: true,
    extensionIds: [extensionId],
  })
  expect(result.extensions.imported).toBe(1)
  expect(result.warnings).toHaveLength(1)
  expect(JSON.stringify(result)).not.toContain('secret-cookie-value')
  expect(f.imports).toHaveLength(1)
})

test('only explicitly selected data is imported', async () => {
  let cookies = 0
  const f = fixture({
    importCookies: async () => {
      cookies++
      return { imported: 1, skipped: 0, warnings: [] }
    },
  })
  const { profiles } = await f.call({ action: 'profiles' })
  const sourceId = profiles[0].id
  await f.call({
    action: 'import',
    sourceId,
    cookies: false,
    extensionIds: [extensionId, extensionId],
  })
  expect(cookies).toBe(0)
  expect((f.imports[0] as { extensionIds: string[] }).extensionIds).toEqual([
    extensionId,
  ])
  await expect(
    f.call({ action: 'import', sourceId, cookies: false, extensionIds: [] }),
  ).rejects.toThrow('Choose')
  await expect(
    f.call({
      action: 'import',
      sourceId,
      cookies: true,
      extensionIds: ['../escape'],
    }),
  ).rejects.toThrow('Choose')
})

test('only marked safe import errors cross IPC', async () => {
  const f = fixture({
    importCookies: async () => {
      throw Object.assign(
        new Error('Allow Freebuff Full Disk Access to import Safari cookies.'),
        {
          code: 'BROWSER_IMPORT_UNAVAILABLE',
        },
      )
    },
  })
  const { profiles } = await f.call({ action: 'profiles' })
  const result = await f.call({
    action: 'import',
    sourceId: profiles[0].id,
    cookies: true,
    extensionIds: [],
  })
  expect(result.warnings).toEqual([
    'Allow Freebuff Full Disk Access to import Safari cookies.',
  ])
  f.extensions.list = async () => {
    throw new Error('EACCES /private/path')
  }
  await expect(f.call({ action: 'extensions' })).rejects.toThrow(
    'Could not read installed extensions. Try again.',
  )
})

test('serializes mutations for a shared browser profile and releases after failure', async () => {
  let release!: () => void
  const f = fixture({
    importCookies: () =>
      new Promise((_resolve, reject) => {
        release = () => reject(new Error('unavailable'))
      }),
  })
  const { profiles } = await f.call({ action: 'profiles' })
  const request = {
    action: 'import',
    sourceId: profiles[0].id,
    cookies: true,
    extensionIds: [],
  }
  const first = f.call(request)
  await Promise.resolve()
  await expect(f.call(request)).rejects.toThrow('already running')
  await expect(
    f.call({ action: 'remove-extension', extensionId }),
  ).rejects.toThrow('finish')
  release()
  await first
  expect(await f.call({ action: 'remove-extension', extensionId })).toEqual({
    ok: true,
  })
})

test('settings can check browser access without a guest, with no source paths exposed', async () => {
  const f = fixture({
    discover: async () => [
      {
        browser: 'Chrome',
        kind: 'chromium',
        access: 'blocked',
        root: '/private/chrome',
      },
    ],
    platform: 'darwin',
    execPath:
      '/private/worktree/node_modules/Electron.app/Contents/MacOS/Electron',
    getGuest: () => {
      throw new Error('must not access a guest')
    },
    prepare: () => {
      throw new Error('must not create a browser session')
    },
  })
  const result = await f.manager.handle(f.event, { action: 'access' })
  expect(result).toEqual({
    platform: 'darwin',
    permissionApp: 'Electron',
    browsers: [{ browser: 'Chrome', blocked: true, profiles: 0 }],
  })
  await expect(
    f.manager.handle(
      { ...f.event, senderFrame: { url: 'https://example.com' } },
      { action: 'access' },
    ),
  ).rejects.toThrow('Desktop app')
})

test('permission help resolves both dev and packaged bundles, never non-app executables', () => {
  for (const bundle of [
    '/hidden/worktree/node_modules/Electron.app',
    '/Applications/Freebuff.app',
    '/folder.app/Local Build.app',
  ]) {
    expect(
      macAppBundle(`${bundle}/Contents/MacOS/Electron`, 'darwin')?.path,
    ).toBe(bundle)
  }
  for (const exe of [
    '/usr/local/bin/bun',
    '/folder.app/Electron',
    'Electron.app/Contents/MacOS/Electron',
  ]) {
    expect(macAppBundle(exe, 'darwin')).toBeNull()
  }
  expect(
    macAppBundle('/Applications/Freebuff.app/Contents/MacOS/Freebuff', 'linux'),
  ).toBeNull()
})

test('reveal app uses only the main process executable and refuses non-app callers', async () => {
  const revealed: string[] = []
  const f = fixture({
    platform: 'darwin',
    execPath: '/private/worktree/Electron.app/Contents/MacOS/Electron',
    showItemInFolder: (filePath: string) => revealed.push(filePath),
  })
  await f.manager.handle(f.event, {
    action: 'reveal-app',
    path: '/private/other-file',
  })
  expect(revealed).toEqual(['/private/worktree/Electron.app'])
  await expect(
    f.manager.handle(
      { ...f.event, senderFrame: { url: 'https://example.com' } },
      { action: 'reveal-app' },
    ),
  ).rejects.toThrow('Desktop app')
  expect(revealed).toHaveLength(1)
  for (const platform of ['win32', 'linux']) {
    const other = fixture({
      platform,
      showItemInFolder: () => revealed.push('wrong'),
    })
    await expect(other.call({ action: 'reveal-app' })).rejects.toThrow(
      'macOS app bundle',
    )
  }
  expect(revealed).toHaveLength(1)
})

test('privacy settings opens only the fixed macOS destination from an app frame', async () => {
  const opened: string[] = []
  const f = fixture({
    platform: 'darwin',
    openExternal: async (url: string) => {
      opened.push(url)
    },
  })
  expect(
    await f.manager.handle(f.event, {
      action: 'open-access-settings',
      url: 'file:///bad',
    }),
  ).toEqual({ ok: true })
  expect(opened).toEqual([
    'x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles',
  ])
  await expect(
    f.manager.handle(
      { ...f.event, senderFrame: { url: 'https://example.com' } },
      { action: 'open-access-settings' },
    ),
  ).rejects.toThrow('Desktop app')
  for (const platform of ['win32', 'linux']) {
    const other = fixture({
      platform,
      openExternal: async (url: string) => {
        opened.push(url)
      },
    })
    await expect(
      other.manager.handle(other.event, { action: 'open-access-settings' }),
    ).rejects.toThrow('no Full Disk Access')
  }
  expect(opened).toHaveLength(1)
})

test('blocked sources remain visible but cannot import or discover extensions', async () => {
  const f = fixture({
    discover: async () => [
      {
        browser: 'Chrome',
        label: 'Chrome',
        kind: 'chromium',
        access: 'blocked',
      },
    ],
  })
  const { profiles } = await f.call({ action: 'profiles' })
  expect(profiles[0]).toMatchObject({
    browser: 'Chrome',
    access: 'blocked',
    hasCookies: false,
    supportsExtensions: false,
  })
  await expect(
    f.call({ action: 'source', sourceId: profiles[0].id }),
  ).rejects.toThrow('Allow access')
  await expect(
    f.call({
      action: 'import',
      sourceId: profiles[0].id,
      cookies: true,
      extensionIds: [],
    }),
  ).rejects.toThrow('Allow access')
})

test('an OS denial during import returns an actionable result without the private error', async () => {
  const f = fixture({
    importCookies: async () => {
      throw Object.assign(new Error('/private/secret'), { code: 'EPERM' })
    },
  })
  const { profiles } = await f.call({ action: 'profiles' })
  const result = await f.call({
    action: 'import',
    sourceId: profiles[0].id,
    cookies: true,
    extensionIds: [],
  })
  expect(result.accessBlocked).toBe(true)
  expect(JSON.stringify(result)).not.toContain('/private')
})


describe('scoped hosted data authority', () => {
  test('uses a main-resolved guest id and native approval before copying data', async () => {
    let approved = 0, authorized = 0
    const f = fixture()
    const authority = { assertCurrent() {}, authorize: async () => { authorized++ }, approve: async () => { approved++; return true } }
    const call = (request: Record<string, unknown>) => f.manager.handleScoped(f.event.sender, 7, { webContentsId: 999, ...request }, authority)
    const { profiles } = await call({ action: 'profiles' })
    const result = await call({ action: 'import', sourceId: profiles[0].id, cookies: true, extensionIds: [extensionId] })
    expect(result.cookies.imported).toBe(3)
    expect(approved).toBe(1)
    expect(authorized).toBe(1)
    expect(JSON.stringify(result)).not.toMatch(/private|webContentsId|cookie-value/)
  })

  test('cancellation and identity changes during native confirmation cannot import', async () => {
    for (const changed of [false, true]) {
      let live = true, imports = 0
      const f = fixture({ importCookies: async () => { imports++; return {} } })
      const authority = { assertCurrent() { if (!live) throw new Error('Account changed') },
        authorize: async () => {}, approve: async () => { live = !changed; return changed } }
      const call = (request: Record<string, unknown>) => f.manager.handleScoped(f.event.sender, 7, request, authority)
      const { profiles } = await call({ action: 'profiles' })
      const result = call({ action: 'import', sourceId: profiles[0].id, cookies: true, extensionIds: [] })
      if (changed) await expect(result).rejects.toThrow('Account changed')
      else expect(await result).toEqual({ warnings: [], cancelled: true })
      expect(imports).toBe(0)
    }
  })

  test('file import uses only native chooser data and rechecks authority after asynchronous work', async () => {
    let live = true
    const f = fixture({ importFile: async ({ assertCurrent, authorize }: { assertCurrent: () => void; authorize: () => Promise<void> }) => {
      await authorize(); assertCurrent(); live = false
      return { imported: 1, skipped: 0, warnings: [] }
    } })
    const authority = { assertCurrent() { if (!live) throw new Error('Account changed') }, authorize: async () => {} }
    await expect(f.manager.handleScoped(f.event.sender, 7, { action: 'import-file', path: '/untrusted' }, authority)).rejects.toThrow('Account changed')
  })

  test('scoped data retains ownership and private-tab restrictions', async () => {
    const f = fixture()
    const authority = { assertCurrent() {} }
    await expect(f.manager.handleScoped({}, 7, { action: 'profiles' }, authority)).rejects.toThrow('another window')
    f.state.partition = 'freebuff-browser-private'
    await expect(f.manager.handleScoped(f.event.sender, 7, { action: 'import-file' }, authority)).rejects.toThrow('Private tabs')
    expect(() => f.manager.handleScoped(f.event.sender, 7, { action: 'profiles' }, {})).toThrow('authority')
  })
})
