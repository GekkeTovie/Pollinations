function zoomMenuItems(platform, command) {
  return [
    { label: 'Actual Size', accelerator: 'CmdOrCtrl+0', click: () => command('reset') },
    { label: 'Zoom In', accelerator: 'CmdOrCtrl+=', click: () => command('in') },
    { label: 'Zoom In', accelerator: 'CmdOrCtrl+Plus', visible: false, click: () => command('in') },
    ...(platform === 'win32' ? [{ label: 'Zoom In', accelerator: 'CmdOrCtrl+numadd', visible: false, click: () => command('in') }] : []),
    { label: 'Zoom Out', accelerator: 'CmdOrCtrl+-', click: () => command('out') },
  ]
}

module.exports = { zoomMenuItems }
