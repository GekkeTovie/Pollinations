const { surfaceWindow } = require('./surface-window.cjs')

// Main owns the handoff until its workspace has hydrated and subscribed. A macOS
// main window can be closed while a pop-out keeps running, or still be reloading.
function installFileNavigation({ ipcMain, getMainWindow, openMainWindow, focusApp }) {
  let pending = null
  let receiver = null
  const disconnect = () => {
    receiver?.removeListener('did-start-loading', disconnect)
    receiver?.removeListener('destroyed', disconnect)
    receiver = null
  }
  const flush = () => {
    const win = getMainWindow()
    if (!pending || !win || win.isDestroyed() || receiver !== win.webContents) return
    const request = pending
    pending = null
    win.webContents.send('window:openFile', request)
  }

  ipcMain.on('window:fileNavigationReady', ({ sender }, listening) => {
    if (sender !== getMainWindow()?.webContents) return
    disconnect()
    if (!listening) return
    receiver = sender
    sender.once('did-start-loading', disconnect)
    sender.once('destroyed', disconnect)
    flush()
  })

  ipcMain.handle('window:openFile', async (_event, request) => {
    if (!request || !['threadId', 'projectPath', 'path'].every(
      (key) => typeof request[key] === 'string' && request[key].length > 0,
    )) return false
    const location = request.location
    if (location && (!Number.isSafeInteger(location.line) || location.line < 1 ||
      ['column', 'endLine'].some((key) => location[key] !== undefined &&
        (!Number.isSafeInteger(location[key]) || location[key] < 1)))) return false

    // A later click supersedes a citation still waiting for the main renderer.
    pending = request
    if (!getMainWindow() || getMainWindow().isDestroyed()) await openMainWindow()
    const win = getMainWindow()
    if (!win || win.isDestroyed()) return false
    surfaceWindow({ mainWindow: win, threadWindows: new Map(), focusApp })
    flush()
    return true
  })
}

module.exports = { installFileNavigation }
