// Runs outside the renderer: both the last memory sample and recovery must survive its death.
const HISTORY_FIELDS = ['loadedMessages', 'loadedCharacters', 'totalMessages', 'loadedThreads', 'renderedMessages']
const SAMPLE_MS = 15_000

function historyCounts(value) {
  const clean = {}
  for (const key of HISTORY_FIELDS) {
    const n = value?.[key]
    if (typeof n === 'number' && Number.isSafeInteger(n) && n >= 0) clean[key] = n
  }
  return clean
}

function watchRenderer(win, { app, dialog, isQuitting, isTrusted, reportCrash, reportHealth, beforeReload, now = Date.now,
  schedule = setInterval, cancel = clearInterval }) {
  let history = {}
  let historyAt
  let last
  let reportedAt = -Infinity
  let recovering = false
  let dead = false
  const sample = () => {
    if (dead || win.isDestroyed() || win.webContents.isDestroyed() || !isTrusted(win.webContents.getURL())) return
    if (last && now() - last.sampledAt < SAMPLE_MS) return
    try {
      const pid = win.webContents.getOSProcessId()
      const memory = app.getAppMetrics().find((p) => p.pid === pid)?.memory
      if (!memory) return
      const system = process.getSystemMemoryInfo?.()
      last = { sampledAt: now(), ...history,
        ...(historyAt === undefined ? {} : { historyAgeMs: now() - historyAt }),
        rendererWorkingSetKb: memory.workingSetSize,
        rendererPrivateKb: memory.privateBytes,
        systemFreeKb: system?.free, systemTotalKb: system?.total,
      }
      const interval = memory.workingSetSize >= 768 * 1024 ? 60_000 : 300_000
      if (now() - reportedAt >= interval) {
        reportedAt = now()
        reportHealth(last)
      }
    } catch { /* diagnostics never interrupts a window */ }
  }
  const timer = schedule(sample, SAMPLE_MS)
  timer?.unref?.()
  win.webContents.on('did-start-navigation', (_event, _url, inPlace, mainFrame) => {
    if (!mainFrame || inPlace) return
    dead = false
    history = {}
    historyAt = undefined
    last = undefined
  })
  // Counts can arrive while the page is booting. Do not erase them at finish-load.
  win.webContents.on('did-finish-load', sample)
  win.webContents.on('render-process-gone', async (_event, details) => {
    dead = true
    if (isQuitting() || win.isDestroyed() || details.reason === 'clean-exit') return
    reportCrash(`renderer ${details.reason} (exit ${details.exitCode})`, {
      ...(last ? { ...last, sampleAgeMs: now() - last.sampledAt } : {}), ...history,
      ...(historyAt === undefined ? {} : { historyAgeMs: now() - historyAt }),
    })
    if (recovering) return
    recovering = true
    try {
      const { response } = await dialog.showMessageBox(win, {
        type: 'error', title: 'Freebuff window stopped',
        message: details.reason === 'oom' ? 'This window ran out of memory.' : 'This window stopped unexpectedly.',
        detail: 'Reload the window to return to your conversation. Reloading does not restart the agent.',
        buttons: ['Reload window', 'Close window'], defaultId: 0, cancelId: 1, noLink: true,
      })
      if (isQuitting() || win.isDestroyed() || win.webContents.isDestroyed()) return
      if (response === 0) {
        beforeReload?.()
        win.webContents.reload()
      }
      else win.close()
    } catch { /* window destruction can race a pending native dialog */ }
    finally { recovering = false }
  })
  win.on('closed', () => cancel(timer))
  return { history(value) { history = historyCounts(value); historyAt = now(); sample() } }
}

module.exports = { watchRenderer, historyCounts }
