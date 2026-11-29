/**
 * Freebuff Desktop updater.
 *
 * electron-updater owns update discovery, integrity verification, download,
 * and platform-specific installation. This module supplies Freebuff's UX:
 * taskbar progress, macOS translocation detection, and the in-app recovery
 * states for any check or install failure.
 *
 * A launch check starts downloading the new version straight away and installs it when it lands; the only prompt is a
 * compact card in the corner of the app with a Cancel button, for a user who
 * would rather stay on the version they have. A release found later in the
 * session downloads silently, and only once it is on disk does a corner card
 * offer Install now / Install when idle. Nothing here is a full-window dialog
 * unless the user asked for it from the menu.
 *
 * On macOS and Linux a downloaded update also installs whenever the app quits
 * normally (`autoInstallOnAppQuit`), so dismissing the ready card never strands
 * it. Windows does not install on quit. There the quit handler runs the NSIS
 * installer with no window and no relaunch, after the app has gone. It removes
 * the old version and then spends a minute or more copying in the new one, with
 * no app and nothing on screen. A shutdown, or a person reopening Freebuff in
 * that window, has left people with no app at all (2026-10-31: "why when I
 * updated freebuff it uninstalled?"). So on Windows a downloaded update
 * installs only when the app drives it: the in-app restart, or the next launch,
 * before any window or the orchestrator starts (`installAtLaunch`,
 * pending-update.cjs). Both run the installer with its progress window and
 * relaunch the app when it is done. Nothing lets the user refuse a version
 * durably: every dismissal lasts at most until the next quit or launch, either
 * of which installs it.
 *
 * No state here is terminal, including `installing`: an install that neither
 * takes the app down nor reports an error is a failed install, not a restart
 * still coming, and is reported as one once INSTALL_TIMEOUT_MS is up.
 *
 * The pushed surface is the state machine. Main owns it; the renderer only
 * mirrors it, and a window that is still loading (or reloading) asks for it on
 * mount rather than missing the one push it would ever get. Besides the card,
 * main keeps exactly two facts the user may not be looking at: a download in
 * flight (`active`, which is silent mid-session) and an update already on disk
 * (`downloaded`, which outlives a dismissed card).
 *
 * The hosted workspace (hosted-workspace.cjs) is a second window, and while it
 * is open the local window is hidden, so a card sent only there is a card nobody
 * sees: 0.0.194 and 0.0.195 shipped exactly that, and their installs updated
 * only on a full quit, which a macOS window close never is. So, while it is open:
 *
 *   - every card also goes to the hosted page, which renders the same cards
 *     once it has subscribed (`hosted.listening()`); with a subscriber,
 *     everything below behaves as it does in the local window;
 *   - without one (a freebuff.com that predates the cards, or a page that
 *     failed to load them) nothing on screen can ask, so a menu check is
 *     answered with native dialogs, and a release found mid-session installs
 *     itself once the workspace has been idle (`armed`) rather than waiting on
 *     a ready card nobody will see;
 *   - idle is the hosted page's activity report, not the hidden local
 *     renderer's heartbeat, which may have gone stale; and before restarting on
 *     its own the updater also asks the local broker whether device work is
 *     running (`hosted.confirmIdle()`), as a quit does.
 */

// The next check is derived from the wall clock rather than trusted to a timer:
// a laptop that slept through the interval fires it late or not at all, which
// is exactly how an app left open for days never notices a release.
const CHECK_INTERVAL_MS = 2 * 60 * 60 * 1000
const RETRY_AFTER_FAILURE_MS = 10 * 60 * 1000
// A timer, not a straight call, purely so the check lands after boot() returns
// rather than in the middle of it.
const FIRST_CHECK_DELAY_MS = 0
const TICK_MS = 60 * 1000
// A check that never settles (a half-open socket after a network change) would
// otherwise leave `checking` set and kill every later check in the session.
const CHECK_TIMEOUT_MS = 2 * 60 * 1000
// How long `quitAndInstall` gets to take the app down before the install is
// written off. Generous, because the handoff is not instant: Squirrel.Mac is
// still unpacking and staging the zip when `downloadUpdate` resolves, and a
// silent NSIS run takes as long as it takes. What this rules out is the install
// that never happens AND never errors, which electron-updater has two of —
// `MacUpdater.quitAndInstall` with Squirrel still mid-stage only registers an
// `update-downloaded` listener and returns, and `BaseUpdater.install` refuses a
// repeat call with a log line and no `dispatchError`. Either one leaves
// `installing` on screen for as long as the app stays open, with the checker
// standing down behind it (`updateInFlight`), and the only way out a manual
// restart that walks into the same wait again.
const INSTALL_TIMEOUT_MS = 5 * 60 * 1000
// How long the app has to stay idle before a deferred install fires. Long
// enough that it never feels like the app restarted out of nowhere.
const IDLE_SETTLE_MS = 60 * 1000
// Readings of 0 input-idle seconds, with none ever higher, after which the
// platform (Wayland) is taken to be unable to report input at all.
const INPUT_PROBE_SAMPLES = 10
// Release notes ride the update metadata (`releaseNotes` in latest.yml, cut from
// freebuff-desktop/CHANGELOG.md by the release workflow) and are pushed to the
// renderer verbatim, so a runaway entry is capped here rather than trusted.
const MAX_RELEASE_NOTES_CHARS = 4000

/**
 * The notes electron-updater found for a version, as one string, or undefined.
 * electron-builder writes a string; the type also allows a per-version array
 * (the GitHub provider's shape), so both are accepted and anything else — a
 * number, an object, whitespace — is treated as "no notes" rather than shown.
 */
function releaseNotesOf(updateInfo) {
  const raw = updateInfo?.releaseNotes
  const text =
    typeof raw === 'string'
      ? raw
      : Array.isArray(raw)
        ? raw
            .map((entry) => (typeof entry?.note === 'string' ? entry.note : ''))
            .filter(Boolean)
            .join('\n')
        : ''
  const trimmed = text.trim()
  if (!trimmed) return undefined
  return trimmed.length > MAX_RELEASE_NOTES_CHARS
    ? trimmed.slice(0, MAX_RELEASE_NOTES_CHARS)
    : trimmed
}

const { createBusySignal } = require('./busy.cjs')
const pendingUpdate = require('./pending-update.cjs')

// How long a launch waits on the feed before installing a pending Windows update.
// The update is already on disk, so a check that takes longer than this is not
// worth holding the window for; the launch check picks it up instead.
const LAUNCH_INSTALL_TIMEOUT_MS = 15 * 1000

let singleton = null
let configured = null

/** electron-updater, configured once per process. init() and installAtLaunch() share it. */
function configureUpdater({ currentVersion, isPackaged, releaseFlavor = 'standard' }) {
  if (configured) return configured
  const path = require('node:path')
  // CancellationToken comes from the same module so a cancelled download really
  // stops; scripts/electron-updater-entry.ts has to keep re-exporting it.
  const updater = require(
    isPackaged ? path.join(process.resourcesPath, 'electron-updater.cjs') : 'electron-updater',
  )
  const { autoUpdater } = updater
  // Freebuff drives the download itself so it can be cancelled.
  autoUpdater.autoDownload = false
  // Must already be set when a download finishes: that is the moment
  // electron-updater registers its quit handler (Windows, Linux) or hands the
  // zip to Squirrel (macOS), and it reads this flag then. A cancelled download
  // never finishes, so this only ever installs what the user let through.
  // Never on Windows (the header explains).
  autoUpdater.autoInstallOnAppQuit = process.platform !== 'win32'
  autoUpdater.autoRunAppAfterInstall = true
  autoUpdater.disableWebInstaller = true
  // Tells the feed which build is ASKING, which is the only way to see what is
  // INSTALLED rather than what is being downloaded. `parseUpdaterUserAgent` in
  // web's api/desktop/updates/[target]/[file] reads it back, and its docstring
  // explains why this exact shape cannot change once a build ships.
  autoUpdater.requestHeaders = {
    'User-Agent': `Freebuff/${currentVersion} (${process.platform}; ${process.arch}; ${releaseFlavor})`,
  }
  autoUpdater.logger = {
    debug: (...args) => console.debug('[updater]', ...args),
    info: (...args) => console.info('[updater]', ...args),
    warn: (...args) => console.warn('[updater]', ...args),
    error: (...args) => console.error('[updater]', ...args),
  }
  configured = updater
  return updater
}

/** Where the Windows pending-update record lives (pending-update.cjs). */
function pendingFile() {
  const path = require('node:path')
  const { app } = require('electron')
  return path.join(app.getPath('userData'), pendingUpdate.FILE_NAME)
}

/**
 * Windows: install an update an earlier session downloaded, before this launch
 * opens a window or starts the orchestrator, so nothing of ours holds a file the
 * installer replaces. Resolves true once the installer has it; main then quits,
 * and the installer relaunches the new version when it is done.
 *
 * Anything else resolves false and the launch carries on: no record, an install
 * this launch already tried once, a failed or slow check, or a different release
 * on the feed (a full download, which the launch check does in the open).
 *
 * `report` gets how the last install this app started went, once per start
 * (pending-update.cjs `atLaunch`); it may return a promise, which is awaited
 * before the app quits so the row is not cut off.
 */
async function installAtLaunch({
  currentVersion,
  isPackaged,
  releaseFlavor = 'standard',
  report = () => {},
  timeoutMs = LAUNCH_INSTALL_TIMEOUT_MS,
}) {
  if (process.platform !== 'win32' || !isPackaged || process.env.FREEBUFF_DISABLE_UPDATE_CHECK)
    return false
  const file = pendingFile()
  const decision = pendingUpdate.atLaunch(pendingUpdate.readPending(file), currentVersion)
  // Written before anything is tried: the attempt counts even if this launch dies in it.
  pendingUpdate.writePending(file, decision.next)
  const reported = decision.report
    ? Promise.resolve()
        .then(() => report(decision.report))
        .catch(() => {})
    : Promise.resolve()
  if (!decision.install) return false

  const { autoUpdater } = configureUpdater({ currentVersion, isPackaged, releaseFlavor })
  let timer
  try {
    const ready = await Promise.race([
      (async () => {
        const result = await autoUpdater.checkForUpdates()
        if (result?.isUpdateAvailable !== true) return false
        if (result.updateInfo?.version !== decision.next.version) return false
        // On disk already: electron-updater checks it against the feed's hash and returns.
        await autoUpdater.downloadUpdate()
        return true
      })(),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(false), timeoutMs)
        timer.unref?.()
      }),
    ])
    if (!ready) {
      console.info('[updater] launch install skipped: the pending update is not ready to install')
      return false
    }
  } catch (error) {
    console.error('[updater] launch install skipped:', error?.message || error)
    return false
  } finally {
    clearTimeout(timer)
  }

  await reported
  pendingUpdate.writePending(
    file,
    pendingUpdate.installStarted(decision.next, { via: 'launch', at: Date.now() }),
  )
  // With its window, and it starts the new version when done (installDownloaded explains).
  if (autoUpdater.install(false, true)) return true
  // Nothing was handed off. The record keeps its attempt, so the launch check
  // installs it in the open instead.
  pendingUpdate.writePending(file, decision.next)
  return false
}

function macAppBundlePath(execPath) {
  const marker = '/Contents/MacOS/'
  const i = String(execPath).indexOf(marker)
  return i === -1 ? null : execPath.slice(0, i)
}

/** A DMG or translocated bundle cannot self-update. */
function isMacBundleSelfUpdatable(bundle) {
  if (!bundle) return false
  const value = String(bundle)
  return !value.startsWith('/Volumes/') && !value.includes('/AppTranslocation/')
}

function manualDownloadUrl(platform, arch, releaseFlavor = 'standard') {
  const base = 'https://freebuff.com/api/desktop/download'
  if (platform === 'darwin') return `${base}/${arch === 'arm64' ? 'mac-arm64' : 'mac-intel'}`
  if (platform === 'win32' && arch === 'arm64') return `${base}/windows-arm64`
  if (platform === 'win32')
    return `${base}/${releaseFlavor === 'baseline' ? 'windows-baseline' : 'windows'}`
  if (platform === 'linux')
    return `${base}/${arch === 'arm64' ? 'linux-arm64' : 'linux'}`
  return 'https://freebuff.com/desktop'
}

/** `busy`: the renderer's heartbeat (busy.cjs). Injected because main.cjs's quit guard reads
 *  the same signal — the updater listens for it here only because this is where the IPC has
 *  always been wired; it does not own the answer.
 *  `hosted`: the hosted workspace's update surface (hosted-workspace.cjs `updateSurface`),
 *  absent in tests and builds without one. */
function init({
  currentVersion,
  isPackaged,
  releaseFlavor = 'standard',
  getWindow,
  busy = createBusySignal(),
  hosted = null,
}) {
  if (singleton) return singleton

  const { dialog, ipcMain, powerMonitor, shell } = require('electron')
  const { autoUpdater, CancellationToken } = configureUpdater({
    currentVersion,
    isPackaged,
    releaseFlavor,
  })

  const downloadUrl = manualDownloadUrl(process.platform, process.arch, releaseFlavor)
  const autoChecksEnabled = isPackaged && !process.env.FREEBUFF_DISABLE_UPDATE_CHECK
  let checking = false
  // when the next scheduled check is due, in wall-clock ms
  let nextCheckAt = Number.POSITIVE_INFINITY
  // what the renderer is showing, and the whole update state with it
  let card = null
  // the download in flight: { version, token, cancelled, quiet, fraction }. A
  // quiet one has no card until it lands.
  let active = null
  // the version on disk and handed to electron-updater, which installs it on the
  // next normal quit even with no card showing
  let downloaded = null
  // what the last successful check found: { version, notes } — every card for
  // that version carries its notes, whichever path built it
  let latest = null
  // when the current uninterrupted idle stretch began
  let idleSince = 0
  // Paid time can still be held between turns. Keep it separate from the shared
  // work signal, which also drives the quit guard and Discord presence.
  let sessionOpen = false
  // versions the user cancelled or waved off this session — not persisted, so
  // the next launch tries again
  const declined = new Set()
  // armed while the card is `installing`: the restart this process will not
  // survive if the handoff works, and the only report of it if it does not
  let installTimer = null
  // a menu check made in the hosted workspace while its page cannot show cards:
  // its answer comes as native dialogs (presentNatively)
  let answerNatively = false
  // the version whose download a native dialog has already announced
  let announcedDownload = null
  // the local broker is being asked whether device work is running
  let confirming = false

  const windows = process.platform === 'win32'
  /** Windows keeps a record of the update on disk for the next launch (installAtLaunch). */
  function recordPending(change) {
    if (!windows) return
    try {
      const file = pendingFile()
      pendingUpdate.writePending(file, change(pendingUpdate.readPending(file)))
    } catch (error) {
      console.warn('[updater] could not record the pending update:', error?.message || error)
    }
  }
  /**
   * Start something and stop caring. Nothing in here is worth taking the app
   * down for, and an unhandled rejection in the main process is exactly that —
   * a failed browser handoff should be logged rather than becoming a rejection
   * that takes down the main process.
   */
  function detach(promise) {
    void Promise.resolve(promise).catch((error) =>
      console.error('[updater]', error?.message || error),
    )
  }

  /** The hosted workspace is the window the user has, the local one hidden behind it. */
  const hostedOpen = () => {
    try {
      return !!hosted?.isOpen()
    } catch {
      return false
    }
  }

  function setProgress(fraction) {
    for (const win of [getWindow(), hostedOpen() ? hosted.window() : null]) {
      try {
        win?.setProgressBar(fraction)
      } catch {
        // The window may have closed during installation.
      }
    }
  }

  const liveWindow = () => {
    const win = getWindow()
    return win && !win.isDestroyed?.() && win.webContents ? win : null
  }

  function setCard(next) {
    card = next
    // Every way out of `installing` comes through here, including the install's
    // own failure, so the watchdog is disarmed in one place rather than per path.
    if (next?.phase !== 'installing' && installTimer) {
      clearTimeout(installTimer)
      installTimer = null
    }
    try {
      liveWindow()?.webContents.send('update-card', next)
    } catch {
      // The window can go away between the check and the send.
    }
    if (hostedOpen()) {
      try {
        hosted.send(next)
      } catch {
        // Same: the hosted window can close between the check and the send.
      }
    }
    if (answerNatively) presentNatively(next)
  }

  /** What a native dialog says for each card a menu check can end on; null shows none.
   *  `actions[i]` is the card action button i takes; null just closes the dialog. */
  function nativePrompt(next) {
    const version = next?.version
    switch (next?.phase) {
      case 'current':
        return {
          message: 'Freebuff is up to date.',
          detail: `You have version ${currentVersion}.`,
          buttons: ['OK'],
        }
      case 'check-failed':
        return {
          message: 'Couldn’t check for updates.',
          detail: 'Check your connection and try again.',
          buttons: ['OK', 'Try again'],
          actions: [null, 'check-again'],
        }
      case 'downloading':
        return {
          message: `Downloading Freebuff ${version}…`,
          detail: 'Freebuff will ask to restart when the download finishes.',
          buttons: ['OK', 'Cancel download'],
          actions: [null, 'cancel'],
        }
      case 'ready':
        // Later arms rather than dismisses: a dismissed update waits for a full
        // quit, which closing the window on macOS never is.
        return {
          message: `Freebuff ${version} is ready.`,
          detail: 'Restart now to update, or Freebuff restarts into it once it has been idle for a minute.',
          buttons: ['Restart now', 'Later'],
          actions: ['install', 'install-when-idle'],
          cancelId: 1,
        }
      case 'armed':
        return {
          message: `Freebuff ${version} is ready.`,
          detail: 'Restart now to update, or Freebuff restarts into it once it has been idle for a minute.',
          buttons: ['Restart now', 'Later'],
          actions: ['install', null],
          cancelId: 1,
        }
      case 'failed':
        return {
          message: 'The update couldn’t be installed.',
          detail: `Download Freebuff ${version} from freebuff.com to update by hand.`,
          buttons: ['OK', 'Download'],
          actions: [null, 'manual-download'],
        }
      case 'translocated':
        return {
          message: 'Move Freebuff to Applications to update it.',
          detail: 'Freebuff can’t update itself while it runs from a disk image or Downloads.',
          buttons: ['OK', 'Download'],
          actions: [null, 'manual-download'],
        }
      default:
        return null
    }
  }

  // phases after which the menu check has had its answer
  const ANSWERED = new Set([
    'current', 'check-failed', 'ready', 'armed', 'failed', 'translocated', 'installing', 'unavailable',
  ])

  function presentNatively(next) {
    if (!next || ANSWERED.has(next.phase)) answerNatively = false
    const prompt = nativePrompt(next)
    if (!prompt) return
    // Progress frames re-push `downloading` many times; it is announced once.
    if (next.phase === 'downloading') {
      if (announcedDownload === next.version) return
      announcedDownload = next.version
    }
    const parent = hostedOpen() ? hosted.window() : null
    const options = {
      type: 'info',
      message: prompt.message,
      detail: prompt.detail,
      buttons: prompt.buttons,
      defaultId: 0,
      cancelId: prompt.cancelId ?? 0,
      noLink: true,
    }
    const shown = parent ? dialog.showMessageBox(parent, options) : dialog.showMessageBox(options)
    detach(
      Promise.resolve(shown).then(({ response }) => {
        const chosen = prompt.actions?.[response]
        // Only while the card is still the one the dialog described: a download
        // that finished behind an open dialog is not cancelled by its button.
        if (!chosen || card?.phase !== next.phase || card?.version !== next.version) return
        act(chosen)
      }),
    )
  }

  const offerOf = (version) => ({
    version,
    currentVersion,
    // only ever present as a non-empty string: the renderer keys the "what's
    // new" list off its existence
    ...(latest?.version === version && latest.notes
      ? { notes: latest.notes }
      : {}),
  })

  /** A download or an install is under way; a second one would collide with it. */
  const updateInFlight = () => active !== null || card?.phase === 'installing'

  /** Whether restarting right now would interrupt something the user cares about.
   *  Unknown is busy: a renderer that has not mounted yet (or stopped heartbeating)
   *  cannot prove that an automatic restart is safe. With the hosted workspace open
   *  its page is the one that knows; the hidden local renderer still counts while
   *  it is fresh and says busy. */
  const appIsBusy = () => {
    const now = Date.now()
    if (hostedOpen()) {
      return (
        hosted.activity(now) !== 'idle' ||
        busy.busy(now) ||
        (busy.fresh(now) && sessionOpen)
      )
    }
    return !busy.idle(now) || sessionOpen
  }

  /** After any activity report: where the current idle stretch began, if one has.
   *  `lapsed`: the report follows a silence, so time before it was not idle. */
  function settle(now, lapsed) {
    if (appIsBusy()) idleSince = 0
    else if (!idleSince || lapsed) idleSince = now
  }
  let inputPauseSeen = false
  let zeroIdleSamples = 0

  /** No work running and no keyboard/mouse input for the settle time: a prompt being typed has
   *  no turn yet, so restarting then kills the turn it is about to start. */
  function quietEnoughToRestart() {
    if (appIsBusy()) return false
    const seconds = powerMonitor.getSystemIdleTime()
    if (seconds > 0) inputPauseSeen = true
    else zeroIdleSamples++
    return (
      seconds * 1000 >= IDLE_SETTLE_MS ||
      (!inputPauseSeen && zeroIdleSamples >= INPUT_PROBE_SAMPLES)
    )
  }

  function canSelfUpdate() {
    if (process.platform !== 'darwin') return true
    return isMacBundleSelfUpdatable(macAppBundlePath(process.execPath))
  }

  function showDownload(download) {
    setCard({
      phase: 'downloading',
      fraction: download.fraction,
      ...offerOf(download.version),
    })
  }

  /**
   * Download it, then do `when` with it: 'now' for a user who already chose to
   * restart, 'ask' to put up the ready card and let them choose, and 'auto' for
   * the launch path — which nobody asked for, so it installs at once unless
   * that would land on a running turn.
   *
   * `quiet` downloads with no card and no taskbar progress: a release found
   * mid-session is not worth interrupting anyone over until it can be installed.
   */
  async function update(version, when, { quiet = false } = {}) {
    if (updateInFlight()) return
    if (!canSelfUpdate()) {
      // Downloading a package this bundle can never apply just burns bandwidth.
      setCard({ phase: 'translocated', ...offerOf(version) })
      return
    }

    const token = CancellationToken ? new CancellationToken() : undefined
    const download = { version, token, cancelled: false, quiet, fraction: 0 }
    active = download
    if (!quiet) showDownload(download)

    const onProgress = ({ percent }) => {
      if (download.cancelled) return
      download.fraction = Number.isFinite(percent)
        ? Math.min(1, Math.max(0, percent / 100))
        : 0
      // read on every frame: a menu check can bring a quiet download on screen
      if (download.quiet) return
      setProgress(download.fraction)
      showDownload(download)
    }
    autoUpdater.on('download-progress', onProgress)

    let failure = null
    try {
      await autoUpdater.downloadUpdate(token)
    } catch (error) {
      failure = error
    } finally {
      // Release download resources before publishing its result; a late progress
      // event must not redraw a download the user has already been given back.
      autoUpdater.off('download-progress', onProgress)
      if (!download.quiet) setProgress(-1)
      if (active === download) active = null
    }

    if (download.cancelled) return
    if (failure) {
      console.error(
        '[updater] update download failed:',
        failure?.message || failure,
      )
      // Leave the update on the table and keep both recovery paths in Freebuff.
      setCard({ phase: 'failed', stage: 'download', ...offerOf(version) })
      return
    }
    downloaded = version
    recordPending((previous) =>
      pendingUpdate.downloaded(previous, { version, from: currentVersion }),
    )
    if (when === 'now' || (when === 'auto' && !hostedOpen() && quietEnoughToRestart())) {
      installDownloaded(version)
      return
    }
    if (when === 'auto') {
      // A turn is running (a restart auto-resumes one, so this is common at
      // launch), or the hosted workspace is open, where a restart always waits
      // for a settled idle minute and the broker's word. idleSince is left as
      // it is: they may already be partway through the settle time.
      setCard({ phase: 'armed', ...offerOf(version) })
      maybeIdleInstall()
      return
    }
    setCard({ phase: 'ready', ...offerOf(version) })
  }

  /** Hand off to the installer and restart. Only ever called post-download. */
  function installDownloaded(version) {
    if (card?.phase === 'installing') return
    setCard({ phase: 'installing', ...offerOf(version) })
    // Armed before the handoff, not after: a throw below reports the failure
    // itself, and setCard then disarms this.
    installTimer = setTimeout(
      () => installFailed(new Error('the installer did not start')),
      INSTALL_TIMEOUT_MS,
    )
    installTimer.unref?.()
    recordPending((previous) =>
      pendingUpdate.installStarted(previous, { via: 'restart', at: Date.now() }),
    )
    try {
      // Not silent on Windows. The app is gone for the minute or more NSIS takes,
      // and a silent run shows nothing in that time: people reopened Freebuff
      // mid-install, or shut down, and were left with no app. With its window
      // the installer says it is installing, gives Windows a reason to show on
      // its shutdown screen while it runs (ShutdownBlockReasonCreate, which
      // electron-builder's template calls only when not silent), and shows its
      // own error if it fails instead of exiting without a word. It relaunches
      // the app when done.
      autoUpdater.quitAndInstall(false, true)
    } catch (error) {
      installFailed(error)
    }
  }

  /**
   * Something after the download went wrong: Squirrel.Mac refusing to stage it,
   * the installer handoff, or (INSTALL_TIMEOUT_MS) an install that neither took
   * the app down nor said anything. The download is written off rather than
   * retried in place — once Squirrel has failed, quitAndInstall would wait
   * forever for a staged update that is never coming — so Try again downloads
   * it again.
   */
  function installFailed(error) {
    if (!downloaded) return // already reported
    console.error('[updater] update install failed:', error?.message || error)
    const version = downloaded
    downloaded = null
    // Only a failure the user watched happen retries straight into a restart.
    const stage = card?.phase === 'installing' ? 'install' : 'download'
    setCard({ phase: 'failed', stage, ...offerOf(version) })
  }

  // Check and download failures reject their own promises and are handled
  // there. What arrives only as an event is everything after a download:
  // macOS staging it with Squirrel, which carries on after downloadUpdate
  // resolves, and the final native install step.
  autoUpdater.on('error', (error) => {
    if (active || !downloaded) return
    installFailed(error)
  })

  function cancelDownload() {
    if (!active) return
    active.cancelled = true
    declined.add(active.version)
    try {
      active.token?.cancel()
    } catch (error) {
      // Without a token the bytes keep coming, but nothing will be installed.
      console.warn('[updater] could not cancel download:', error?.message || error)
    }
    setProgress(-1)
    setCard(null)
  }

  /** Put work the user cannot see back on screen: they asked what is going on. */
  function reveal() {
    if (active) {
      if (active.cancelled) return
      active.quiet = false
      showDownload(active)
    } else if (downloaded && !card) {
      setCard({ phase: 'ready', ...offerOf(downloaded) })
    }
  }

  /** Reject rather than hang forever on a socket that will never answer. */
  function withTimeout(promise) {
    let timer
    const timeout = new Promise((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error('update check timed out')), CHECK_TIMEOUT_MS)
      timer.unref?.()
    })
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
  }

  /**
   * `launch` downloads and installs without asking; `session` downloads
   * quietly and asks once it is on disk; `interactive` is the menu item, which
   * answers with a sheet because someone is waiting on it. `settings` is the
   * Settings button: it answers with the outcome instead of a sheet, since the
   * page shows it inline. A release found by either explicit check downloads in
   * the corner card.
   *
   * Resolves to { status, version? } for the settings page; other callers
   * ignore it.
   */
  async function checkNow(mode = 'session') {
    const fromSettings = mode === 'settings'
    const interactive = mode === 'interactive' || fromSettings
    // The menu item answers with a sheet, which only a window that can render
    // cards can show; a hosted page that has not subscribed cannot.
    if (mode === 'interactive' && hostedOpen() && !hosted.listening()) {
      answerNatively = true
      announcedDownload = null
    }
    const show = (next) => {
      if (mode === 'interactive') setCard(next)
    }
    if (checking || card?.phase === 'installing') return { status: 'in-progress' }
    // A release is already on its way in, and nothing newer can install before
    // it does, so the checker stands down until the restart.
    if (active || downloaded) {
      if (interactive) reveal()
      // reveal() leaves a card already on screen alone, `armed` included, so
      // a native answer has to be given for it here.
      if (answerNatively && card) presentNatively(card)
      return { status: 'in-progress' }
    }
    if (!isPackaged) {
      show({ phase: 'unavailable', currentVersion })
      return { status: 'unavailable' }
    }

    show({ phase: 'checking', currentVersion })
    checking = true
    if (!interactive) nextCheckAt = Date.now() + CHECK_INTERVAL_MS
    let result
    try {
      result = await withTimeout(autoUpdater.checkForUpdates())
      // electron-updater returns null when disabled (for example, an extracted
      // Linux app with no APPIMAGE). A skipped check is not proof we're current.
      if (typeof result?.isUpdateAvailable !== 'boolean') {
        throw new Error('The updater did not check for updates')
      }
    } catch (error) {
      console.error('[updater] check failed:', error?.message || error)
      // Offline now shouldn't mean no updates for the whole two-hour interval.
      nextCheckAt = Date.now() + RETRY_AFTER_FAILURE_MS
      show({ phase: 'check-failed', currentVersion })
      return { status: 'failed' }
    } finally {
      checking = false
    }

    if (!result.isUpdateAvailable) {
      show({ phase: 'current', currentVersion })
      return { status: 'current' }
    }

    // "available" with nothing to name is not something to download.
    const version = result.updateInfo?.version
    if (!version) {
      console.error('[updater] update reported with no version')
      show({ phase: 'check-failed', currentVersion })
      return { status: 'failed' }
    }
    latest = { version, notes: releaseNotesOf(result.updateInfo) }

    if (interactive) {
      // Someone asked, so the download is visible from the first byte, and a
      // version they cancelled or waved off earlier is fair game again.
      detach(update(version, 'ask'))
      return { status: 'available', version }
    }
    if (declined.has(version)) return { status: 'available', version }

    if (mode === 'launch') {
      await update(version, 'auto')
      return
    }

    // Mid-session. A card still waiting on an answer (a failure, a check the
    // user left open) is not swept aside for something they did not ask for.
    if (card) return
    // A hosted page that cannot show the ready card cannot ask, so the update
    // installs once the workspace is idle instead of waiting on it forever.
    await update(version, hostedOpen() && !hosted.listening() ? 'auto' : 'ask', { quiet: true })
  }

  /** Install a downloaded update once the app has been quiet long enough. */
  function maybeIdleInstall() {
    if (card?.phase !== 'armed') return
    // No fresh word from the renderer is not the same as "idle" (busy.cjs).
    if (!quietEnoughToRestart()) return
    if (!idleSince || Date.now() - idleSince < IDLE_SETTLE_MS) return
    if (!hostedOpen()) {
      installDownloaded(card.version)
      return
    }
    // The hosted page reports its own work; local agents run in the broker,
    // which a quit asks too (hosted-workspace.cjs checkQuit).
    if (confirming) return
    confirming = true
    const armed = card
    detach(
      Promise.resolve()
        .then(() => hosted.confirmIdle())
        .then((idle) => {
          // Anything may have happened while the broker answered: Cancel, an
          // install the user chose, a turn starting.
          if (idle && card === armed && quietEnoughToRestart())
            installDownloaded(armed.version)
        })
        .finally(() => {
          confirming = false
        }),
    )
  }

  function tick() {
    maybeIdleInstall()
    if (Date.now() < nextCheckAt) return
    detach(checkNow('session'))
  }

  // The renderer owns the busy signal (busy.cjs): it already knows about every running
  // turn and queued item across all tabs, and main would otherwise have to poll it. The
  // listener lives here, but the state it feeds is shared — main.cjs's quit guard reads it.
  ipcMain.on('update:busy', (_event, value, hasSession = false, sponsoredRuns = []) => {
    const isBusy = !!value
    sessionOpen = !!hasSession
    const now = Date.now()
    const lapsed = !busy.fresh(now)
    busy.record(isBusy, now, sponsoredRuns)
    // Behind the hosted workspace the local renderer can be throttled into
    // lapses that say nothing about whether the user is working.
    settle(now, lapsed && !hostedOpen())
    maybeIdleInstall()
  })

  // A renderer that mounts (or reloads) mid-download would otherwise have no way
  // to know there is anything to show — including the Cancel button.
  ipcMain.handle('update:pending', () => card)

  ipcMain.handle('update:version', () => currentVersion)
  ipcMain.handle('update:check', () => checkNow('settings'))

  ipcMain.handle('update:action', (_event, action) => act(action))

  /** A card's button, from either window or a native dialog. */
  function act(action) {
    if (!card) return 'ignored'
    const { phase, version } = card
    if (action === 'install') {
      // Downloaded, and waiting either for an answer or for a quiet moment:
      // this is that moment.
      if (phase !== 'ready' && phase !== 'armed') return 'ignored'
      installDownloaded(version)
      return 'installing'
    }
    if (action === 'install-when-idle') {
      if (phase !== 'ready') return 'ignored'
      // Never count idle time from before the user asked, so choosing this while
      // already idle still leaves them a beat before the app restarts.
      idleSince = appIsBusy() ? 0 : Date.now()
      setCard({ phase: 'armed', ...offerOf(version) })
      maybeIdleInstall()
      return 'armed'
    }
    if (action === 'retry') {
      if (phase !== 'failed') return 'ignored'
      // A failed install was a restart the user had already chosen; a failed
      // download goes back to letting them choose.
      const restart = card.stage === 'install'
      detach(update(version, restart ? 'now' : 'ask'))
      return restart ? 'installing' : 'downloading'
    }
    if (action === 'cancel') {
      // The same word in both places, and it means the same thing: stop. What
      // there is to stop differs — a download, or a restart that is waiting.
      if (phase === 'downloading') cancelDownload()
      else if (phase === 'armed')
        setCard({ phase: 'ready', ...offerOf(version) })
      else return 'ignored'
      return 'cancelled'
    }
    if (action === 'check-again') {
      if (phase !== 'check-failed') return 'ignored'
      detach(checkNow('interactive'))
      return 'checking'
    }
    if (action === 'manual-download') {
      if (
        phase !== 'failed' &&
        phase !== 'translocated' &&
        phase !== 'check-failed'
      ) {
        return 'ignored'
      }
      const recoveryCard = card
      // They are installing it by hand; the background check must not raise
      // the same problem again this session.
      if (version) declined.add(version)
      setCard(null)
      detach(
        Promise.resolve()
          .then(() => shell.openExternal(downloadUrl))
          .catch((error) => {
            // The system browser is the last recovery path. If the handoff
            // fails, put the actionable card back unless another state won.
            if (card === null) setCard(recoveryCard)
            throw error
          }),
      )
      return 'opened-download'
    }
    if (action === 'later') {
      if (
        phase === 'downloading' ||
        phase === 'armed' ||
        phase === 'installing'
      ) {
        return 'ignored'
      }
      // A ready update still installs when the app quits (Windows: at the next
      // launch). A problem waved off
      // is not raised again this session; the next launch tries afresh.
      if (phase === 'failed' || phase === 'translocated') declined.add(version)
      setCard(null)
      return 'dismissed'
    }
    // Anything else is a renderer this build does not know about. Dismissing the
    // card is a state change, so it is not a safe thing to fall through to.
    return 'ignored'
  }

  if (autoChecksEnabled) {
    nextCheckAt = Date.now()
    setTimeout(() => detach(checkNow('launch')), FIRST_CHECK_DELAY_MS)
    setInterval(tick, TICK_MS).unref?.()
    try {
      // Timers do not run while the machine sleeps, which is most of the time
      // between one workday and the next.
      powerMonitor?.on?.('resume', tick)
    } catch (error) {
      console.warn('[updater] powerMonitor unavailable:', error?.message || error)
    }
  }

  singleton = {
    checkNow,
    /** The card on screen, for a window that mounts (or reloads) mid-update. */
    pending: () => card,
    act,
    /** The hosted page reported its activity (hosted-workspace.cjs). */
    noteActivity: (lapsed = false) => {
      settle(Date.now(), lapsed)
      maybeIdleInstall()
    },
    /** Whether the quit under way is this module's restart into an update, which relaunches at
     *  once: main asks the orchestrator to keep paid hours held for the relaunch rather than end
     *  them (docs/crash-safety.md). A normal quit, even one that installs a downloaded update on
     *  the way out, is not one. */
    restartingForUpdate: () => card?.phase === 'installing',
    /** Whether restarting only the orchestrator now (an installed hot bundle,
     *  orchestrator-idle-restart.cjs) would interrupt nothing: the rules a deferred install
     *  restarts the whole app by (no work, no keyboard or mouse input for IDLE_SETTLE_MS, and the
     *  broker's word while the hosted workspace is open), and no update mid-install. Unknown is
     *  busy, as there. */
    idleForRestart: async () => {
      if (card?.phase === 'installing') return false
      if (!quietEnoughToRestart()) return false
      if (!idleSince || Date.now() - idleSince < IDLE_SETTLE_MS) return false
      if (!hostedOpen()) return true
      // anything may have started while the broker answered
      return (await hosted.confirmIdle()) && quietEnoughToRestart()
    },
  }
  return singleton
}

module.exports = { init, installAtLaunch }
