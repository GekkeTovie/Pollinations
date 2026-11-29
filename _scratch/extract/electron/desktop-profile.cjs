// Which Desktop profile this launch runs, decided before anything reads a path from it.
//
// A profile is a state file and everything kept beside it: sign-in, projects, thread history, the
// orchestrator lock. The REAL profile (~/.config/freebuff-desktop) belongs to the installed app, and a
// build run from source never opens it. Sharing it with a running installed app makes the second
// orchestrator exit on the profile lock; sharing it with a stopped one lets unreleased code write
// thread rows and schema the installed app then has to read back. And the inherited path is not a
// choice anyone made: the installed app hands FREEBUFF_DESKTOP_STATE_PATH to every agent shell, so a
// `bun run dev` an agent starts would otherwise launch into the user's real profile.
//
// A source build defaults to its own persistent dev profile instead, and an explicit path to any other
// profile is honoured. The orchestrator applies the same rule (src/server/repo/statefile.ts) for the
// launchers that start it without Electron; desktop-profile.test.ts holds the two together.

const os = require('node:os')
const path = require('node:path')

/** The installed app's profile. */
function realStatePath(home = os.homedir()) {
  return path.join(home, '.config', 'freebuff-desktop', 'state.json')
}

/** Where a source build lives when nobody names a profile. */
function devStatePath(home = os.homedir()) {
  return path.join(home, '.config', 'freebuff-desktop-dev', 'state.json')
}

/**
 * @param {{ override?: string, packaged: boolean, home?: string }} launch
 * @returns {{ statePath: string, refused: string | null }} `refused` is a real-profile path a source
 *   build was handed and did not use, for the one log line that explains why.
 */
function resolveStatePath({ override, packaged, home = os.homedir() }) {
  const trimmed = override?.trim()
  const requested = trimmed ? path.resolve(trimmed) : null
  if (packaged) return { statePath: requested ?? realStatePath(home), refused: null }
  if (requested && requested !== realStatePath(home)) return { statePath: requested, refused: null }
  return { statePath: devStatePath(home), refused: requested }
}

/**
 * The profile of a packaged test build made for another backend (build-backend.cjs). It never opens
 * the installed app's profile, which holds a production sign-in and production thread rows, not even
 * when an agent shell of the installed app hands it that path; any other explicit path is honoured.
 * @param {{ override?: string, backend: string, home?: string }} launch
 */
function backendStatePath({ override, backend, home = os.homedir() }) {
  const trimmed = override?.trim()
  const requested = trimmed ? path.resolve(trimmed) : null
  if (requested && requested !== realStatePath(home)) return requested
  return path.join(home, '.config', `freebuff-desktop-${backend}`, 'state.json')
}

/**
 * Electron's userData for a source build that was not given `--user-data-dir`. Without it,
 * `app.setName('Freebuff')` puts the build in the installed app's directory, which holds the
 * single-instance lock: the build loses it and quits, focusing the installed window instead. Beside the
 * state file, like every other per-profile file, so each profile is its own Chromium profile and lock.
 */
function sourceUserDataDir(statePath) {
  return `${statePath}.electron`
}

module.exports = { backendStatePath, devStatePath, realStatePath, resolveStatePath, sourceUserDataDir }
