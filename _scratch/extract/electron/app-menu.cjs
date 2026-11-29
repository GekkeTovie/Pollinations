const { zoomMenuItems } = require('./zoom-menu.cjs')

// The native application menu, and the routing of its commands to the renderer. Both take their
// Electron objects as arguments, so they can be exercised against fakes without booting main.cjs.

/**
 * The application menu template.
 *
 * @param {{
 *   platform: string,
 *   appName: string,
 *   sendMenuCommand: (name: string) => void,
 *   checkForUpdates: () => void,
 *   requestQuit: () => void,
 *   reloadApp: () => void,
 *   zoomCommand: (action: 'reset' | 'in' | 'out') => void,
 *   allowTabPopout?: boolean,
 * }} deps
 */
function appMenuTemplate({
  platform,
  appName,
  sendMenuCommand,
  checkForUpdates,
  requestQuit,
  reloadApp,
  zoomCommand,
  allowTabPopout = true,
}) {
  const isMac = platform === 'darwin'
  // Custom File/Window menus (no default Cmd+W "Close Window" binding) so Cmd+W
  // closes the active TAB, not the window.
  return [
    // On mac, build the app menu by hand (instead of `role: 'appMenu'`) so we can
    // slot a native-feeling "Check for Updates…" item right under About.
    ...(isMac
      ? [
          {
            label: appName,
            submenu: [
              { role: 'about' },
              { label: 'Check for Updates…', click: () => checkForUpdates() },
              { type: 'separator' },
              { id: 'settings', label: 'Settings…', accelerator: 'CmdOrCtrl+,', click: () => sendMenuCommand('settings') },
              { type: 'separator' },
              { role: 'services' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              {
                // not `role: 'quit'`: that reaches app.quit() directly, with no chance to ask
                label: `Quit ${appName}`,
                accelerator: 'Command+Q',
                click: () => requestQuit(),
              },
            ],
          },
        ]
      : []),
    {
      label: 'File',
      submenu: [
        ...(!isMac ? [{ id: 'settings', label: 'Settings…', accelerator: 'CmdOrCtrl+,', click: () => sendMenuCommand('settings') }, { type: 'separator' }] : []),
        {
          id: 'new-tab', label: 'New Tab',
          accelerator: 'CmdOrCtrl+T',
          click: () => sendMenuCommand('new-tab'),
        },
        {
          id: 'reopen-tab', label: 'Reopen Closed Tab',
          accelerator: 'CmdOrCtrl+Shift+T',
          click: () => sendMenuCommand('reopen-tab'),
        },
        { type: 'separator' },
        // The one route to a second project that is not a bare glyph, so ⌘O is where someone
        // looking for one is going to look.
        {
          id: 'open-project', label: 'Open Project…',
          accelerator: 'CmdOrCtrl+O',
          click: () => sendMenuCommand('open-project'),
        },
        { type: 'separator' },
        ...(allowTabPopout ? [{ label: 'Move Tab to New Window', click: () => sendMenuCommand('pop-out-tab') }] : []),
        { id: 'close-tab', label: 'Close Tab', accelerator: 'CmdOrCtrl+W', click: () => sendMenuCommand('close-tab') },
        { type: 'separator' },
        isMac
          ? { role: 'close', label: 'Close Window', accelerator: 'CmdOrCtrl+Shift+W' }
          : { label: 'Quit', accelerator: 'CmdOrCtrl+Q', click: () => requestQuit() },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { label: 'Reload App', accelerator: 'CmdOrCtrl+R', click: () => reloadApp() },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        ...zoomMenuItems(platform, (action) => zoomCommand(action)),
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'zoom' }] },
    // Non-mac has no app menu, so "Check for Updates…" lives under Help.
    ...(isMac
      ? []
      : [
          {
            label: 'Help',
            submenu: [
              { label: 'Check for Updates…', click: () => checkForUpdates() },
            ],
          },
        ]),
  ]
}

const MAIN_WINDOW_COMMANDS = new Set(['new-tab', 'reopen-tab', 'open-project', 'settings'])

/**
 * Forwards a menu command to the renderer, which owns tab and space state. The renderer also
 * handles these via keydown; in Electron the menu accelerator consumes the keys so only this IPC
 * path fires (no double-action).
 *
 * new-tab / reopen-tab / open-project / settings only mean something in the main window (a pop-out
 * has no tab strip), so they go there — focusing it, or recreating it on mac if it was closed.
 * close-tab / pop-out-tab act on whichever window is focused.
 *
 * Settings is the one a fresh main window can lose: its renderer subscribes to menu commands only
 * once it has mounted, so the command is held until that renderer reports `menu:ready`.
 *
 * @param {{
 *   getMainWindow: () => Electron.BrowserWindow | null,
 *   getFocusedWindow: () => Electron.BrowserWindow | null,
 *   boot: () => unknown,
 * }} deps
 */
function createMenuRouter({ getMainWindow, getFocusedWindow, boot }) {
  let pendingSettings = false
  let mainMenuReady = false

  return {
    /** A new main window is loading; its renderer has not subscribed yet. */
    mainWindowCreated() {
      mainMenuReady = false
    },

    /** The `menu:ready` IPC handler. */
    onMenuReady(event) {
      const mainWindow = getMainWindow()
      if (mainWindow?.webContents !== event.sender) return
      mainMenuReady = true
      if (pendingSettings) {
        pendingSettings = false
        event.sender.send('menu-cmd', 'settings')
      }
    },

    /** @param {string} name */
    sendMenuCommand(name) {
      const mainWindow = getMainWindow()
      if (MAIN_WINDOW_COMMANDS.has(name)) {
        if (!mainWindow) {
          pendingSettings = name === 'settings'
          void boot()
          return
        }
        if (mainWindow.isMinimized()) mainWindow.restore()
        mainWindow.focus()
        if (name === 'settings' && !mainMenuReady) {
          pendingSettings = true
          return
        }
        mainWindow.webContents.send('menu-cmd', name)
        return
      }
      const win = getFocusedWindow() ?? mainWindow
      win?.webContents.send('menu-cmd', name)
    },
  }
}

module.exports = { appMenuTemplate, createMenuRouter }

// Only the app's own commands can be rebound; never accept arbitrary menu mutation.
function updateMenuShortcuts(menu, bindings) {
  if (!bindings || typeof bindings !== 'object' || Array.isArray(bindings)) return
  const ids = ['settings', 'new-tab', 'close-tab', 'reopen-tab', 'open-project']
  for (const id of ids) {
    const value = bindings[id]
    if (value !== null && (typeof value !== 'string' || value.length > 80 ||
      !/^(?:(?:Command|Control|Alt|Shift)\+)*(?:[A-Za-z0-9`,./\\;"'\[\]\-=]|F(?:[1-9]|1[0-2])|Tab|Space|Enter|Backspace|Delete|Home|End|PageUp|PageDown|Left|Right|Up|Down)$/.test(value))) continue
    const item = menu?.getMenuItemById(id)
    if (item) item.accelerator = value
  }
}
module.exports.updateMenuShortcuts = updateMenuShortcuts
