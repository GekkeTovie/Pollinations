'use strict'

const path = require('node:path').posix

const FULL_DISK_ACCESS_SETTINGS_URL =
  'x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles'

/** Use the running bundle, not app.getName(): dev calls itself Freebuff inside Electron.app. */
function macAppBundle(execPath, platform = process.platform) {
  if (platform !== 'darwin' || !path.isAbsolute(execPath)) return null
  const macOS = path.dirname(execPath)
  const contents = path.dirname(macOS)
  const bundle = path.dirname(contents)
  if (
    path.basename(macOS) !== 'MacOS' ||
    path.basename(contents) !== 'Contents' ||
    !bundle.endsWith('.app')
  )
    return null
  return { path: bundle, name: path.basename(bundle, '.app') }
}

module.exports = { FULL_DISK_ACCESS_SETTINGS_URL, macAppBundle }
