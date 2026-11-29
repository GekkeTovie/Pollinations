'use strict'

const identifier = (value) => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value)
const contextKey = ({ source, projectId, threadId }) => `${source ?? 'cloud'}:${projectId}:${threadId}`
const tabKey = (context, tabId) => `${contextKey(context)}:${tabId}`
// How long after the person navigates a page from the panel its navigations count as theirs.
const PERSON_NAVIGATION_MS = 5000

function browserScope(value) {
  if (!value || !identifier(value.projectId) || !identifier(value.threadId))
    throw new Error('Invalid local browser context')
  if (value.source !== undefined && value.source !== 'local-history') throw new Error('Invalid local browser source')
  return { projectId: value.projectId, threadId: value.threadId, ...(value.source ? { source: value.source } : {}) }
}

function browserAction(value) {
  if (!value || !['open', 'close', 'select', 'navigate', 'native', 'configure', 'profile-add', 'profile-delete', 'save-defaults'].includes(value.action))
    throw new Error('Unsupported local browser action')
  if (value.action === 'open') {
    if (value.url !== undefined && (typeof value.url !== 'string' || value.url.length > 4096))
      throw new Error('Invalid browser URL')
    if (value.profileId !== undefined && !identifier(value.profileId)) throw new Error('Invalid browser profile')
    if (value.incognito !== undefined && typeof value.incognito !== 'boolean') throw new Error('Invalid private browser setting')
    return { action: 'open', ...(value.url === undefined ? {} : { url: value.url }),
      ...(value.profileId === undefined ? {} : { profileId: value.profileId }),
      ...(value.incognito === undefined ? {} : { incognito: value.incognito }) }
  }
  if (value.action === 'profile-add') {
    if (typeof value.name !== 'string' || !value.name.trim() || value.name.trim().length > 48) throw new Error('Invalid browser profile name')
    return { action: 'profile-add', name: value.name.trim() }
  }
  if (value.action === 'profile-delete') {
    if (!identifier(value.profileId)) throw new Error('Invalid browser profile')
    return { action: 'profile-delete', profileId: value.profileId }
  }
  if (value.action === 'native' && !['stop', 'hardReload', 'devtools', 'clearCookies', 'clearCache', 'popout', 'recordingStart', 'recordingStop', 'recordingStatus'].includes(value.command))
    throw new Error('Unsupported local browser command')
  if (!identifier(value.tabId)) throw new Error('Invalid browser tab')
  if (value.action === 'native') {
    return { action: 'native', tabId: value.tabId, command: value.command }
  }
  if (value.action === 'configure') {
    const result = { action: 'configure', tabId: value.tabId }
    if (value.zoom !== undefined) {
      if (!Number.isFinite(value.zoom) || value.zoom < 0.25 || value.zoom > 5) throw new Error('Invalid browser zoom')
      result.zoom = value.zoom
    }
    if (value.colorScheme !== undefined) {
      if (!['system', 'light', 'dark'].includes(value.colorScheme)) throw new Error('Invalid browser appearance')
      result.colorScheme = value.colorScheme
    }
    if (value.viewport !== undefined) {
      const size = value.viewport
      if (size !== null && (!size || !Number.isInteger(size.width) || !Number.isInteger(size.height) ||
        size.width < 240 || size.width > 3840 || size.height < 240 || size.height > 2160)) throw new Error('Invalid browser viewport')
      result.viewport = size === null ? null : { width: size.width, height: size.height }
    }
    return result
  }
  if (value.action === 'navigate') {
    if (typeof value.to !== 'string' || value.to.length > 4096) throw new Error('Invalid browser URL')
    return { action: 'navigate', tabId: value.tabId, to: value.to }
  }
  return { action: value.action, tabId: value.tabId }
}

/** BrowserManager owns tabs; main owns every guest and its native identifier. */
function createHostedBrowser({ window, browserNative, request, isCurrent, onError = () => {}, onChanged = () => {}, onFocusAddress = () => {} }) {
  const contexts = new Map()
  const views = new Map()
  const published = new Map()
  let disposed = false
  let pending = null
  let timer = null
  let visible = null
  let parking = null
  let tail = Promise.resolve()
  let requested = 0
  let applied = 0
  const alive = () => !disposed && isCurrent() && !window.isDestroyed()
  // Electron 33 can retain an unavailable surface. A real resize allocates it again.
  const resizeSurface = (view, bounds) => {
    view.setBounds({ ...bounds, width: bounds.width + 1 })
    view.setBounds(bounds)
  }
  const refreshParkedSurface = (entry) => {
    if (!alive() || entry.closed || entry.parent !== parking) return
    const { width, height } = entry.viewport ?? entry.bounds ?? { width: 1280, height: 720 }
    // This happens when a native view first loads while hidden. Resizing
    // allocates the surface without showing a window or disabling
    // Chromium's background timer throttling.
    resizeSurface(entry.view, { x: 0, y: 0, width, height })
  }
  const detach = (entry) => {
    if (entry && !entry.closed && !entry.view.webContents.isDestroyed() && alive()) {
      // Electron 33 cannot capture a detached or invisible WebContentsView.
      // A never-shown window keeps its compositor alive without displaying it.
      // The parking window can close before the hosted renderer during app quit.
      if (parking?.isDestroyed()) return
      parking ??= browserNative.createParkingWindow()
      const { width, height } = entry.viewport ?? entry.bounds ?? { width: 1280, height: 720 }
      const current = parking.getContentBounds()
      if (width > current.width || height > current.height)
        parking.setContentSize(Math.max(width, current.width), Math.max(height, current.height))
      if (entry.viewport) void browserNative.layoutViewport(entry.view.webContents.id, {
        viewport: entry.viewport, zoom: 1, width, height,
      }).catch(onError)
      if (entry.parent && !entry.parent.isDestroyed()) entry.parent.contentView.removeChildView(entry.view)
      parking.contentView.addChildView(entry.view)
      entry.parent = parking
      entry.view.setBounds({ x: 0, y: 0, width, height })
      entry.view.setVisible(true)
    }
  }
  const remove = (key, entry) => {
    if (visible === key) visible = null
    if (entry.parent && !entry.parent.isDestroyed()) entry.parent.contentView.removeChildView(entry.view)
    views.delete(key)
    entry.closed = true
    if (!entry.view.webContents.isDestroyed()) entry.view.webContents.close()
  }
  const flushReport = (entry) => {
    const action = entry.pendingReport
    entry.pendingReport = null
    const pending = Promise.resolve().then(async () => {
      if (alive() && !entry.closed) await request({ ...entry.scope, action })
    }).catch(onError)
    entry.report = pending
    void pending.then(() => {
      entry.report = null
      if (entry.pendingReport && alive() && !entry.closed) flushReport(entry)
    })
    return pending
  }
  const report = (entry, error) => {
    const wc = entry.view.webContents
    if (!alive() || entry.closed || wc.isDestroyed()) return
    // Never accept reports or guest ids from hosted JavaScript.
    const actualUrl = wc.getURL()
    const initialLoading = (!actualUrl || actualUrl === 'about:blank') && entry.initialUrl && entry.initialUrl !== 'about:blank'
    if (actualUrl && actualUrl !== 'about:blank') entry.initialUrl = null
    const action = { action: 'report', tabId: entry.tabId, webContentsId: wc.id,
      url: initialLoading ? entry.initialUrl : actualUrl, title: wc.getTitle(), loading: wc.isLoading() || !!initialLoading,
      canGoBack: wc.canGoBack(), canGoForward: wc.canGoForward(),
      ...(error ? { error: String(error).slice(0, 1000) } : {}) }
    // At most one request and one latest report per guest. Page title/loading
    // events can be arbitrarily frequent; do not queue one request per event.
    entry.pendingReport = action
    return entry.report ?? flushReport(entry)
  }
  const synchronize = async (data) => {
    if (!alive()) return
    if (!Array.isArray(data?.contexts)) throw new Error('Invalid native browser state')
    const wanted = new Set()
    const nextContexts = new Map()
    for (const input of data.contexts) {
      const scope = browserScope(input)
      if (!Array.isArray(input.tabs)) throw new Error('Invalid native browser tabs')
      nextContexts.set(contextKey(scope), { ...scope, tabs: input.tabs, activeTabId: input.activeTabId ?? null,
        profiles: input.profiles, defaults: input.defaults, history: input.history })
      for (const tab of input.tabs) {
        if (!identifier(tab.id)) throw new Error('Invalid native browser tab')
        wanted.add(tabKey(scope, tab.id))
      }
    }
    // Release closed tabs before applying the cap to their replacements.
    for (const [key, entry] of views) if (!wanted.has(key)) remove(key, entry)
    contexts.clear()
    for (const [key, context] of nextContexts) contexts.set(key, context)
    for (const input of contexts.values()) {
      const scope = browserScope(input)
      for (const tab of input.tabs) {
        const key = tabKey(scope, tab.id)
        let entry = views.get(key)
        if (entry && entry.partition !== tab.partition) {
          remove(key, entry)
          entry = null
        }
        if (entry) {
          if (tab.recording && !entry.recordingPending && Date.now() - (entry.recordingCheckedAt ?? 0) >= 2000) {
            entry.recordingCheckedAt = Date.now()
            // A completed native recording may stop while the panel is hidden.
            // Reuse the scoped manager action; the next snapshot publishes it.
            entry.recordingPending = request({ ...scope, action: { action: 'native', tabId: tab.id, command: 'recordingStatus' } })
              .catch(onError).finally(() => { entry.recordingPending = null })
          }
          continue
        }
        if (views.size >= 48) throw new Error('Close an unused local browser tab before opening another')
        const view = await browserNative.createView(window.webContents, tab.partition, () => {
          if (!alive() || visible !== key || views.get(key)?.view !== view) return
          window.webContents.focus()
          onFocusAddress(scope, tab.id)
        })
        if (!alive()) { view.webContents.close(); return }
        view.setBounds({ x: 0, y: 48, width: 1280, height: 720 })
        entry = { view, scope, tabId: tab.id, partition: tab.partition,
          initialUrl: tab.url, closed: false, report: null, pendingReport: null }
        views.set(key, entry)
        detach(entry)
        const wc = view.webContents
        // Electron focuses a native view when its main frame commits a navigation in the
        // active window, so an agent's preview_open, a reload or a dev server's reload took
        // the keyboard from the workspace mid-sentence (11-12). Only a navigation the person
        // started from this panel may take it; any other gives it straight back.
        wc.on('did-start-navigation', (details) => {
          if (!details?.isMainFrame || details.isSameDocument) return
          entry.returnFocus = !wc.isFocused() && window.webContents.isFocused() &&
            Date.now() - (entry.personNavigatedAt ?? 0) > PERSON_NAVIGATION_MS
        })
        wc.on('focus', () => {
          if (!entry.returnFocus) return
          entry.returnFocus = false
          if (alive() && !entry.closed) window.webContents.focus()
        })
        for (const event of ['did-navigate', 'did-stop-loading']) wc.on(event, () => { entry.returnFocus = false })
        if (tab.zoom !== undefined || tab.colorScheme !== undefined || tab.viewport !== undefined)
          await browserNative.command(wc.id, 'Freebuff.browser', { command: 'configure',
            zoom: tab.zoom, colorScheme: tab.colorScheme, viewport: tab.viewport })
        if (!alive() || entry.closed) return
        wc.on('did-finish-load', () => refreshParkedSurface(entry))
        for (const event of ['did-start-loading', 'did-stop-loading', 'did-navigate', 'did-navigate-in-page', 'page-title-updated'])
          wc.on(event, () => report(entry))
        wc.on('did-fail-load', (_event, code, message, _url, mainFrame) => {
          if (mainFrame && code !== -3) report(entry, message)
        })
        // Navigation is non-blocking. Register the guest while it loads so an
        // agent can use it even when its Browser panel is not currently visible.
        if (alive() && !entry.closed)
          await browserNative.command(wc.id, 'Freebuff.browser', { command: 'navigate', to: tab.url })
        await report(entry)
      }
    }
    for (const [key, context] of contexts) {
      const value = snapshot(context)
      const serialized = JSON.stringify(value)
      if (published.get(key)?.serialized !== serialized) {
        published.set(key, { serialized, scope: browserScope(context) })
        onChanged(browserScope(context), value)
      }
    }
    for (const [key, previous] of published) if (!contexts.has(key)) {
      onChanged(previous.scope, { tabs: [], activeTabId: null })
      published.delete(key)
    }
  }
  const apply = (data, version) => {
    const next = tail.catch(() => {}).then(async () => {
      if (version < applied) return
      applied = version
      await synchronize(data)
    })
    tail = next
    return next
  }
  const refresh = () => {
    if (!pending) {
      const version = ++requested
      pending = request({}).then((data) => apply(data, version)).catch((error) => { onError(error); throw error })
        .finally(() => { pending = null })
    }
    return pending
  }
  const snapshot = (scope) => {
    const context = contexts.get(contextKey(scope))
    if (!context) return { tabs: [], activeTabId: null }
    return { activeTabId: context.activeTabId,
      ...(context.profiles ? { profiles: context.profiles.map(({ id, name }) => ({ id, name })) } : {}),
      ...(context.defaults ? { defaults: { profileId: context.defaults.profileId, zoom: context.defaults.zoom,
        colorScheme: context.defaults.colorScheme, viewport: context.defaults.viewport } } : {}),
      ...(context.history ? { history: context.history.map(({ url, title }) => ({ url, title })) } : {}),
      tabs: context.tabs.map((tab) => ({
      id: tab.id, url: tab.url, title: tab.title, loading: tab.loading,
      canGoBack: tab.canGoBack, canGoForward: tab.canGoForward,
      ...(tab.error ? { error: tab.error } : {}),
      ...(typeof tab.reveal === 'number' ? { reveal: tab.reveal } : {}),
      ...(tab.profileId !== undefined ? { profileId: tab.profileId } : {}),
      ...(tab.incognito !== undefined ? { incognito: tab.incognito } : {}),
      ...(tab.zoom !== undefined ? { zoom: tab.zoom } : {}),
      ...(tab.colorScheme !== undefined ? { colorScheme: tab.colorScheme } : {}),
      ...(tab.viewport !== undefined ? { viewport: tab.viewport } : {}),
      ...(tab.recording !== undefined ? { recording: tab.recording } : {}),
    })) }
  }
  return {
    start() {
      if (timer) return
      void refresh().catch(() => {})
      timer = setInterval(() => { if (alive()) void refresh().catch(() => {}) }, 1000)
      timer.unref?.()
    },
    async snapshot(input) {
      const scope = browserScope(input)
      await refresh()
      if (!alive()) throw new Error('Workspace closed during browser request')
      if (!contexts.has(contextKey(scope))) {
        const version = ++requested
        await apply(await request({ ...scope, action: { action: 'status' } }), version)
      }
      if (!alive()) throw new Error('Workspace closed during browser request')
      return snapshot(scope)
    },
    async action(input, revalidate = async () => {}) {
      const scope = browserScope(input)
      const action = browserAction(input.action)
      if (action.action === 'navigate' || (action.action === 'native' && action.command === 'hardReload')) {
        const entry = views.get(tabKey(scope, action.tabId))
        if (entry) entry.personNavigatedAt = Date.now()
      }
      if (action.action === 'profile-delete') {
        await refresh()
        const profile = contexts.get(contextKey(scope))?.profiles?.find(profile => profile.id === action.profileId)
        if (!alive() || !profile || profile.id === 'default') throw new Error('Choose a browser profile')
        if (!await browserNative.confirmDeleteProfile(window.webContents, profile.name)) return snapshot(scope)
        await revalidate()
        if (!alive()) throw new Error('Workspace closed during browser request')
      }
      if (action.action === 'native' && action.command === 'clearCookies') {
        await refresh()
        const entry = views.get(tabKey(scope, action.tabId))
        if (!alive() || !entry) throw new Error('This local browser tab is unavailable')
        if (!await browserNative.confirmClearCookies(window.webContents, entry.view.webContents.id)) return snapshot(scope)
        await revalidate()
        if (!alive() || views.get(tabKey(scope, action.tabId)) !== entry) throw new Error('This local browser tab is unavailable')
      }
      const version = ++requested
      const result = await request({ ...scope, action })
      await apply(result, version)
      if (!alive()) throw new Error('Workspace closed during browser request')
      if (action.action === 'native' && action.command === 'recordingStop') {
        const entry = views.get(tabKey(scope, action.tabId))
        if (entry) browserNative.revealRecording(window.webContents, entry.view.webContents.id)
      }
      return snapshot(scope)
    },
    async data(input, assertCurrent = () => {}, revalidate = async () => {}) {
      const scope = browserScope(input)
      if (!identifier(input.tabId)) throw new Error('Invalid browser tab')
      const key = tabKey(scope, input.tabId)
      let entry
      const guard = () => {
        assertCurrent()
        if (!alive() || !entry || entry.closed || views.get(key) !== entry)
          throw new Error('This local browser tab is unavailable')
      }
      const authorize = async () => {
        await revalidate()
        assertCurrent()
        const version = ++requested
        await apply(await request({ ...scope, action: { action: 'status' } }), version)
        if (entry) guard()
      }
      await authorize()
      entry = views.get(key)
      guard()
      const result = await browserNative.dataForGuest(window.webContents, entry.view.webContents.id, input.request, guard, authorize)
      guard()
      return result
    },
    layout(input) {
      const scope = browserScope(input)
      if (!identifier(input.tabId)) throw new Error('Invalid browser tab')
      const key = tabKey(scope, input.tabId)
      const entry = views.get(key)
      const revision = entry ? (entry.layoutRevision = (entry.layoutRevision ?? 0) + 1) : 0
      if (input.bounds === null) {
        if (input.occluded === true && alive() && entry && visible === key && !entry.view.webContents.isDestroyed()) {
          // Native views paint above DOM menus. Capture before parking, then
          // let the renderer place the still image below its menu. No file is saved.
          const capture = Promise.resolve().then(() => entry.view.webContents.capturePage())
          return capture.then(image => {
            if (!alive() || entry.closed || views.get(key) !== entry || visible !== key || entry.layoutRevision !== revision) return
            const result = image.isEmpty() ? undefined : { image: image.resize({ width: entry.bounds.width }).toDataURL() }
            detach(entry)
            visible = null
            return result
          }, () => {
            if (alive() && visible === key && entry.layoutRevision === revision) { detach(entry); visible = null }
          })
        }
        detach(entry)
        if (visible === key) visible = null
        return
      }
      if (!alive() || !entry) throw new Error('This local browser tab is unavailable')
      const bounds = input.bounds
      if (!bounds || !['x', 'y', 'width', 'height'].every((name) => Number.isFinite(bounds[name])) ||
        bounds.x < 0 || bounds.y < 48 || bounds.width < 1 || bounds.height < 1)
        throw new Error('Invalid browser bounds')
      const zoom = window.webContents.getZoomFactor()
      const content = window.getContentBounds()
      const x = Math.round(bounds.x * zoom), y = Math.max(48, Math.round(bounds.y * zoom))
      const width = Math.min(Math.round(bounds.width * zoom), content.width - x)
      const height = Math.min(Math.round(bounds.height * zoom), content.height - y)
      if (width < 1 || height < 1) { detach(entry); return }
      const viewport = contexts.get(contextKey(scope))?.tabs.find(tab => tab.id === input.tabId)?.viewport
      if (visible && visible !== key) detach(views.get(visible))
      visible = key
      // Stays set until a resize runs after the metrics apply, so a layout that
      // supersedes this one before then still repairs the surface.
      if (entry.viewport?.width !== viewport?.width || entry.viewport?.height !== viewport?.height) entry.surfaceStale = true
      entry.viewport = viewport
      // A fixed page fits the panel, so the hosted UI's `scroll` (sent for
      // Desktops that panned one) has nothing to move.
      const viewportLayout = viewport ? { viewport, zoom, width: width / zoom, height: height / zoom } : { viewport: null }
      entry.view.setBounds({ x, y, width, height })
      entry.bounds = { width, height }
      // Re-adding a view that is already shown hides and shows its page, which
      // the page sees as a visibilitychange on every resize.
      if (entry.parent !== window) {
        if (entry.parent && !entry.parent.isDestroyed()) entry.parent.contentView.removeChildView(entry.view)
        window.contentView.addChildView(entry.view)
        entry.parent = window
      }
      entry.view.setVisible(true)
      const shown = browserNative.layoutViewport(entry.view.webContents.id, viewportLayout)
      if (!entry.surfaceStale) return shown
      // On Linux the panel went black after a viewport change until the panel
      // itself was resized: the metrics override lands after the last real
      // resize and leaves the old surface. Resize once the metrics apply; never per frame.
      return shown.then(() => {
        if (!alive() || entry.closed || visible !== key || entry.layoutRevision !== revision) return
        resizeSurface(entry.view, { x, y, width, height })
        entry.surfaceStale = false
      })
    },
    close() {
      disposed = true
      clearInterval(timer)
      for (const [key, entry] of views) remove(key, entry)
      if (parking && !parking.isDestroyed()) parking.destroy()
      contexts.clear()
    },
  }
}

module.exports = { createHostedBrowser, browserScope, browserAction }
