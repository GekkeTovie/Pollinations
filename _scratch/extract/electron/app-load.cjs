'use strict'

/**
 * Electron can reject an app navigation with ERR_ABORTED from the still-loading data: splash,
 * even while the app navigation continues. See freebuff#1481.
 */
function onOrigin(candidate, url) {
  if (typeof candidate !== 'string') return false
  try {
    return candidate.startsWith(new URL(url).origin)
  } catch {
    return false
  }
}

function isSupersededLoad(err, url) {
  return err?.errno === -3 && typeof err.url === 'string' && !onOrigin(err.url, url)
}

function settleLoad(wc, url) {
  if (!wc.isLoading() && onOrigin(wc.getURL(), url)) return Promise.resolve()

  return new Promise((resolve, reject) => {
    const cleanup = () => {
      wc.removeListener('did-finish-load', onFinish)
      wc.removeListener('did-fail-load', onFail)
      wc.removeListener('destroyed', onDestroyed)
    }
    const settle = (error) => {
      cleanup()
      if (error) reject(error)
      else resolve()
    }
    const onFinish = () => settle()
    const onFail = (event, code, desc, validatedURL, isMainFrame) => {
      if (!isMainFrame || !onOrigin(validatedURL, url)) return
      settle(Object.assign(
        new Error(`${desc} (${code}) loading '${validatedURL}'`),
        { errno: code, code: desc, url: validatedURL },
      ))
    }
    const onDestroyed = () => settle(new Error('window closed while loading ' + url))

    wc.on('did-finish-load', onFinish)
    wc.on('did-fail-load', onFail)
    wc.on('destroyed', onDestroyed)
  })
}

async function loadAppURL(win, url) {
  try {
    await win.loadURL(url)
    return
  } catch (err) {
    if (!isSupersededLoad(err, url)) throw err
  }

  await settleLoad(win.webContents, url)
}

module.exports = { loadAppURL }
