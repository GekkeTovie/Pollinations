import { expect, test } from 'bun:test'

const { appMenuTemplate, createMenuRouter } = require('./app-menu.cjs')

const template = (platform: string, sendMenuCommand: (name: string) => void = () => {}) =>
  appMenuTemplate({
    platform,
    appName: 'Freebuff',
    sendMenuCommand,
    checkForUpdates: () => {},
    requestQuit: () => {},
    reloadApp: () => {},
    zoomCommand: () => {},
  }) as any[]

test.each(['darwin', 'win32', 'linux'])(
  'native Settings lives in the correct %s menu',
  (platform) => {
    const commands: string[] = []
    const menu = template(platform, (command) => commands.push(command))
    const parent = menu.find(
      (item) => item.label === (platform === 'darwin' ? 'Freebuff' : 'File'),
    )
    const settings = parent.submenu.find(
      (item: any) => item.label === 'Settings…',
    )
    expect(settings.accelerator).toBe('CmdOrCtrl+,')
    settings.click()
    expect(commands).toEqual(['settings'])
    // exactly one Settings item on every platform: the mac app menu replaces File's
    const all = menu.flatMap((item) => item.submenu ?? []).filter((item: any) => item.label === 'Settings…')
    expect(all).toHaveLength(1)
  },
)

test('Check for Updates sits under the app menu on mac and under Help elsewhere', () => {
  const labels = (menu: any[]) => menu.map((item) => item.label ?? item.role)
  expect(labels(template('darwin'))).toEqual(['Freebuff', 'File', 'editMenu', 'View', 'Window'])
  expect(labels(template('linux'))).toEqual(['File', 'editMenu', 'View', 'Window', 'Help'])
})

test('the menu routes each item to its command', () => {
  const commands: string[] = []
  const file = template('linux', (command) => commands.push(command)).find((item) => item.label === 'File')
  for (const label of ['New Tab', 'Reopen Closed Tab', 'Open Project…', 'Move Tab to New Window', 'Close Tab']) {
    file.submenu.find((item: any) => item.label === label).click()
  }
  expect(commands).toEqual(['new-tab', 'reopen-tab', 'open-project', 'pop-out-tab', 'close-tab'])
})

test('hosted menus keep desktop tab shortcuts without offering unsupported tab windows', () => {
  const commands: string[] = []
  const menu = appMenuTemplate({
    platform: 'darwin', appName: 'Freebuff', allowTabPopout: false,
    sendMenuCommand: (command: string) => commands.push(command),
    checkForUpdates() {}, requestQuit() {}, reloadApp() {}, zoomCommand() {},
  })
  const file = menu.find((item: any) => item.label === 'File').submenu
  expect(file.some((item: any) => item.label === 'Move Tab to New Window')).toBe(false)
  for (const [id, accelerator] of [['new-tab', 'CmdOrCtrl+T'], ['close-tab', 'CmdOrCtrl+W'], ['open-project', 'CmdOrCtrl+O'], ['reopen-tab', 'CmdOrCtrl+Shift+T']]) {
    const item = file.find((item: any) => item.id === id)
    expect(item.accelerator).toBe(accelerator)
    item.click()
  }
  expect(commands).toEqual(['new-tab', 'close-tab', 'open-project', 'reopen-tab'])
  expect(file.find((item: any) => item.role === 'close').accelerator).toBe('CmdOrCtrl+Shift+W')
})

function fakeWindows() {
  const commands: string[] = []
  const contents = {
    send: (_channel: string, name: string) => commands.push(name),
  }
  const main = {
    webContents: contents,
    isMinimized: () => true,
    restore: () => commands.push('restore'),
    focus: () => commands.push('focus'),
  }
  const state = { mainWindow: main as typeof main | null, boots: 0 }
  const router = createMenuRouter({
    getMainWindow: () => state.mainWindow,
    getFocusedWindow: () => {
      throw new Error('Settings must target the main window')
    },
    boot: () => {
      state.boots++
      state.mainWindow = main
    },
  })
  return { commands, contents, main, state, router }
}

test('Settings from a pop-out focuses the main window and waits for a recreated renderer', () => {
  const { commands, contents, state, router } = fakeWindows()
  router.sendMenuCommand('settings')
  expect(commands).toEqual(['restore', 'focus'])
  router.onMenuReady({ sender: contents })
  expect(commands.at(-1)).toBe('settings')
  state.mainWindow = null
  router.sendMenuCommand('settings')
  expect(state.boots).toBe(1)
  router.onMenuReady({ sender: contents })
  expect(commands.filter((name) => name === 'settings')).toHaveLength(2)
})

test('a recreated main window holds Settings until its renderer is ready again', () => {
  const { commands, contents, router } = fakeWindows()
  router.onMenuReady({ sender: contents })
  router.sendMenuCommand('settings')
  expect(commands.at(-1)).toBe('settings')
  router.mainWindowCreated()
  router.sendMenuCommand('settings')
  expect(commands.filter((name) => name === 'settings')).toHaveLength(1)
  router.onMenuReady({ sender: contents })
  expect(commands.filter((name) => name === 'settings')).toHaveLength(2)
})

test('a ready signal from another window does not release a held Settings', () => {
  const { commands, router } = fakeWindows()
  router.sendMenuCommand('settings')
  const other = { send: (_channel: string, name: string) => commands.push(`other:${name}`) }
  router.onMenuReady({ sender: other })
  expect(commands).toEqual(['restore', 'focus'])
})

test('tab commands other than the main-window ones go to the focused window', () => {
  const sent: string[] = []
  const focused = { webContents: { send: (_c: string, name: string) => sent.push(`focused:${name}`) } }
  const router = createMenuRouter({
    getMainWindow: () => ({ webContents: { send: (_c: string, name: string) => sent.push(`main:${name}`) } }),
    getFocusedWindow: () => focused,
    boot: () => {},
  })
  router.sendMenuCommand('close-tab')
  router.sendMenuCommand('pop-out-tab')
  expect(sent).toEqual(['focused:close-tab', 'focused:pop-out-tab'])
})

test('custom accelerators update only known commands and null disables recording shortcuts', () => {
  const { updateMenuShortcuts } = require('./app-menu.cjs')
  const items = new Map([['new-tab', { accelerator: 'CmdOrCtrl+T' }], ['settings', { accelerator: 'CmdOrCtrl+,' }]])
  const menu = { getMenuItemById: (id: string) => items.get(id) }
  updateMenuShortcuts(menu, { 'new-tab': 'Alt+Command+N', settings: null, quit: 'F2' })
  expect(items.get('new-tab')!.accelerator).toBe('Alt+Command+N')
  expect(items.get('settings')!.accelerator).toBeNull()
  updateMenuShortcuts(menu, { 'new-tab': { invalid: true }, settings: 'not an accelerator' })
  expect(items.get('new-tab')!.accelerator).toBe('Alt+Command+N')
  expect(items.get('settings')!.accelerator).toBeNull()
})
