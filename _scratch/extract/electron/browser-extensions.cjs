'use strict'

const fs = require('node:fs/promises')
const path = require('node:path')
const crypto = require('node:crypto')

const EXTENSION_ID = /^[a-p]{32}$/
const PARTITION = /^persist:freebuff-browser-[a-z0-9-]{1,100}$/
const VERSION = /^\d+(?:\.\d+){0,3}(?:_\d+)?$/
const MAX_FILES = 20000
const MAX_BYTES = 256 * 1024 * 1024

async function readJson(file, root) {
  const stat = await fs.lstat(file)
  if (
    !stat.isFile() ||
    stat.size > 1024 * 1024 ||
    !(await fs.realpath(file)).startsWith(root + path.sep)
  )
    throw new Error('Invalid extension metadata.')
  return JSON.parse(await fs.readFile(file, 'utf8'))
}

function profileDirectory(profile) {
  if (profile.kind !== 'chromium') return null
  if (profile.profilePath) return profile.profilePath
  if (!profile.file) return null
  const dir = path.dirname(profile.file)
  return path.basename(dir) === 'Network' ? path.dirname(dir) : dir
}

function compareVersions(a, b) {
  const left = a.split(/[._]/).map(Number)
  const right = b.split(/[._]/).map(Number)
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const difference = (right[i] || 0) - (left[i] || 0)
    if (difference) return difference
  }
  return 0
}

async function metadata(id, directory) {
  const root = await fs.realpath(directory)
  const manifest = await readJson(path.join(directory, 'manifest.json'), root)
  if (
    ![2, 3].includes(manifest.manifest_version) ||
    typeof manifest.name !== 'string' ||
    typeof manifest.version !== 'string' ||
    !VERSION.test(manifest.version)
  )
    throw new Error('Unsupported extension manifest.')
  let name = manifest.name
  const localized = /^__MSG_(\w+)__$/.exec(name)
  if (
    localized &&
    typeof manifest.default_locale === 'string' &&
    /^[\w@-]{1,64}$/.test(manifest.default_locale)
  ) {
    const messages = await readJson(
      path.join(
        directory,
        '_locales',
        manifest.default_locale,
        'messages.json',
      ),
      root,
    ).catch(() => null)
    const message = Object.entries(messages || {}).find(
      ([key]) => key.toLowerCase() === localized[1].toLowerCase(),
    )?.[1]?.message
    if (typeof message === 'string') name = message
  }
  const permissions = [
    ...new Set(
      [
        ...(Array.isArray(manifest.permissions) ? manifest.permissions : []),
        ...(Array.isArray(manifest.host_permissions)
          ? manifest.host_permissions
          : []),
        ...(Array.isArray(manifest.content_scripts)
          ? manifest.content_scripts.flatMap((script) =>
              Array.isArray(script?.matches) ? script.matches : [],
            )
          : []),
      ].filter((permission) => typeof permission === 'string'),
    ),
  ].slice(0, 100)
  const warnings = []
  if (manifest.action || manifest.browser_action || manifest.page_action)
    warnings.push('Extension toolbar buttons and popups are not available yet.')
  if (manifest.background?.service_worker)
    warnings.push(
      'Extensions that need a background service worker may not work.',
    )
  if (permissions.includes('nativeMessaging'))
    warnings.push('Connections to native apps are not supported.')
  if (permissions.includes('storage'))
    warnings.push('Chrome sync data and extension settings are not imported.')
  return {
    id,
    name: name.slice(0, 200),
    version: manifest.version,
    permissions: permissions.map((permission) => permission.slice(0, 512)),
    warnings,
  }
}

async function directoryEntries(directory) {
  try {
    if (!(await fs.lstat(directory)).isDirectory()) return []
    return await fs.readdir(directory, { withFileTypes: true })
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
}

/** Paths never leave main. A renderer chooses an id from this catalog. */
async function discoverCandidates(profile) {
  const directory = profileDirectory(profile)
  if (!directory) return []
  const extensions = path.join(directory, 'Extensions')
  const result = []
  for (const entry of await directoryEntries(extensions)) {
    if (!entry.isDirectory() || !EXTENSION_ID.test(entry.name)) continue
    const versions = (await directoryEntries(path.join(extensions, entry.name)))
      .filter((version) => version.isDirectory() && VERSION.test(version.name))
      .sort((a, b) => compareVersions(a.name, b.name))
    const version = versions[0]
    if (!version) continue
    const source = path.join(extensions, entry.name, version.name)
    try {
      result.push({ source, metadata: await metadata(entry.name, source) })
    } catch {
      // A removed or half-updated Chrome extension is not an import candidate.
    }
  }
  return result.sort((a, b) => a.metadata.name.localeCompare(b.metadata.name))
}

/** Copy only extension code. Never follow symlinks or copy Chrome's storage. */
async function copyExtension(source, destination) {
  const root = await fs.realpath(source)
  let files = 0
  let bytes = 0
  async function copy(from, to, depth) {
    const stat = await fs.lstat(from)
    if (stat.isSymbolicLink())
      throw new Error('Extension contains a symbolic link.')
    const actual = await fs.realpath(from)
    if (actual !== root && !actual.startsWith(root + path.sep))
      throw new Error('Extension file is outside its folder.')
    if (++files > MAX_FILES || depth > 32)
      throw new Error('Extension has too many files.')
    if (stat.isDirectory()) {
      await fs.mkdir(to, { mode: 0o700 })
      for (const entry of await fs.readdir(from)) {
        // Chrome's generated integrity metadata is not part of an unpacked
        // extension and Chromium rejects its reserved directory name.
        if (depth === 0 && entry === '_metadata') continue
        await copy(path.join(from, entry), path.join(to, entry), depth + 1)
      }
    } else if (stat.isFile()) {
      bytes += stat.size
      if (bytes > MAX_BYTES)
        throw new Error('Extension exceeds the size limit.')
      await fs.copyFile(from, to, require('node:fs').constants.COPYFILE_EXCL)
      await fs.chmod(to, 0o600)
    } else {
      throw new Error('Unsupported extension file.')
    }
  }
  await copy(source, destination, 0)
}

function createBrowserExtensions({ storageRoot }) {
  // Electron 33 loads extensions through Session directly. Do not use the
  // newer ses.extensions API until Desktop upgrades its packaged Electron.
  const queues = new Map()
  const restored = new WeakSet()
  const states = new WeakMap()

  function folder(partition) {
    if (!PARTITION.test(partition || ''))
      throw new Error('Extensions need a saved browser profile.')
    const key = crypto.createHash('sha256').update(partition).digest('hex')
    return path.join(storageRoot, key)
  }

  function serialize(partition, operation) {
    const result = (queues.get(partition) || Promise.resolve())
      .catch(() => {})
      .then(operation)
    queues.set(partition, result)
    result
      .finally(() => {
        if (queues.get(partition) === result) queues.delete(partition)
      })
      .catch(() => {})
    return result
  }

  function stateFor(browserSession) {
    let state = states.get(browserSession)
    if (!state) states.set(browserSession, (state = new Map()))
    return state
  }

  async function load(browserSession, id, directory) {
    const info = await metadata(id, directory)
    const extension = await browserSession.loadExtension(directory, {
      allowFileAccess: false,
    })
    stateFor(browserSession).set(id, {
      ...info,
      runtimeId: extension.id,
      loaded: true,
    })
  }

  async function restoreInternal({ partition, browserSession }) {
    const directory = folder(partition)
    if (restored.has(browserSession)) return
    const state = stateFor(browserSession)
    for (const entry of await directoryEntries(directory)) {
      if (!entry.isDirectory() || !EXTENSION_ID.test(entry.name)) continue
      const extensionDirectory = path.join(directory, entry.name)
      try {
        await load(browserSession, entry.name, extensionDirectory)
      } catch {
        const info = await metadata(entry.name, extensionDirectory).catch(
          () => null,
        )
        if (info)
          state.set(entry.name, {
            ...info,
            loaded: false,
            warnings: [
              ...info.warnings,
              'Could not load this extension. Try importing it again.',
            ],
          })
      }
    }
    restored.add(browserSession)
  }

  function publicList(browserSession) {
    return [...stateFor(browserSession).values()]
      .map(({ runtimeId, ...info }) => info)
      .sort((a, b) => a.name.localeCompare(b.name))
  }

  async function list(options) {
    return serialize(options.partition, async () => {
      await restoreInternal(options)
      return publicList(options.browserSession)
    })
  }

  async function importSelected({
    profile,
    extensionIds,
    partition,
    browserSession,
    assertCurrent = () => {},
  }) {
    if (
      !Array.isArray(extensionIds) ||
      extensionIds.length > 100 ||
      extensionIds.some(
        (id) => typeof id !== 'string' || !EXTENSION_ID.test(id),
      )
    )
      throw new Error('Choose extensions from the selected browser profile.')
    return serialize(partition, async () => {
      await restoreInternal({ partition, browserSession })
      const directory = folder(partition)
      const candidates = await discoverCandidates(profile)
      assertCurrent()
      const selected = [...new Set(extensionIds)]
      const result = { imported: 0, skipped: 0, warnings: [] }
      await fs.mkdir(directory, { recursive: true, mode: 0o700 })
      for (const id of selected) {
        assertCurrent()
        const candidate = candidates.find((entry) => entry.metadata.id === id)
        if (!candidate) {
          result.skipped++
          result.warnings.push(
            'An extension is no longer available in the selected profile.',
          )
          continue
        }
        const target = path.join(directory, id)
        const staged = path.join(directory, `.${id}-${crypto.randomUUID()}`)
        const backup = staged + '-previous'
        const state = stateFor(browserSession)
        const previous = state.get(id)
        let backedUp = false
        let installed = false
        let unloaded = false
        let committed = false
        try {
          await copyExtension(candidate.source, staged)
          assertCurrent()
          if (previous?.runtimeId) {
            browserSession.removeExtension(previous.runtimeId)
            unloaded = true
            state.set(id, { ...previous, runtimeId: undefined, loaded: false })
          }
          try {
            await fs.rename(target, backup)
            backedUp = true
          } catch (error) {
            if (error.code !== 'ENOENT') throw error
          }
          assertCurrent()
          await fs.rename(staged, target)
          installed = true
          assertCurrent()
          await load(browserSession, id, target)
          committed = true
          result.imported++
        } catch {
          result.skipped++
          result.warnings.push(
            `${candidate.metadata.name} could not be imported. It may require unsupported Chrome features.`,
          )
          if (installed) await fs.rm(target, { recursive: true, force: true })
          if (backedUp) {
            await fs.rename(backup, target)
            backedUp = false
          }
          if (unloaded) {
            try {
              await load(browserSession, id, target)
            } catch {
              state.set(id, {
                ...previous,
                loaded: false,
                runtimeId: undefined,
                warnings: [
                  ...(previous?.warnings || []),
                  'Could not reload this extension.',
                ],
              })
            }
          } else if (!previous) state.delete(id)
        } finally {
          await fs.rm(staged, { recursive: true, force: true })
          // Never delete the last working copy when an I/O error prevented
          // rollback. A stale backup after a successful update is harmless.
          if (committed)
            await fs
              .rm(backup, { recursive: true, force: true })
              .catch(() => {})
        }
      }
      assertCurrent()
      return result
    })
  }

  async function remove({ partition, browserSession, id, assertCurrent = () => {} }) {
    if (!EXTENSION_ID.test(id || '')) throw new Error('Invalid extension.')
    return serialize(partition, async () => {
      await restoreInternal({ partition, browserSession })
      assertCurrent()
      const state = stateFor(browserSession)
      const previous = state.get(id)
      if (previous?.runtimeId) {
        browserSession.removeExtension(previous.runtimeId)
        state.set(id, { ...previous, runtimeId: undefined, loaded: false })
      }
      await fs.rm(path.join(folder(partition), id), {
        recursive: true,
        force: true,
      })
      state.delete(id)
      return { removed: Boolean(previous) }
    })
  }

  async function clear({ partition, browserSession }) {
    return serialize(partition, async () => {
      const directory = folder(partition)
      for (const previous of stateFor(browserSession).values()) {
        if (previous.runtimeId)
          browserSession.removeExtension(previous.runtimeId)
      }
      await fs.rm(directory, { recursive: true, force: true })
      stateFor(browserSession).clear()
      restored.add(browserSession)
    })
  }

  return {
    discover: async (profile) =>
      (await discoverCandidates(profile)).map((entry) => entry.metadata),
    import: importSelected,
    restore: list,
    list,
    remove,
    clear,
  }
}

module.exports = { createBrowserExtensions }
