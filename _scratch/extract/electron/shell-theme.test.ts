import { expect, test } from 'bun:test'

const { createShellTheme, parseShellTheme } = require('./shell-theme.cjs')

function setup(saved?: string) {
  const files = new Map<string, string>(saved === undefined ? [] : [['theme', saved]])
  const fs = {
    readFileSync: (path: string) => {
      if (!files.has(path)) throw new Error('ENOENT')
      return files.get(path)
    },
    writeFileSync: (path: string, text: string) => { files.set(path, text) },
    renameSync: (from: string, to: string) => { files.set(to, files.get(from)!); files.delete(from) },
  }
  const nativeTheme = { themeSource: 'unset' }
  let paints = 0
  const window = (id: number) => ({
    webContents: {
      id,
      sent: [] as unknown[][],
      isDestroyed: () => false,
      send(...args: unknown[]) { this.sent.push(args) },
    },
  })
  const windows = [window(1), window(2)]
  const shell = createShellTheme({ fs, file: 'theme', nativeTheme, paint: () => { paints++ }, windows: () => windows })
  return { shell, files, nativeTheme, windows, paints: () => paints }
}

test('startup reads the mirror of the app theme, ignoring anything that is not a preference', () => {
  expect(setup().shell.pref()).toBe('dark')
  expect(setup('light\n').shell.pref()).toBe('light')
  expect(setup('system').shell.pref()).toBe('system')
  expect(setup('sepia').shell.pref()).toBe('dark')
})

test('an invalid theme file is set aside rather than read as dark on every launch', () => {
  const f = setup('sepia')
  expect(f.shell.pref()).toBe('dark')
  expect(f.files.get('theme.invalid')).toBe('sepia')
  expect(f.files.has('theme')).toBe(false)
  expect(setup('light').files.has('theme.invalid')).toBe(false)
})

test('the frame follows the app: a changed theme is mirrored, pinned, painted and told to the other windows', () => {
  const f = setup('dark')
  expect(f.shell.set('light', { color: '#edeeed', symbolColor: '#181a19' }, 2)).toBe(true)
  expect(f.shell.pref()).toBe('light')
  expect(f.files.get('theme')).toBe('light')
  expect(f.nativeTheme.themeSource).toBe('light')
  expect(f.shell.titleBarColors()).toEqual({ color: '#edeeed', symbolColor: '#181a19' })
  expect(f.paints()).toBe(1)
  // The reporting page already wears it; the local shell window is told.
  expect(f.windows[0]!.webContents.sent).toEqual([['theme', 'light']])
  expect(f.windows[1]!.webContents.sent).toEqual([])
})

test('the same preference with another palette repaints the title bar without rewriting the mirror', () => {
  const f = setup('dark')
  f.files.delete('theme')
  expect(f.shell.set('dark', { color: '#152423', symbolColor: '#e2ede4' }, 2)).toBe(true)
  expect(f.files.has('theme')).toBe(false)
  expect(f.shell.titleBarColors()).toEqual({ color: '#152423', symbolColor: '#e2ede4' })
  expect(f.paints()).toBe(1)
  expect(f.windows[0]!.webContents.sent).toEqual([])
})

test('system keeps following the OS, and invalid reports change nothing', () => {
  const f = setup('dark')
  expect(f.shell.set('system', { color: '#152423', symbolColor: '#e2ede4' }, 2)).toBe(true)
  expect(f.shell.titleBarColors()).toBeNull()
  expect(f.nativeTheme.themeSource).toBe('system')
  expect(f.files.get('theme')).toBe('system')
  expect(f.shell.set('sepia', undefined, 2)).toBe(false)
  expect(f.shell.pref()).toBe('system')
  expect(parseShellTheme('light', { color: 'red', symbolColor: '#000000' })).toEqual({ theme: 'light', titleBarColors: null })
})
