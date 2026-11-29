const { ipcRenderer } = require('electron')
let marker
window.addEventListener('DOMContentLoaded', () => {
  for (const type of ['pointerdown', 'wheel', 'keydown']) {
    window.addEventListener(
      type,
      (event) => {
        if (event.isTrusted) ipcRenderer.send('freebuff:browser-human')
      },
      { capture: true, passive: true },
    )
  }
})
ipcRenderer.on('freebuff:browser-controller', (_event, data) => {
  if (!document.documentElement) return
  if (data.controller !== 'agent') {
    marker?.remove()
    marker = null
    return
  }
  if (!marker) {
    marker = document.createElement('div')
    marker.style.cssText =
      'position:fixed;z-index:2147483647;pointer-events:none;background:#735cff;color:white;padding:4px 8px;border-radius:10px;font:12px system-ui;box-shadow:0 2px 8px #0004'
    marker.textContent = 'Freebuff'
    document.documentElement.append(marker)
  }
  marker.style.left = `${data.x ?? 12}px`
  marker.style.top = `${data.y ?? 12}px`
})
