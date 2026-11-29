// A native close event must be prevented synchronously. The renderer then asks in the
// app's own dialog, and only its matching answer may replay the original close/quit.
function createCloseGuard({ ipcMain, isTrusted }) {
  const ready = new WeakSet()
  let sequence = 0
  let pending = null
  let askingFallback = false

  ipcMain.on('close:ready', (event, value) => {
    if (!isTrusted(event)) return
    if (value === true) ready.add(event.sender)
    else {
      ready.delete(event.sender)
      if (pending?.sender === event.sender) pending.clear()
    }
  })
  ipcMain.on('close:answer', (event, id, accepted) => {
    if (!isTrusted(event) || !pending || pending.sender !== event.sender || pending.id !== id) return
    const request = pending
    request.clear()
    if (accepted === true) request.proceed()
  })

  return {
    request(win, kind, proceed, fallback) {
      if (pending || askingFallback) return
      const sender = win?.webContents
      if (!win || win.isDestroyed() || sender.isDestroyed() || sender.isCrashed?.() ||
        sender.isLoadingMainFrame?.() || !ready.has(sender)) {
        askingFallback = true
        let accepted = false
        try { accepted = fallback() } finally { askingFallback = false }
        if (accepted) proceed()
        return
      }
      const clear = () => {
        sender.removeListener('destroyed', unavailable)
        sender.removeListener('did-start-loading', unavailable)
        sender.removeListener('render-process-gone', unavailable)
        pending = null
      }
      const unavailable = () => {
        ready.delete(sender)
        clear()
      }
      pending = { id: ++sequence, sender, proceed, clear }
      sender.once('destroyed', unavailable)
      sender.once('did-start-loading', unavailable)
      sender.once('render-process-gone', unavailable)
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()
      sender.send('close:request', { id: pending.id, kind })
    },
  }
}

// macOS gives a fullscreen window a Space of its own. Hiding the window leaves that Space behind
// as a black screen until the Dock shows the window again, so leave fullscreen first and hide
// once the exit animation ends. `leaving` covers a second close during that animation, when the
// window may no longer report fullscreen and a plain hide would strand the Space after all.
const leaving = new WeakSet()
function hideWindow(win, platform) {
  if (leaving.has(win)) return
  if (platform !== 'darwin' || !win.isFullScreen?.()) { win.hide(); return }
  leaving.add(win)
  win.once('leave-full-screen', () => {
    leaving.delete(win)
    if (!win.isDestroyed()) win.hide()
  })
  win.setFullScreen(false)
}

// Off mac, closing the main window is a quit. While a sponsored run is in flight (`keepRunning`)
// that quit would end an advertiser's run for good, and in a week of runs 51 of 56 app quits that
// did were Windows users closing the window by reflex. So on Windows the close minimises to the
// taskbar instead: Desktop has no tray, and a hidden window would leave nothing to click. A real
// quit (File > Quit) still goes through the quit confirmation.
function guardMainWindowClose(win, { platform, isQuitting, requestQuit, keepRunning = () => false }) {
  win.on('close', event => {
    if (isQuitting()) return
    event.preventDefault()
    if (platform === 'darwin') hideWindow(win, platform)
    else if (platform === 'win32' && keepRunning()) win.minimize()
    else requestQuit(win)
  })
}

module.exports = { createCloseGuard, guardMainWindowClose, hideWindow }
