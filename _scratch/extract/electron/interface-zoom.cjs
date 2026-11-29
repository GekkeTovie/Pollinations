const PRESETS = require('./interface-zoom-presets.json')

// Main owns this machine-local preference: renderer origins change port between
// launches, and Chromium's per-origin zoom does not survive that reliably.
function createInterfaceZoom({ file, fs, platform = process.platform, isAppUrl }) {
  let value = 100
  let saved = null
  try { saved = fs.readFileSync(file, 'utf8') } catch {}
  if (PRESETS.includes(Number(saved))) value = Number(saved)
  // A size no preset has (a half-written save, a hand edit, an older build's zoom level) is set
  // aside as `interface-zoom.invalid` and the window opens at 100%.
  else if (typeof saved === 'string') try { fs.renameSync(file, `${file}.invalid`) } catch {}
  const windows = new Set()

  function apply(win) {
    if (win.isDestroyed() || win.webContents.isDestroyed()) return
    win.webContents.setZoomFactor(value / 100)
    // Native decorations use device-independent window pixels, not zoomed CSS
    // pixels. Keep their center on the 48px app tab row at every preset.
    if (platform === 'darwin') {
      win.setWindowButtonPosition({ x: Math.round(17 * value / 100), y: Math.round(24 * value / 100 - 7) })
    } else if (platform === 'win32') {
      win.setTitleBarOverlay({ height: Math.round(48 * value / 100) })
    }
    win.webContents.send('interface-zoom', value)
  }

  function set(next) {
    if (!PRESETS.includes(next)) throw new Error('Invalid interface size')
    if (next === value) return value
    // An atomic, tiny preference write; a failed save leaves the old setting in
    // place and rejects the settings IPC rather than claiming it was remembered.
    fs.writeFileSync(`${file}.tmp`, String(next))
    fs.renameSync(`${file}.tmp`, file)
    value = next
    for (const win of windows) apply(win)
    return value
  }

  function step(direction) {
    return set(PRESETS[Math.max(0, Math.min(PRESETS.length - 1, PRESETS.indexOf(value) + direction))])
  }

  function command(action) {
    try {
      return action === 'reset' ? set(100) : step(action === 'in' ? 1 : -1)
    } catch (error) {
      console.warn('Could not save interface size:', error)
      return value
    }
  }

  return {
    get: () => value,
    set,
    command,
    attach(win) {
      windows.add(win)
      win.once('closed', () => windows.delete(win))
      win.webContents.on('did-finish-load', () => {
        if (isAppUrl(win.webContents.getURL())) apply(win)
      })
      win.webContents.on('zoom-changed', (event, direction) => {
        event.preventDefault()
        if (isAppUrl(win.webContents.getURL())) command(direction)
      })
    },
    trusted(event) {
      return event.senderFrame === event.sender.mainFrame &&
        isAppUrl(event.senderFrame?.url) &&
        [...windows].some((win) => !win.isDestroyed() && win.webContents === event.sender)
    },
  }
}

module.exports = { createInterfaceZoom }
