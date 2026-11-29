import { afterEach, expect, test } from 'bun:test'
import {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const { createBrowserExtensions } = require('./browser-extensions.cjs')
const directories: string[] = []
const id = 'abcdefghijklmnopabcdefghijklmnop'
const secondId = 'ponmlkjihgfedcbaponmlkjihgfedcba'
const partition = 'persist:freebuff-browser-extension-test'

afterEach(async () => {
  await Promise.all(
    directories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  )
})

async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), 'freebuff-extensions-'))
  directories.push(directory)
  const profile = {
    kind: 'chromium',
    profilePath: join(directory, 'chrome', 'Default'),
  }
  const storageRoot = join(directory, 'freebuff')
  const manager = createBrowserExtensions({ storageRoot })
  const loaded = new Map<string, { id: string; path: string; manifest: any }>()
  let rejectVersion: string | undefined
  const session = {
    loadExtension: async (path: string, options: unknown) => {
      expect(options).toEqual({ allowFileAccess: false })
      const manifest = JSON.parse(
        await readFile(join(path, 'manifest.json'), 'utf8'),
      )
      if (manifest.version === rejectVersion) throw new Error('Unsupported API')
      const runtimeId = 'runtime-' + path.split('/').at(-1)
      const extension = { id: runtimeId, path, manifest }
      loaded.set(runtimeId, extension)
      return extension
    },
    removeExtension: (runtimeId: string) => {
      loaded.delete(runtimeId)
    },
  }
  const options = { partition, browserSession: session }
  async function extension(version = '1.0', extra = {}, extensionId = id) {
    const path = join(
      profile.profilePath,
      'Extensions',
      extensionId,
      version + '_0',
    )
    await mkdir(path, { recursive: true })
    await writeFile(
      join(path, 'manifest.json'),
      JSON.stringify({
        manifest_version: 3,
        name: 'Fixture extension',
        version,
        ...extra,
      }),
    )
    await writeFile(join(path, 'content.js'), 'document.title = "Fixture"')
    return path
  }
  return {
    directory,
    profile,
    manager,
    session,
    loaded,
    options,
    extension,
    storageRoot,
    reject: (version: string | undefined) => {
      rejectVersion = version
    },
  }
}

test('discovers the latest Chrome extension and resolves localized names without exposing paths', async () => {
  const f = await fixture()
  await f.extension('2.0')
  const latest = await f.extension('10.0', {
    name: '__MSG_title__',
    default_locale: 'en',
    permissions: ['storage', 'scripting'],
    host_permissions: ['https://example.com/*'],
    content_scripts: [
      { matches: ['https://example.com/*', 'http://localhost/*'] },
    ],
  })
  await mkdir(join(latest, '_locales', 'en'), { recursive: true })
  await writeFile(
    join(latest, '_locales', 'en', 'messages.json'),
    JSON.stringify({ title: { message: 'Local fixture' } }),
  )
  expect(await f.manager.discover(f.profile)).toEqual([
    {
      id,
      name: 'Local fixture',
      version: '10.0',
      permissions: [
        'storage',
        'scripting',
        'https://example.com/*',
        'http://localhost/*',
      ],
      warnings: ['Chrome sync data and extension settings are not imported.'],
    },
  ])
})

test('copies only selected code, loads into its profile, restores, and removes by source id', async () => {
  const f = await fixture()
  const source = await f.extension()
  await f.extension('1.0', { name: 'Not selected' }, secondId)
  await mkdir(join(source, '_metadata'))
  await writeFile(join(source, '_metadata', 'verified_contents.json'), '{}')
  await mkdir(join(f.profile.profilePath, 'Local Extension Settings', id), {
    recursive: true,
  })
  await writeFile(
    join(f.profile.profilePath, 'Local Extension Settings', id, 'secret'),
    'do-not-copy',
  )
  expect(
    await f.manager.import({
      ...f.options,
      profile: f.profile,
      extensionIds: [id],
    }),
  ).toEqual({ imported: 1, skipped: 0, warnings: [] })
  const installed = [...f.loaded.values()][0]!
  expect(installed.path.startsWith(f.storageRoot)).toBe(true)
  expect((await readdir(installed.path)).sort()).toEqual([
    'content.js',
    'manifest.json',
  ])
  expect(await readFile(join(source, 'content.js'), 'utf8')).toContain(
    'Fixture',
  )
  await rm(f.profile.profilePath, { recursive: true })
  f.loaded.clear()
  const restarted = createBrowserExtensions({ storageRoot: f.storageRoot })
  expect(await restarted.restore(f.options)).toMatchObject([
    { id, loaded: true, version: '1.0' },
  ])
  expect(f.loaded.size).toBe(1)
  expect(await restarted.remove({ ...f.options, id })).toEqual({
    removed: true,
  })
  expect(f.loaded.size).toBe(0)
  expect(await restarted.list(f.options)).toEqual([])
  expect(
    await createBrowserExtensions({ storageRoot: f.storageRoot }).restore(
      f.options,
    ),
  ).toEqual([])
})

test('failed upgrades roll back the extension copy and reload the working version', async () => {
  const f = await fixture()
  await f.extension('1.0')
  await f.manager.import({
    ...f.options,
    profile: f.profile,
    extensionIds: [id],
  })
  await f.extension('2.0')
  f.reject('2.0')
  const result = await f.manager.import({
    ...f.options,
    profile: f.profile,
    extensionIds: [id],
  })
  expect(result).toMatchObject({ imported: 0, skipped: 1 })
  expect(await f.manager.list(f.options)).toMatchObject([
    { id, version: '1.0', loaded: true },
  ])
  expect([...f.loaded.values()][0]!.manifest.version).toBe('1.0')
  expect(await readdir(join([...f.loaded.values()][0]!.path, '..'))).toEqual([
    id,
  ])
})

test('rejects extension symlinks and never persists or loads their targets', async () => {
  const f = await fixture()
  const source = await f.extension()
  const outside = join(f.directory, 'private-file')
  await writeFile(outside, 'private')
  await symlink(outside, join(source, 'outside.txt'))
  expect(
    await f.manager.import({
      ...f.options,
      profile: f.profile,
      extensionIds: [id],
    }),
  ).toMatchObject({ imported: 0, skipped: 1 })
  expect(f.loaded.size).toBe(0)
  const [partitionDirectory] = await readdir(f.storageRoot)
  expect(await readdir(join(f.storageRoot, partitionDirectory!))).toEqual([])
})

test('does not follow locale folder symlinks when displaying extension metadata', async () => {
  const f = await fixture()
  const source = await f.extension('1.0', {
    name: '__MSG_title__',
    default_locale: 'en',
  })
  const outside = join(f.directory, 'outside-locale')
  await mkdir(outside)
  await writeFile(
    join(outside, 'messages.json'),
    JSON.stringify({ title: { message: 'private value' } }),
  )
  await mkdir(join(source, '_locales'))
  await symlink(outside, join(source, '_locales', 'en'))
  expect(await f.manager.discover(f.profile)).toMatchObject([
    { name: '__MSG_title__' },
  ])
})

test('a failed copy leaves an already working extension loaded', async () => {
  const f = await fixture()
  await f.extension()
  await f.manager.import({
    ...f.options,
    profile: f.profile,
    extensionIds: [id],
  })
  const update = await f.extension('2.0')
  await symlink(join(f.directory, 'missing-file'), join(update, 'invalid.js'))
  expect(
    await f.manager.import({
      ...f.options,
      profile: f.profile,
      extensionIds: [id],
    }),
  ).toMatchObject({ imported: 0, skipped: 1 })
  expect([...f.loaded.values()][0]!.manifest.version).toBe('1.0')
  expect(await f.manager.list(f.options)).toMatchObject([
    { version: '1.0', loaded: true },
  ])
})

test('rejects private sessions, traversal ids, and ids outside the selected profile', async () => {
  const f = await fixture()
  await f.extension()
  await expect(
    f.manager.import({
      ...f.options,
      profile: f.profile,
      extensionIds: [id],
      partition: 'freebuff-browser-private',
    }),
  ).rejects.toThrow('saved browser profile')
  await expect(
    f.manager.import({
      ...f.options,
      profile: f.profile,
      extensionIds: ['../../outside'],
    }),
  ).rejects.toThrow('Choose extensions')
  expect(
    await f.manager.import({
      ...f.options,
      profile: f.profile,
      extensionIds: [secondId],
    }),
  ).toMatchObject({ imported: 0, skipped: 1 })
  expect(f.loaded.size).toBe(0)
})

test('restoration errors remain visible and removable without claiming the extension loaded', async () => {
  const f = await fixture()
  await f.extension()
  await f.manager.import({
    ...f.options,
    profile: f.profile,
    extensionIds: [id],
  })
  f.loaded.clear()
  f.reject('1.0')
  const restarted = createBrowserExtensions({ storageRoot: f.storageRoot })
  const entries = await restarted.restore(f.options)
  expect(entries).toMatchObject([{ id, loaded: false }])
  expect(entries[0].warnings).toContain(
    'Could not load this extension. Try importing it again.',
  )
  await restarted.remove({ ...f.options, id })
  expect(await restarted.list(f.options)).toEqual([])
})

test('serializes updates and removal so a removed extension cannot reappear', async () => {
  const f = await fixture()
  await f.extension()
  await Promise.all([
    f.manager.import({ ...f.options, profile: f.profile, extensionIds: [id] }),
    f.manager.remove({ ...f.options, id }),
  ])
  expect(f.loaded.size).toBe(0)
  expect(await f.manager.list(f.options)).toEqual([])
})

test('clears a saved profile without affecting another profile', async () => {
  const f = await fixture()
  await f.extension()
  await f.manager.import({
    ...f.options,
    profile: f.profile,
    extensionIds: [id],
  })
  await f.manager.clear({
    partition: 'persist:freebuff-browser-other',
    browserSession: {},
  })
  expect(await f.manager.list(f.options)).toMatchObject([{ id, loaded: true }])
  await f.manager.clear(f.options)
  expect(f.loaded.size).toBe(0)
  expect(await f.manager.list(f.options)).toEqual([])
})


test('revoked scope cannot install or remove an extension', async () => {
  const f = await fixture()
  await f.extension()
  const assertCurrent = () => { throw new Error('Browser authority revoked') }
  await expect(f.manager.import({ ...f.options, profile: f.profile, extensionIds: [id], assertCurrent })).rejects.toThrow('Browser authority revoked')
  expect(f.loaded.size).toBe(0)
  await f.manager.import({ ...f.options, profile: f.profile, extensionIds: [id] })
  expect(f.loaded.size).toBe(1)
  await expect(f.manager.remove({ ...f.options, id, assertCurrent })).rejects.toThrow('Browser authority revoked')
  expect(f.loaded.size).toBe(1)
})
