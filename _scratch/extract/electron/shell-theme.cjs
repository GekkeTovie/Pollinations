'use strict'

// The window frame's theme: the chrome Electron draws around every page (the native title bar,
// menus, dialogs, the Windows caption overlay) and the splash. Main owns it because it must paint
// before any page loads; the `theme` file in userData is its mirror across launches.
//
// The frame follows the app, never the reverse. The app's theme is the account appearance the
// hosted workspace paints ('hosted-workspace:theme'); the local renderer reports its own over
// 'theme:set'. Every report replaces the mirror, so the next launch's splash and frame start from
// the app's last theme, and the local sign-in/loading shell is told the same preference.

const PREFERENCES = new Set(['dark', 'light', 'system'])
const HEX = /^#[\da-f]{6}$/i

/** A renderer's report, or null when it is not one. Only palette hex colours reach Electron, and
 *  `system` drops them: it must keep following nativeTheme rather than a colour picked today. */
function parseShellTheme(theme, colors) {
  if (!PREFERENCES.has(theme)) return null
  const titleBarColors = theme !== 'system' && colors && typeof colors === 'object'
    && typeof colors.color === 'string' && HEX.test(colors.color)
    && typeof colors.symbolColor === 'string' && HEX.test(colors.symbolColor)
    ? { color: colors.color, symbolColor: colors.symbolColor }
    : null
  return { theme, titleBarColors }
}

function createShellTheme({ fs, file, nativeTheme, paint = () => {}, windows = () => [] }) {
  // The PREFERENCE ('system' included), not a colour: storing 'dark' for a user who chose
  // 'system' would pin them to it on the next launch.
  let pref = 'dark'
  let titleBarColors = null
  let saved = null
  try { saved = fs.readFileSync(file, 'utf8').trim() } catch {}
  if (PREFERENCES.has(saved)) pref = saved
  // Anything else (a half-written save, a hand edit) is set aside as `theme.invalid` rather than
  // read as dark on every launch; the app's next theme report writes a good one.
  else if (typeof saved === 'string') try { fs.renameSync(file, `${file}.invalid`) } catch {}

  /** Applies a report; returns false when it is not one. `senderId` is the reporting page, which
   *  already shows the theme and is not told it again. */
  function set(theme, colors, senderId) {
    const report = parseShellTheme(theme, colors)
    if (!report) return false
    titleBarColors = report.titleBarColors
    if (report.theme === pref) {
      // Presets can share dark/light while painting different title bars.
      paint()
      return true
    }
    pref = report.theme
    try { fs.writeFileSync(file, pref) } catch {}
    // 'system' is a themeSource Electron understands, and it is also what makes
    // `prefers-color-scheme` in every renderer report the real OS setting.
    nativeTheme.themeSource = pref
    paint()
    // The preference travels between windows, not the colour: each renderer resolves it, so a
    // window left on 'system' keeps following the OS instead of freezing at today's answer.
    for (const win of windows()) {
      if (win.webContents.isDestroyed() || win.webContents.id === senderId) continue
      win.webContents.send('theme', pref)
    }
    return true
  }

  return { pref: () => pref, titleBarColors: () => titleBarColors, set }
}

module.exports = { createShellTheme, parseShellTheme }
