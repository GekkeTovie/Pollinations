'use strict'

const crypto = require('node:crypto')
const { discoverProfiles, importProfile } = require('./browser-import.cjs')
const {
  FULL_DISK_ACCESS_SETTINGS_URL,
  macAppBundle,
} = require('./browser-access.cjs')

/** Renderer-only import surface. Agents and web pages never receive source paths or cookies. */
function createBrowserData({
  getGuest,
  isAppUrl,
  getBun,
  extensions,
  prepare,
  openExternal,
  showItemInFolder,
  execPath = process.execPath,
  platform = process.platform,
  discover = discoverProfiles,
  importCookies = importProfile,
  importFile,
}) {
  const sources = new WeakMap()
  const busy = new Set()
  const appBundle = macAppBundle(execPath, platform)
  const accessInfo = { platform, permissionApp: appBundle?.name }

  function assertApp(event) {
    if (
      !event.senderFrame ||
      event.senderFrame !== event.sender.mainFrame ||
      !isAppUrl(event.senderFrame.url)
    )
      throw new Error('Browser import is only available in the Desktop app.')
  }

  function context(event, id, assertSender = () => assertApp(event)) {
    assertSender()
    if (!Number.isSafeInteger(id)) throw new Error('Choose a browser tab.')
    const state = getGuest(id)
    if (state.host !== event.sender)
      throw new Error('This browser tab belongs to another window.')
    if (!state.partition.startsWith('persist:'))
      throw new Error(
        'Open a regular browser tab to import data. Private tabs cannot import.',
      )
    return { partition: state.partition, browserSession: state.wc.session }
  }

  function source(event, id) {
    const profile = typeof id === 'string' && sources.get(event.sender)?.get(id)
    if (!profile) throw new Error('Choose a browser profile again.')
    if (profile.access === 'blocked')
      throw new Error('Allow access to this browser, then check again.')
    return profile
  }

  async function handle(event, request, authority) {
    const assertSender = authority?.assertCurrent ?? (() => assertApp(event))
    const current = () => context(event, request?.webContentsId, assertSender)
    const authorize = async () => { await authority?.authorize?.(); current() }
    assertSender()
    if (request?.action === 'reveal-app') {
      if (!appBundle) throw new Error('Could not locate the macOS app bundle.')
      try {
        await showItemInFolder(appBundle.path)
      } catch {
        throw new Error('Could not show the app in Finder. Try again.')
      }
      return { ok: true }
    }
    if (request?.action === 'open-access-settings') {
      if (platform !== 'darwin')
        throw new Error('This system has no Full Disk Access setting.')
      try {
        await openExternal(FULL_DISK_ACCESS_SETTINGS_URL)
      } catch {
        throw new Error(
          'Open System Settings → Privacy & Security → Full Disk Access.',
        )
      }
      return { ok: true }
    }
    if (request?.action === 'access') {
      let profiles
      try {
        profiles = await discover()
      } catch {
        throw new Error('Could not check browser access. Try again.')
      }
      assertSender()
      const browsers = new Map()
      for (const profile of profiles) {
        const name = profile.browser || profile.label.split(' — ')[0]
        const state = browsers.get(name) || {
          browser: name,
          blocked: false,
          profiles: 0,
        }
        if (profile.access === 'blocked') state.blocked = true
        else state.profiles++
        browsers.set(name, state)
      }
      return { ...accessInfo, browsers: [...browsers.values()] }
    }
    const target = current()
    await prepare(target.partition)
    current()
    switch (request.action) {
      case 'profiles': {
        let profiles
        try {
          profiles = await discover()
        } catch {
          throw new Error(
            'Could not find browser profiles. Try again after closing Chrome.',
          )
        }
        current()
        const discovered = new Map()
        const publicProfiles = profiles.slice(0, 100).map((profile) => {
          const id = crypto.randomUUID()
          discovered.set(id, profile)
          return {
            id,
            label: profile.label,
            browser: profile.browser || profile.label.split(' — ')[0],
            profileName: profile.profileName || 'Default',
            access: profile.access,
            hasCookies: profile.access !== 'blocked' && !!profile.file,
            supportsExtensions:
              profile.access !== 'blocked' &&
              profile.kind === 'chromium' &&
              !!profile.profilePath,
          }
        })
        sources.set(event.sender, discovered)
        return { profiles: publicProfiles, ...accessInfo }
      }
      case 'import-file': {
        if (!importFile) throw new Error('Cookie file import is unavailable.')
        if (busy.has(target.partition)) throw new Error('An import is already running for this browser profile.')
        busy.add(target.partition)
        try {
          const cookies = await importFile({ ...target, host: event.sender, assertCurrent: current, authorize })
          current()
          return { ...(cookies ? { cookies } : { cancelled: true }), warnings: [] }
        } catch {
          current()
          throw new Error('Cookies could not be imported. Choose a cookies.txt or JSON export and try again.')
        } finally { busy.delete(target.partition) }
      }
      case 'source': {
        const profile = source(event, request.sourceId)
        try {
          const result = await extensions.discover(profile)
          current()
          return { extensions: result }
        } catch {
          throw new Error(
            'Could not read extensions from this profile. Close the source browser and retry.',
          )
        }
      }
      case 'extensions':
        try {
          const result = await extensions.list(target)
          current()
          return { extensions: result }
        } catch {
          throw new Error('Could not read installed extensions. Try again.')
        }
      case 'import': {
        const profile = source(event, request.sourceId)
        if (
          typeof request.cookies !== 'boolean' ||
          !Array.isArray(request.extensionIds) ||
          request.extensionIds.length > 100 ||
          request.extensionIds.some(
            (id) => typeof id !== 'string' || !/^[a-p]{32}$/.test(id),
          ) ||
          (!request.cookies && !request.extensionIds.length)
        )
          throw new Error('Choose cookies or extensions to import.')
        if (busy.has(target.partition))
          throw new Error(
            'An import is already running for this browser profile.',
          )
        busy.add(target.partition)
        try {
          if (authority?.approve && !await authority.approve({ action: 'import', profile: profile.label, cookies: request.cookies, extensions: request.extensionIds.length })) {
            current()
            return { warnings: [], cancelled: true }
          }
          if (authority) await authorize()
          const result = { warnings: [] }
          if (request.cookies) {
            try {
              result.cookies = await importCookies({
                profile,
                bun: getBun(),
                browserSession: target.browserSession,
                assertCurrent: current,
              })
            } catch (error) {
              current()
              if (
                error?.accessBlocked ||
                error?.code === 'EPERM' ||
                error?.code === 'EACCES'
              )
                result.accessBlocked = true
              // Never forward arbitrary subprocess output: it can include decrypted values.
              result.warnings.push(
                error?.code === 'BROWSER_IMPORT_UNAVAILABLE'
                  ? error.message
                  : error?.code === 'EPERM' || error?.code === 'EACCES'
                    ? 'Cookies could not be read. Check the source browser’s access permissions and try again.'
                    : 'Cookies could not be imported. Close the source browser and try again; you can also sign in here.',
              )
            }
          }
          current()
          if (request.extensionIds.length) {
            try {
              result.extensions = await extensions.import({
                ...target,
                profile,
                extensionIds: [...new Set(request.extensionIds)],
                assertCurrent: current,
              })
            } catch {
              current()
              result.warnings.push(
                'Extensions could not be imported. Close the source browser and try again.',
              )
            }
          }
          current()
          return result
        } finally {
          busy.delete(target.partition)
        }
      }
      case 'remove-extension': {
        if (
          typeof request.extensionId !== 'string' ||
          !/^[a-p]{32}$/.test(request.extensionId)
        )
          throw new Error('Choose an installed extension.')
        if (busy.has(target.partition))
          throw new Error('Wait for this profile’s import to finish.')
        busy.add(target.partition)
        try {
          if (authority?.approve && !await authority.approve({ action: 'remove-extension' })) {
            current()
            return { ok: true, cancelled: true }
          }
          if (authority) await authorize()
          await extensions.remove({ ...target, id: request.extensionId, assertCurrent: current })
          current()
          return { ok: true }
        } catch {
          current()
          throw new Error('Could not remove this extension. Try again.')
        } finally {
          busy.delete(target.partition)
        }
      }
      default:
        throw new Error('Unknown browser data action.')
    }
  }
  return {
    handle,
    // Only Electron main supplies this authority and guest id. The ordinary
    // renderer IPC always uses handle(event, request) with the app URL guard.
    handleScoped(host, webContentsId, request, authority) {
      if (typeof authority?.assertCurrent !== 'function') throw new Error('Missing browser authority.')
      return handle({ sender: host }, { ...request, webContentsId }, authority)
    },
    isBusy: (partition) => busy.has(partition),
  }
}

module.exports = { createBrowserData }
