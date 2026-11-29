'use strict'

/** Hosted and local windows share the original Desktop's integrated 48px chrome. */
function windowChrome(platform, colors) {
  return {
    frame: platform !== 'linux',
    autoHideMenuBar: true,
    backgroundColor: colors.background,
    titleBarStyle: platform === 'darwin' ? 'hiddenInset' : platform === 'win32' ? 'hidden' : 'default',
    ...(platform === 'darwin' ? { trafficLightPosition: { x: 17, y: 17 } } : {}),
    ...(platform === 'win32' ? { titleBarOverlay: {
      color: colors.overlay, symbolColor: colors.overlaySymbol, height: 48,
    } } : {}),
  }
}

module.exports = { windowChrome }
