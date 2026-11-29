// Whole-app memory, sampled from the main process. renderer-health.cjs watches only the legacy
// local window, which stays hidden once the hosted workspace opens, so it never saw the window
// people use or the preview tabs parked beside it. Numbers only: no URLs, titles or ids.
const SAMPLE_MS = 5 * 60_000

const sum = (list) => list.reduce((total, p) => total + (p.memory?.workingSetSize ?? 0), 0)

function sampleAppMemory({ app, BrowserWindow, webContents, isHosted }) {
  const metrics = app.getAppMetrics()
  const ofType = (type) => metrics.filter((p) => p.type === type)
  const renderers = ofType('Tab')
  const windows = BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed())
  const hosted = windows.find((w) => isHosted(w))
  const hostedPid = hosted && !hosted.webContents.isDestroyed() ? hosted.webContents.getOSProcessId() : undefined
  const hostedMemory = metrics.find((p) => p.pid === hostedPid)?.memory
  // Preview tabs are WebContentsViews: live contents that are no window's own page.
  const pages = new Set(windows.map((w) => w.webContents.id))
  const views = webContents.getAllWebContents()
    .filter((contents) => !contents.isDestroyed() && !pages.has(contents.id)).length
  const system = process.getSystemMemoryInfo?.()
  return {
    appWorkingSetKb: sum(metrics),
    mainWorkingSetKb: sum(ofType('Browser')),
    gpuWorkingSetKb: sum(ofType('GPU')),
    rendererWorkingSetKb: sum(renderers),
    rendererProcesses: renderers.length,
    windows: windows.length,
    viewContents: views,
    ...(hostedMemory ? { hostedWorkingSetKb: hostedMemory.workingSetSize } : {}),
    ...(system ? { systemFreeKb: system.free, systemTotalKb: system.total } : {}),
  }
}

function watchAppMemory({ report, schedule = setInterval, cancel = clearInterval, ...sources }) {
  const sample = () => {
    try { report(sampleAppMemory(sources)) } catch { /* diagnostics never interrupts the app */ }
  }
  const timer = schedule(sample, SAMPLE_MS)
  timer?.unref?.()
  return () => cancel(timer)
}

module.exports = { watchAppMemory, sampleAppMemory, SAMPLE_MS }
