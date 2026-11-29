'use strict'

const path = require('node:path')
const fs = require('node:fs/promises')
const crypto = require('node:crypto')
const PARTITION = /^(persist:)?freebuff-browser-[a-z0-9-]{1,100}$/
const allowedUrl = (raw) => {
  if (raw === 'about:blank') return true
  try {
    const u = new URL(raw)
    return (
      ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password
    )
  } catch {
    return false
  }
}

/** Main owns guest identity. A page URL is never evidence of authorization. */
function createBrowserNative({
  app,
  BrowserWindow,
  WebContentsView,
  session,
  dialog,
  ipcMain,
  shell,
  isAppUrl,
  getBun,
  discoverBrowserProfiles,
}) {
  const guests = new Map()
  const sessions = new Set()
  const partitionBySession = new WeakMap()
  const captures = new Map()
  const mirrors = new Map()
  const parkingWindows = new WeakSet()
  let extensionManager, dataManager
  const prepared = new Map()
  function extensions() {
    return (extensionManager ??=
      require('./browser-extensions.cjs').createBrowserExtensions({
        storageRoot: path.join(app.getPath('userData'), 'browser-extensions'),
      }))
  }
  function prepare(partition) {
    if (typeof partition !== 'string' || !PARTITION.test(partition))
      throw new Error('Invalid browser profile.')
    if (!partition.startsWith('persist:')) return Promise.resolve()
    if (!prepared.has(partition)) {
      const pending = extensions()
        .restore({ partition, browserSession: setupSession(partition) })
        .catch(() => {
          prepared.delete(partition)
          throw new Error(
            'Could not restore this profile’s extensions. Try again.',
          )
        })
      prepared.set(partition, pending)
    }
    return prepared.get(partition)
  }
  function get(id) {
    const state = guests.get(id)
    if (!state || state.wc.isDestroyed())
      throw new Error('Not a registered browser guest.')
    return state
  }
  const permitted = (url) => allowedUrl(url) && !isAppUrl(url)
  function setupSession(partition) {
    const ses = session.fromPartition(partition)
    if (sessions.has(partition)) return ses
    sessions.add(partition)
    partitionBySession.set(ses, partition)
    ses.setPermissionCheckHandler(
      (_wc, permission) => permission === 'clipboard-sanitized-write',
    )
    ses.setPermissionRequestHandler(
      async (wc, permission, callback, details) => {
        if (permission === 'clipboard-sanitized-write') return callback(true)
        if (
          !['media', 'notifications', 'geolocation', 'clipboard-read'].includes(
            permission,
          )
        )
          return callback(false)
        const origin = details?.requestingUrl || wc?.getURL() || 'This page'
        try {
          const result = await dialog.showMessageBox({
            type: 'question',
            buttons: ['Deny', 'Allow'],
            defaultId: 0,
            cancelId: 0,
            message: `Allow ${permission}?`,
            detail: origin,
          })
          callback(result.response === 1)
        } catch {
          callback(false)
        }
      },
    )
    return ses
  }
  function attach(host, wc, partition, managedView = false, onFocusAddress) {
    const state = {
      wc,
      host,
      partition,
      epoch: 0,
      zoom: 1,
      colorScheme: 'system',
      agentInputUntil: 0,
      managedView,
    }
    guests.set(wc.id, state)
    const navigation = (event, url) => {
      if (!permitted(url)) event.preventDefault()
    }
    wc.on('will-navigate', navigation)
    wc.on('will-redirect', navigation)
    wc.on('will-frame-navigate', (event) => {
      if (!permitted(event.url)) event.preventDefault()
    })
    wc.setWindowOpenHandler(({ url, disposition }) => {
      if (!permitted(url)) return { action: 'deny' }
      if (disposition === 'new-window')
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            width: 640,
            height: 760,
            autoHideMenuBar: true,
            webPreferences: {
              partition,
              sandbox: true,
              nodeIntegration: false,
              contextIsolation: true,
            },
          },
        }
      void wc.loadURL(url).catch(() => {})
      return { action: 'deny' }
    })
    wc.on('did-create-window', (window) => {
      window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      window.webContents.on('will-navigate', navigation)
      window.webContents.on('will-redirect', navigation)
      window.webContents.on('will-frame-navigate', (event) => {
        if (!permitted(event.url)) event.preventDefault()
      })
      wc.once('destroyed', () => {
        if (!window.isDestroyed()) window.close()
      })
    })
    wc.on('ipc-message', (_event, channel) => {
      if (
        channel === 'freebuff:browser-human' &&
        Date.now() > state.agentInputUntil
      ) {
        state.epoch++
        wc.send('freebuff:browser-controller', { controller: 'human' })
      }
    })
    wc.on('before-input-event', (_event, input) => {
      if (input.type === 'keyDown' && Date.now() > state.agentInputUntil) {
        state.epoch++
        if ((input.meta || input.control) && input.key.toLowerCase() === 'l') {
          _event.preventDefault()
          if (onFocusAddress) onFocusAddress()
          else host.send('browser:focus-address', wc.id)
        }
      }
    })
    wc.on('context-menu', (_event, params) => {
      const { Menu } = require('electron')
      const template = [
        { role: 'copy' },
        { role: 'paste' },
        { type: 'separator' },
        {
          label: 'Inspect element',
          click: () => {
            if (wc.debugger.isAttached()) wc.debugger.detach()
            wc.inspectElement(params.x, params.y)
          },
        },
      ]
      Menu.buildFromTemplate(template).popup({
        window: BrowserWindow.fromWebContents(host),
      })
    })
    wc.once('destroyed', () => {
      guests.delete(wc.id)
      const mirror = mirrors.get(wc.id)
      if (mirror && !mirror.isDestroyed()) mirror.close()
      void stopRecording(wc.id).catch(() => {})
      if (!partition.startsWith('persist:')) {
        void session
          .fromPartition(partition)
          .clearStorageData()
          .catch(() => {})
        sessions.delete(partition)
      }
    })
  }
  function showDialog(host, method, options) {
    const parent = BrowserWindow.fromWebContents?.(host)
    return parent ? dialog[method](parent, options) : dialog[method](options)
  }
  async function approveData(host, detail) {
    const importing = detail.action === 'import'
    const result = await showDialog(host, 'showMessageBox', {
      type: 'question', buttons: ['Cancel', importing ? 'Import' : 'Remove'], defaultId: 0, cancelId: 0,
      message: importing ? 'Import browser data into Freebuff?' : 'Remove this browser extension?',
      detail: importing
        ? `From ${detail.profile}. ${detail.cookies ? 'Signed-in sessions will be copied into this Freebuff browser profile. ' : ''}${detail.extensions ? `${detail.extensions} selected extension(s) will be installed. ` : ''}The source browser will not be changed.`
        : 'This removes the selected extension from this Freebuff browser profile.',
    })
    return result.response === 1
  }
  async function importCookieFile({ host, browserSession, assertCurrent, authorize }) {
    const result = await showDialog(host, 'showOpenDialog', {
      title: 'Import browser cookies (Netscape cookies.txt or JSON)',
      properties: ['openFile'], filters: [{ name: 'Cookies', extensions: ['txt', 'json'] }],
    })
    assertCurrent()
    if (result.canceled || !result.filePaths[0]) return null
    await authorize()
    const file = result.filePaths[0]
    if ((await fs.stat(file)).size > 5 * 1024 * 1024) throw new Error('Cookie file is too large.')
    const { parseCookies } = require('./browser-cookies.cjs')
    const cookies = parseCookies(await fs.readFile(file, 'utf8'))
    let imported = 0, skipped = 0
    for (const cookie of cookies) {
      assertCurrent()
      try { await browserSession.cookies.set(cookie); imported++ }
      catch { skipped++ }
    }
    assertCurrent()
    return { imported, skipped, warnings: [] }
  }
  function browserData() {
    return (dataManager ??= require('./browser-data.cjs').createBrowserData({
      getGuest: get, isAppUrl, getBun, extensions: extensions(), prepare,
      discover: discoverBrowserProfiles,
      importFile: importCookieFile,
      openExternal: (url) => shell.openExternal(url),
      showItemInFolder: (filePath) => shell.showItemInFolder(filePath),
      execPath: app.getPath('exe'),
    }))
  }
  function install() {
    ipcMain.handle('browser:prepare-profile', async (event, partition) => {
      if (
        !event.senderFrame ||
        event.senderFrame !== event.sender.mainFrame ||
        !isAppUrl(event.senderFrame.url)
      )
        throw new Error(
          'Browser profiles are only available in the Desktop app.',
        )
      await prepare(partition)
    })
    ipcMain.handle('browser:data', (event, request) => browserData().handle(event, request))
    app.on('web-contents-created', (_event, contents) => {
      contents.on('will-attach-webview', (event, preferences, params) => {
        if (
          !isAppUrl(contents.getURL()) ||
          !PARTITION.test(params.partition || '') ||
          !permitted(params.src)
        ) {
          event.preventDefault()
          return
        }
        setupSession(params.partition)
        preferences.preload = path.join(__dirname, 'browser-preload.cjs')
        preferences.nodeIntegration = false
        preferences.nodeIntegrationInSubFrames = false
        preferences.nodeIntegrationInWorker = false
        preferences.contextIsolation = true
        preferences.sandbox = true
        preferences.webSecurity = true
        preferences.allowRunningInsecureContent = false
      })
      contents.on('did-attach-webview', (_event, wc) => {
        const prefs = wc.getLastWebPreferences()
        const partition = prefs.partition ?? partitionBySession.get(wc.session)
        if (isAppUrl(contents.getURL()) && PARTITION.test(partition || ''))
          attach(contents, wc, partition)
      })
    })
  }

  async function popout(state) {
    const previous = mirrors.get(state.wc.id)
    if (previous && !previous.isDestroyed()) {
      previous.close()
      return { open: false }
    }
    const win = new BrowserWindow({
      width: 820,
      height: 640,
      alwaysOnTop: true,
      autoHideMenuBar: true,
      title: 'Freebuff Browser',
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    })
    mirrors.set(state.wc.id, win)
    await win.loadURL(
      'data:text/html;charset=utf-8,' +
        encodeURIComponent(
          '<html><body style="margin:0;background:#171717;display:grid;place-items:center;height:100vh"><img style="max-width:100%;max-height:100%"/><script>document.body.onclick=()=>{document.title="focus-browser"}</script></body></html>',
        ),
    )
    win.webContents.on('page-title-updated', (_e, title) => {
      if (title === 'focus-browser') {
        BrowserWindow.fromWebContents(state.host)?.show()
        state.wc.focus()
      }
    })
    let pending = false
    const timer = setInterval(async () => {
      if (
        pending ||
        win.isDestroyed() ||
        state.wc.isDestroyed() ||
        win.isMinimized()
      )
        return
      pending = true
      try {
        const image = await state.wc.capturePage()
        if (!win.isDestroyed())
          await win.webContents.executeJavaScript(
            `document.querySelector('img').src=${JSON.stringify(image.toDataURL())}`,
          )
      } catch {
      } finally {
        pending = false
      }
    }, 500)
    win.on('closed', () => {
      clearInterval(timer)
      mirrors.delete(state.wc.id)
    })
    return { open: true }
  }

  async function startRecording(state) {
    if (captures.has(state.wc.id))
      throw new Error('This tab is already recording.')
    const directory = path.join(app.getPath('userData'), 'browser-recordings')
    await fs.mkdir(directory, { recursive: true })
    const file = path.join(
      directory,
      `${Date.now()}-${crypto.randomUUID()}.webm`,
    )
    const window = new BrowserWindow({
      show: false,
      width: 1280,
      height: 720,
      webPreferences: {
        preload: path.join(__dirname, 'browser-recorder-preload.cjs'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
      },
    })
    let resolve, reject
    const done = new Promise((yes, no) => {
      resolve = yes
      reject = no
    })
    // A recording may end because its guest was destroyed before anyone awaits stop.
    done.catch(() => {})
    const entry = {
      window,
      file,
      done,
      resolve,
      reject,
      timer: null,
      bytes: 0,
      chunks: [],
      writing: false,
    }
    captures.set(state.wc.id, entry)
    const onData = async (event, payload) => {
      if (event.sender !== window.webContents) return
      if (payload.error) {
        reject(new Error(payload.error))
        return
      }
      try {
        const data = Buffer.from(payload.bytes)
        entry.bytes += data.length
        if (entry.bytes > 50 * 1024 * 1024)
          throw new Error('Recording exceeded 50 MiB.')
        entry.chunks.push(data)
        if (payload.final) {
          await fs.writeFile(file, Buffer.concat(entry.chunks), { mode: 0o600 })
          resolve({
            path: file,
            mimeType: 'video/webm',
            sizeBytes: entry.bytes,
          })
        }
      } catch (error) {
        reject(error)
      }
    }
    ipcMain.on('browser:recording-data', onData)
    window.once('closed', () => {
      ipcMain.removeListener('browser:recording-data', onData)
      clearInterval(entry.timer)
      reject(new Error('Recording window closed.'))
    })
    try {
      await window.loadFile(path.join(__dirname, 'browser-recorder.html'))
      entry.timer = setInterval(async () => {
        if (entry.writing || state.wc.isDestroyed() || window.isDestroyed())
          return
        entry.writing = true
        try {
          const image = await state.wc.capturePage()
          if (!window.isDestroyed())
            window.webContents.send(
              'browser:recording-frame',
              image
                .resize({ width: Math.min(1280, image.getSize().width) })
                .toDataURL(),
            )
        } catch {
        } finally {
          entry.writing = false
        }
      }, 200)
      // Bounded lifetime even when an agent forgets to stop.
      entry.deadline = setTimeout(() => {
        void stopRecording(state.wc.id).catch(() => {})
      }, 5 * 60_000)
      return { recording: true, path: file }
    } catch (error) {
      captures.delete(state.wc.id)
      window.destroy()
      throw error
    }
  }
  async function stopRecording(id) {
    const entry = captures.get(id)
    if (!entry) throw new Error('This tab is not recording.')
    if (!entry.stopping) {
      entry.stopping = true
      clearInterval(entry.timer)
      clearTimeout(entry.deadline)
      entry.window.webContents.send('browser:recording-stop')
    }
    let timer
    try {
      const result = await Promise.race([
        entry.done,
        new Promise((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('Recording finalization timed out.')),
            15000,
          )
        }),
      ])
      const state = guests.get(id)
      if (state) state.recordingPath = result.path
      return { ...result, recording: false }
    } finally {
      clearTimeout(timer)
      captures.delete(id)
      if (!entry.window.isDestroyed()) entry.window.destroy()
    }
  }

  async function command(id, method, params) {
    if (method === 'Freebuff.profile') {
      if (
        !PARTITION.test(params.partition || '') ||
        !params.partition.startsWith('persist:')
      )
        throw new Error('Invalid browser profile.')
      if ([...guests.values()].some((g) => g.partition === params.partition))
        throw new Error('Close this profile’s browser tabs before removing it.')
      if (dataManager?.isBusy(params.partition))
        throw new Error(
          'Wait for this profile’s import to finish before removing it.',
        )
      const ses = session.fromPartition(params.partition)
      await prepare(params.partition)
      await extensions().clear({
        partition: params.partition,
        browserSession: ses,
      })
      prepared.delete(params.partition)
      await ses.clearStorageData()
      await ses.clearCache()
      return { ok: true }
    }
    const state = get(id)
    const wc = state.wc
    if (method === 'Freebuff.verifyGuest') {
      if (params.partition !== state.partition)
        throw new Error('Browser profile does not match the registered guest.')
      return { ok: true }
    }
    if (method === 'Freebuff.beginAction') {
      wc.send('freebuff:browser-controller', { controller: 'agent' })
      return { epoch: state.epoch }
    }
    if (method === 'Freebuff.endAction') {
      wc.send('freebuff:browser-controller', { controller: 'none' })
      return { ok: true }
    }
    if (method !== 'Freebuff.browser')
      throw new Error('Unknown native browser method.')
    switch (params.command) {
      case 'navigate':
        state.epoch++
        if (params.to === 'back') {
          if (wc.canGoBack()) wc.goBack()
        } else if (params.to === 'forward') {
          if (wc.canGoForward()) wc.goForward()
        } else if (params.to === 'reload') wc.reload()
        else {
          if (!permitted(params.to)) throw new Error('Unsupported browser URL.')
          void wc.loadURL(params.to).catch(() => {})
        }
        return { ok: true }
      case 'stop':
        wc.stop()
        return { ok: true }
      case 'hardReload':
        wc.reloadIgnoringCache()
        return { ok: true }
      case 'devtools':
        if (wc.debugger.isAttached()) wc.debugger.detach()
        wc.openDevTools({ mode: 'detach' })
        return { ok: true }
      case 'clearCookies':
        await wc.session.clearStorageData()
        return { ok: true }
      case 'clearCache':
        await wc.session.clearCache()
        return { ok: true }
      case 'capture': {
        const directory = path.join(app.getPath('userData'), 'browser-captures')
        await fs.mkdir(directory, { recursive: true })
        const file = path.join(
          directory,
          `${Date.now()}-${crypto.randomUUID()}.png`,
        )
        const image = await wc.capturePage()
        await fs.writeFile(file, image.toPNG(), { mode: 0o600 })
        return { path: file, name: 'Browser annotation.png', kind: 'image' }
      }
      case 'popout':
        return popout(state)
      case 'recordingStatus':
        return { recording: captures.has(id), path: state.recordingPath }
      case 'recordingStart':
        return startRecording(state)
      case 'recordingStop':
        return stopRecording(id)
      case 'configure': {
        state.viewportLayoutKey = null
        if (params.zoom !== undefined) {
          if (
            !Number.isFinite(params.zoom) ||
            params.zoom < 0.25 ||
            params.zoom > 5
          )
            throw new Error('Invalid zoom.')
          wc.setZoomFactor(params.zoom)
          state.zoom = params.zoom
        }
        if (params.viewport !== undefined) {
          // Both calls replace the emulation, and its fit, until the next layout.
          state.inputScale = 1
          if (params.viewport === null) wc.disableDeviceEmulation()
          else {
            const { width, height } = params.viewport
            if (
              !Number.isInteger(width) ||
              !Number.isInteger(height) ||
              width < 240 ||
              width > 3840 ||
              height < 240 ||
              height > 2160
            )
              throw new Error('Invalid viewport.')
            wc.enableDeviceEmulation({
              screenPosition: 'desktop',
              screenSize: { width, height },
              deviceScaleFactor: 1,
              viewSize: { width, height },
              scale: 1,
            })
          }
        }
        if (params.colorScheme !== undefined) {
          if (!['system', 'light', 'dark'].includes(params.colorScheme))
            throw new Error('Invalid appearance.')
          if (wc.isDevToolsOpened())
            throw new Error(
              'Close DevTools before changing browser appearance.',
            )
          if (!wc.debugger.isAttached()) wc.debugger.attach('1.3')
          await wc.debugger.sendCommand('Emulation.setEmulatedMedia', {
            features:
              params.colorScheme === 'system'
                ? []
                : [{ name: 'prefers-color-scheme', value: params.colorScheme }],
          })
          state.colorScheme = params.colorScheme
        }
        return { ok: true }
      }
      case 'importBrowser': {
        const {
          discoverProfiles,
          importProfile,
        } = require('./browser-import.cjs')
        const profiles = await discoverProfiles()
        if (!profiles.length)
          throw new Error(
            'No supported browser profiles found. You can import a cookies.txt or JSON export instead.',
          )
        const choice = await dialog.showMessageBox({
          type: 'question',
          title: 'Import signed-in browser sessions',
          message:
            'Choose a browser profile to copy into this Freebuff profile.',
          detail:
            'Close the source browser first. This copies cookies once; it does not move passwords or change the source. Some sites may require signing in again. Safari requires Full Disk Access. Your OS may ask to unlock the browser’s encryption key.',
          buttons: ['Cancel', ...profiles.map((p) => p.label)],
          defaultId: 0,
          cancelId: 0,
        })
        if (!choice.response) return { canceled: true }
        try {
          return await importProfile({
            profile: profiles[choice.response - 1],
            bun: getBun(),
            browserSession: wc.session,
          })
        } catch (error) {
          throw new Error(
            `Browser import failed: ${error.code === 'EPERM' || error.code === 'EACCES' ? 'Allow Freebuff Full Disk Access in System Settings, then retry.' : error.message}`,
          )
        }
      }
      case 'importCookies': {
        const result = await dialog.showOpenDialog({
          title: 'Import browser cookies (Netscape cookies.txt or JSON)',
          properties: ['openFile'],
          filters: [{ name: 'Cookies', extensions: ['txt', 'json'] }],
        })
        if (result.canceled) return { canceled: true }
        const file = result.filePaths[0]
        if ((await fs.stat(file)).size > 5 * 1024 * 1024)
          throw new Error('Cookie file is too large.')
        const { parseCookies } = require('./browser-cookies.cjs')
        const cookies = parseCookies(await fs.readFile(file, 'utf8'))
        let imported = 0,
          skipped = 0
        for (const cookie of cookies) {
          try {
            await wc.session.cookies.set(cookie)
            imported++
          } catch {
            skipped++
          }
        }
        return { imported, skipped }
      }
      default:
        throw new Error('Unknown browser command.')
    }
  }
  function checkCommand(id, params, method) {
    const state = get(id)
    const epoch = params.__freebuffEpoch
    delete params.__freebuffEpoch
    if (epoch !== undefined && epoch !== state.epoch)
      throw new Error(
        'Browser action interrupted by human input. Read a fresh snapshot before continuing.',
      )
    if (method.startsWith('Input.')) {
      state.agentInputUntil = Date.now() + 100
      if (params.x !== undefined)
        state.wc.send('freebuff:browser-controller', {
          controller: 'agent',
          x: params.x,
          y: params.y,
        })
      // CDP turns CSS pixels into widget pixels without the emulation scale
      // that fits a fixed page (InputHandler::ScaleFactor), and the renderer
      // divides that scale out again.
      const scale = state.inputScale ?? 1
      if (scale !== 1 && Number.isFinite(params.x) && Number.isFinite(params.y)) {
        params.x *= scale
        params.y *= scale
      }
    }
    if (method === 'Page.navigate' && !permitted(params.url))
      throw new Error('Unsupported browser URL.')
  }
  async function dispatchKey(id, params) {
    const state = get(id)
    const modifiers = [
      [1, 'alt'],
      [2, 'control'],
      [4, 'meta'],
      [8, 'shift'],
    ]
      .filter(([mask]) => (params.modifiers ?? 0) & mask)
      .map(([, name]) => name)
    const keyCode = params.key.startsWith('Arrow')
      ? params.key.slice(5)
      : params.key
    const event = { keyCode, modifiers, skipIfUnhandled: true }
    // Native packets target the guest widget. Root CDP keyboard input can
    // otherwise hit the host composer while this webview is unfocused.
    if (params.type === 'keyUp')
      state.wc.sendInputEvent({ type: 'keyUp', ...event })
    else {
      state.wc.sendInputEvent({ type: 'keyDown', ...event })
      if (params.commands?.includes('selectAll')) {
        // Electron's editing command follows native focus, which may still be
        // in the address bar. Select inside this guest's focused editable instead.
        await state.wc.executeJavaScript(`(() => {
          let el = document.activeElement
          for (let inner; (inner = el?.shadowRoot?.activeElement ?? el?.contentDocument?.activeElement); ) el = inner
          if (el instanceof HTMLInputElement) HTMLInputElement.prototype.select.call(el)
          else if (el instanceof HTMLTextAreaElement) HTMLTextAreaElement.prototype.select.call(el)
          else document.execCommand('selectAll')
        })()`)
      }
      if (params.text)
        state.wc.sendInputEvent({
          type: 'char',
          ...event,
          keyCode: params.text,
        })
    }
    return {}
  }
  return {
    install,
    revealRecording(host, id) {
      const state = get(id)
      if (state.host !== host || !state.managedView) throw new Error('This browser tab belongs to another window.')
      if (state.recordingPath) shell.showItemInFolder(state.recordingPath)
    },
    async confirmClearCookies(host, id) {
      const state = get(id)
      if (state.host !== host || !state.managedView) throw new Error('This browser tab belongs to another window.')
      const result = await showDialog(host, 'showMessageBox', {
        type: 'question', buttons: ['Cancel', 'Clear site data'], defaultId: 0, cancelId: 0,
        message: 'Clear this browser profile’s site data?',
        detail: 'Cookies and site storage will be removed. Sites in this Freebuff browser profile will sign out.',
      })
      return result.response === 1
    },
    async confirmDeleteProfile(host, name) {
      const result = await showDialog(host, 'showMessageBox', {
        type: 'question', buttons: ['Cancel', 'Delete profile'], defaultId: 0, cancelId: 0,
        message: `Delete browser profile “${name}”?`,
        detail: 'Its cookies, site data and imported extensions will be removed.',
      })
      return result.response === 1
    },
    dataForGuest(host, id, request, assertCurrent, authorize) {
      const state = get(id)
      const guard = () => {
        assertCurrent()
        if (get(id) !== state || state.host !== host || !state.managedView)
          throw new Error('This browser tab belongs to another window.')
      }
      guard()
      return browserData().handleScoped(host, id, request, {
        assertCurrent: guard, authorize,
        approve: (detail) => approveData(host, detail),
      })
    },
    createParkingWindow: () => {
      const win = new BrowserWindow({ show: false, width: 1280, height: 720,
        frame: false, skipTaskbar: true, focusable: false,
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
      })
      win.setExcludedFromShownWindowsMenu?.(true)
      parkingWindows.add(win)
      return win
    },
    layoutViewport(id, layout) {
      const state = get(id)
      const wc = state.wc
      // Fit a fixed page's width to its panel and stretch its height to fill
      // the panel, so nothing is left blank and the page's own scrolling shows
      // the rest. Chromium maps pointer input through the emulation scale.
      // Panning cannot work here: on macOS a View parent does not clip an
      // oversized WebContentsView, and CDP's `viewport` crop only paints. It
      // ignores input, and it paints main-frame scrolling away.
      const next = (state.viewportLayoutPending ?? Promise.resolve()).catch(() => {}).then(async () => {
        if (wc.isDestroyed()) return
        if (!layout.viewport) {
          if (state.viewportLayoutActive && wc.debugger.isAttached())
            await wc.debugger.sendCommand('Emulation.clearDeviceMetricsOverride')
          state.viewportLayoutActive = false
          state.viewportLayoutKey = null
          state.inputScale = 1
          return
        }
        const { width } = layout.viewport
        const fit = Math.min(1, layout.width / width)
        const params = {
          width, height: Math.max(1, Math.floor(layout.height / fit)),
          deviceScaleFactor: 0, mobile: false, dontSetVisibleSize: true,
          scale: layout.zoom * fit,
        }
        const key = JSON.stringify(params)
        if (state.viewportLayoutKey === key && wc.debugger.isAttached()) return
        if (!wc.debugger.isAttached()) wc.debugger.attach('1.3')
        await wc.debugger.sendCommand('Emulation.setDeviceMetricsOverride', params)
        state.viewportLayoutActive = true
        state.viewportLayoutKey = key
        state.inputScale = params.scale
      })
      state.viewportLayoutPending = next
      return next
    },
    isParkingWindow: (win) => parkingWindows.has(win),
    // Main-created views use the same profiles, permissions and CDP registry as
    // Desktop's webviews. No renderer can supply a webContents or attach itself.
    createView: async (host, partition, onFocusAddress) => {
      if (!WebContentsView) throw new Error('Native browser views are unavailable')
      await prepare(partition)
      const view = new WebContentsView({ webPreferences: {
        session: setupSession(partition),
        preload: path.join(__dirname, 'browser-preload.cjs'),
        sandbox: true, contextIsolation: true, nodeIntegration: false,
        nodeIntegrationInSubFrames: false, nodeIntegrationInWorker: false,
        webSecurity: true, allowRunningInsecureContent: false,
      } })
      attach(host, view.webContents, partition, true, onFocusAddress)
      try {
        // A fresh WebContentsView has no RenderWidgetHost until its first page
        // loads. Electron 33 dereferences it in enable/disableDeviceEmulation,
        // including the normal viewport:null default. Initialize before the
        // hosted manager or its first report can configure this guest.
        await view.webContents.loadURL('about:blank')
        if (view.webContents.isDestroyed()) throw new Error('Browser view closed while initializing.')
        // The setup page is not a user visit. Drop it after the first real
        // navigation commits, before the hosted manager publishes Back state.
        const clearSetupHistory = (_event, url) => {
          if (url === 'about:blank') return
          view.webContents.navigationHistory.clear()
          view.webContents.removeListener('did-navigate', clearSetupHistory)
        }
        view.webContents.on('did-navigate', clearSetupHistory)
        return view
      } catch (error) {
        if (!view.webContents.isDestroyed()) view.webContents.close()
        throw error
      }
    },
    command,
    checkCommand,
    dispatchKey,
    isGuest: (id) => guests.has(id),
    isManagedView: (id) => guests.get(id)?.managedView === true,
    close: async () => {
      for (const id of captures.keys()) await stopRecording(id).catch(() => {})
      for (const win of mirrors.values()) if (!win.isDestroyed()) win.destroy()
    },
  }
}
module.exports = { createBrowserNative, PARTITION }
