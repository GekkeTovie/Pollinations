/**
 * Freebuff — Electron main process (the shell side of the
 * Electron-shell + Bun-orchestrator split described in the README).
 *
 * Electron's main process runs Node, not Bun. To honor "Bun main process"
 * (reuse sdk/ + agent-runtime, which export Bun-targeted TS) the shell spawns
 * the Bun orchestrator as a child process and talks to it over local HTTP/SSE
 * on 127.0.0.1. The renderer is the existing self-contained UI the Bun server
 * serves, so there is no separate renderer build step.
 *
 * Two run modes, see resolveOrchestrator():
 *   - dev: spawn a system `bun` on the TS source (src/server/main.ts).
 *   - packaged: spawn the Bun binary shipped in app resources on the pre-bundled
 *     orchestrator.js (scripts/fetch-bun.ts + scripts/build-orchestrator.ts,
 *     wired into the app via the electron-builder extraResources config). The
 *     user needs no system Bun.
 *
 *   bun --cwd freebuff-desktop run app        # launch from source (dev)
 */

const { app, BrowserWindow, Menu, nativeTheme, shell, dialog, ipcMain, webContents, clipboard, safeStorage, net: electronNet, protocol, powerSaveBlocker } = require('electron')
const { hasRemoteDebuggingSwitch } = require('./debug-switches.cjs')
if (app.isPackaged && hasRemoteDebuggingSwitch(process.argv)) app.exit(1)
for (const stream of [process.stdout, process.stderr]) {
  stream.on('error', (error) => {
    if (error?.code !== 'EPIPE') throw error
  })
}
const { execFileSync, spawn } = require('node:child_process')
const { randomUUID } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const http = require('node:http')
const net = require('node:net')
const updater = require('./updater.cjs')
const orchestratorBundles = require('./orchestrator-bundle.cjs')
const {
  binaryIdentity,
  bunLaunchArgs,
  bunRuntimeCandidates,
  chooseBunRuntime,
  createRuntimeMemory,
  installerFlavor,
  probeBunRuns,
  retryOnBaseline,
  startWithRetries,
  waitForInstall,
} = require('./bun-runtime.cjs')
const { createCdpBridge } = require('./cdp-bridge.cjs')
const { createMcpConsentBridge } = require('./mcp-consent-bridge.cjs')
const { withBoundedBoot } = require('./boot-step.cjs')
const { loadAppURL } = require('./app-load.cjs')
const { createSecretStore } = require('./mcp-secret-store.cjs')
const { createMemorySafeStorage } = require('./memory-safe-storage.cjs')
const { createConsentWindow } = require('./consent-window.cjs')
const { createHostedWorkspace, MEDIA_SCHEME, MEDIA_SCHEME_PRIVILEGES } = require('./hosted-workspace.cjs')
const { createDisplayCacheReset } = require('./display-cache-reset.cjs')
// Chromium fixes scheme privileges at startup, so this precedes `ready` (hosted-workspace.cjs).
protocol.registerSchemesAsPrivileged([{ scheme: MEDIA_SCHEME, privileges: MEDIA_SCHEME_PRIVILEGES }])
const { installDictationPermissions } = require('./dictation-permissions.cjs')
const composerContents = new WeakSet()
const { windowChrome } = require('./window-chrome.cjs')
const { createShellLifetimeServer } = require('./shell-lifetime.cjs')
const { surfaceWindow } = require('./surface-window.cjs')
const { installFileNavigation } = require('./file-navigation.cjs')
const { resolveRevealTarget } = require('./reveal-path.cjs')
const { keepTransientFile, saveClipboardImage } = require('./kept-attachments.cjs')
const { readImage } = require('./attachment-preview.cjs')
const { downloadThreadFile } = require('./file-download.cjs')
const { detectOpenTargets, openIn } = require('./open-in.cjs')
const openInApp = (request) => openIn(request, { shell, clipboard, spawn })
const {
  createAdContextReader,
  createResumeClock,
  installMethodOf,
  installedEditorDetector,
} = require('./ad-context.cjs')
const { createBusySignal } = require('./busy.cjs')
const { createKeepAwake } = require('./keep-awake.cjs')
const { createShellTheme } = require('./shell-theme.cjs')
const { splashHtml } = require('./splash.cjs')
const { describeFailure } = require('./orchestrator-failure.cjs')
const { IDLE_RESTART_SETTLE_MS, createStartupDeadline, readyLineBudgetMs } = require('./orchestrator-startup.cjs')
const {
  apiHost,
  crashRecord,
  readAnalyticsId,
  shipCrashRecord,
} = require('./orchestrator-crash-telemetry.cjs')
const { createBootTelemetry } = require('./boot-telemetry.cjs')
const { createDesktopAcquisition } = require('./desktop-acquisition.cjs')
const { fixPath } = require('./shell-path.cjs')
const { detectSigning } = require('./signing.cjs')
const { appMenuTemplate, createMenuRouter, updateMenuShortcuts } = require('./app-menu.cjs')
const { createInterfaceZoom } = require('./interface-zoom.cjs')
const { attachmentDialogProperties } = require('./attachment-dialog.cjs')
const { announceUpdateRestart, postMutation, requestOrchestratorRestart, setLaunchCookie } = require('./orchestrator-request.cjs')
const { createOrchestratorIdleRestart } = require('./orchestrator-idle-restart.cjs')
const { stopOrchestratorProcess } = require('./orchestrator-stop.cjs')
const { LAUNCH_SECRET_ENV_KEYS, launchBootstrapLine, redactLaunchId } = require('./launch-bootstrap.cjs')
const { watchRenderer } = require('./renderer-health.cjs')
const { watchAppMemory } = require('./app-memory.cjs')
const { createWindowLoads } = require('./window-loads.cjs')
const { apiTokenReply, isTrustedAppSender } = require('./ipc-sender.cjs')
const { attachTextContextMenu, installTextEditing } = require('./text-context-menu.cjs')
const { FREEBUFF_DISCORD_CLIENT_ID, createDiscordPresence, discordIpcPaths } = require('./discord-presence.cjs')
const { backendStatePath, realStatePath, resolveStatePath, sourceUserDataDir } = require('./desktop-profile.cjs')
const rendererHealth = new WeakMap()
// Why each window's page loaded; the renderer reports it when a boot was not a plain launch.
const windowLoads = createWindowLoads()
const {
  planRelaunch,
  resolveRelaunchExecPath,
  describeSandboxFailure,
  NO_SANDBOX,
} = require('./linux-launch.cjs')
const { readBuildBackend } = require('./build-backend.cjs')

// A packaged test build for a backend other than production names its hosts in build-backend.json
// (build-backend.cjs). Applied before anything reads them, so main, the hosted window and the
// orchestrator it starts all point at that backend. Release and source builds have none.
const buildBackend = app.isPackaged ? readBuildBackend() : null
if (buildBackend) Object.assign(process.env, buildBackend.env)

// Keep the last ~3000 chars of orchestrator stderr for the failure dialog.
const STDERR_TAIL_CHARS = 3000
function appendTail(tail, text) {
  return (tail + text).slice(-STDERR_TAIL_CHARS)
}

// `close` is what builds a startup diagnostic, because it fires only once stdio has drained into
// the log and the excerpt. But it waits for every pipe to be closed, and a grandchild that
// inherited them can hold one open for as long as it likes — while `exit` has already told the
// startup timer the process is gone, so the timer declines to report anything. That combination
// settles nothing: no dialog, no quit, a window on the splash forever, which is the exact
// undiagnosable shape boot-step.cjs exists to prevent elsewhere. So an exit whose `close` does not
// follow within this long gets reported from the exit instead.
const CLOSE_AFTER_EXIT_GRACE_MS = 3000


// Launched from Finder/Dock, launchd gives us a minimal PATH with no Homebrew and
// no ~/.bun/bin, and every child inherits it — so the orchestrator and its agent
// harnesses can't find `bun`, `codex`, or anything else the user installed. Repair
// PATH from the login shell HERE, at module load, before a single child is spawned.
//
// Runs before `app` is ready (so no log dir yet): buffer the one-line diagnostic
// and flush it into the orchestrator log once createStderrCapture establishes the
// dir. This is the SECOND silent "Codex not found only in the packaged build" PATH
// bug — the breadcrumb makes any third one a log read, not a repro hunt.
let pathRepairDiag = ''
fixPath({
  log: (line) => {
    pathRepairDiag = line
    console.error(line)
  },
})

// In-app update checker (see updater.cjs). Wired up once boot succeeds; the
// "Check for Updates…" menu item calls through this handle. Null until boot.
/** @type {{ checkNow: (mode?: 'launch' | 'session' | 'interactive' | 'settings') => Promise<unknown>, restartingForUpdate: () => boolean } | null} */
let updateChecker = null

function checkForUpdatesInteractive() {
  void updateChecker?.checkNow('interactive')
}

// Is the app in the middle of something? Answered by the renderer's `update:busy`
// heartbeat, which the updater listens for; both it and the quit guard read this one
// instance rather than each keeping its own idea of what the app is doing.
const busySignal = createBusySignal()

const PKG_DIR = path.join(__dirname, '..')
const { readBuildSha, readTransition, recordTransition } = require('./build-identity.cjs')
const { clearStaleCaches, versionChanged } = require('./stale-caches.cjs')
const desktopBuildSha = app.isPackaged ? readBuildSha(path.join(process.resourcesPath, 'orchestrator', 'build-info.json')) : null
// The packaged app's Info.plist / .ico / .png bundle the right icon, but in dev
// the OS would otherwise show Electron's default icon. Point at our PNG so dev
// looks the same as packaged. The file is generated by scripts/build-icon.ts.
const APP_ICON_PATH = path.join(PKG_DIR, 'build', 'icon.png')

/** @type {import('node:child_process').ChildProcess | null} */
let serverProc = null
/** @type {Promise<void> | null} */
let serverStopPromise = null
// Port the orchestrator listens on (set in boot); crash restarts reuse it so
// appUrl/appOrigin stay valid and the renderer just reconnects.
/** @type {number | null} */
let serverPort = null
/**
 * The launch secret this Electron process minted for the current orchestrator.
 *
 * It is the orchestrator's proof that an `/api/` request — any of them, reads,
 * the event stream and the terminal WebSocket included — came from OUR
 * renderer and not from something else on the machine: another process or
 * account, or a sponsored run's shell, for which `127.0.0.1:<port>` is one curl
 * away. The Origin checks cannot answer that question: they admit a request
 * with no `Origin` header by design, and a curl has none.
 *
 * It reaches the renderer over IPC (for the header its fetches carry) and as an
 * HttpOnly cookie planted in the app's own session (for the EventSource and
 * WebSocket, which cannot set headers; see `setLaunchCookie`), and NEVER
 * through argv, a file, or a response body. Argv is readable with `ps` by anything running as the same
 * user, which on macOS includes a sandboxed run (the seatbelt profile allows
 * `sysctl-read`, which is how `ps` enumerates). IPC is reachable only by a
 * window this process created.
 */
let apiLaunchToken = null
// Crash-restart budget: up to 3 respawns; refreshed after 60s of uptime.
let restartAttempts = 0
let lastSpawnAt = 0
// loopback cdp bridge (cdp-bridge.cjs): the only channel through which the orchestrator can
// drive a preview <webview>, since webContents.debugger is a main-process api
let cdpBridge = null
// the orchestrator cannot be the authority for running a third-party program: /api/ authenticates the
// renderer, which displays untrusted output, not the user's intent. It asks here, and a human answers.
let mcpConsentBridge = null

// The orchestrator owns one authenticated client connection. A shell crash closes the server side,
// which is a reliable parent-death signal on Windows without inherited anonymous-pipe handles.
let shellLifetime = null
/** @type {BrowserWindow | null} */
let mainWindow = null
let legacyAppMenu = null
// How this copy is signed (signing.cjs) — probed once in boot(), ships to the
// orchestrator via env so it rides the launch analytics event.
/** @type {{ state: string, team?: string } | null} */
let signing = null
let shuttingDown = false
let quitting = false

/**
 * Whether windows are closing because the app is going away: a quit, or the
 * updater's install restart. The second matters because Electron closes every
 * window BEFORE emitting `before-quit` when `quitAndInstall` runs, so `quitting`
 * is still false then; a close guard that cancelled those closes left the
 * install stuck on "Installing Freebuff <version>" (2026-10-12).
 */
function appIsLeaving() {
  return quitting || !!updateChecker?.restartingForUpdate()
}
// The single trusted origin the renderer is allowed to live at (set in boot()
// once the orchestrator port is known). Navigation / new-window requests to any
// other origin are denied and handed to the system browser, so the preload
// bridge never rides along to an untrusted document.
/** @type {string | null} */
let appOrigin = null
// The URL the renderer loads (orchestrator origin, or the Vite dev server). Held
// at module scope so a macOS dock re-activate can reattach to the live
// orchestrator instead of spawning a second one.
/** @type {string | null} */
let appUrl = null

// The hosted page has its own session, preload and window. appUrl/appOrigin
// remain the local broker's address and are never repointed at cloud content.
const hostedWorkspace = createHostedWorkspace({
  BrowserWindow,
  packaged: app.isPackaged,
  apiOrigin: process.env.NEXT_PUBLIC_CODEBUFF_APP_URL,
  authOrigin: process.env.FREEBUFF_AUTH_HOST || process.env.NEXT_PUBLIC_CODEBUFF_APP_URL,
  session: require('electron').session,
  ipcMain,
  dialog,
  showItemInFolder: (target) => shell.showItemInFolder(target),
  getLocalWindow: () => mainWindow,
  isLocalSender: (event) => isTrustedAppSender(event, isAppUrl),
  isQuitting: appIsLeaving,
  requestQuit,
  browserNative: () => browserNative,
  windowOptions: () => ({ ...windowChrome(process.platform, shellColors()),
    ...(fs.existsSync(APP_ICON_PATH) ? { icon: APP_ICON_PATH } : {}) }),
  diagnoseFolders: () => ({ userData: app.getPath('userData'), logs: app.getPath('logs'), crashDumps: app.getPath('crashDumps') }),
  displayCaches: () => displayCacheReset,
  openTargets: detectOpenTargets,
  openIn: openInApp,
  attachWindow: (win) => {
    // Hosted UI scales from its account preference, never this machine's native zoom file.
    win.webContents.setZoomFactor(1)
    win.webContents.on('did-finish-load', () => win.webContents.setZoomFactor(1))
    win.webContents.on('zoom-changed', (event, direction) => {
      event.preventDefault()
      hostedWorkspace.sendMenuCommand(direction === 'in' ? 'zoom-in' : 'zoom-out')
    })
    attachTextContextMenu(win.webContents)
  },
  onFocus: () => buildHostedMenu(),
  // The updater starts after boot; the hosted page can report activity before it does.
  updates: () => updateChecker,
  onActivity: (lapsed) => updateChecker?.noteActivity(lapsed),
  onTheme: (theme, colors, senderId) => shellTheme.set(theme, colors, senderId),
  onShortcuts: (bindings) => {
    if (hostedWorkspace.ownsWindow(BrowserWindow.getFocusedWindow()))
      updateMenuShortcuts(Menu.getApplicationMenu(), bindings)
  },
  report: (data) => reportWorkspaceDiagnostic(data),
  appVersion: app.getVersion(),
  buildSha: desktopBuildSha ?? '',
  getInterfaceSize: () => interfaceZoom.get(),
  openExternal,
  localRequest: async (operation, value) => {
    if (!serverPort || !apiLaunchToken) throw new Error('Desktop is still starting')
    const response = await fetch(`http://127.0.0.1:${serverPort}/api/hosted-workspace/${operation}`, {
      method: value === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', 'x-freebuff-launch-id': apiLaunchToken },
      ...(value === undefined ? {} : { body: JSON.stringify(value) }),
      redirect: 'error', signal: AbortSignal.timeout(operation === 'runtime' ? 15 * 60_000 : 60_000),
    })
    const result = await response.json()
    if (!response.ok) throw Object.assign(new Error(typeof result?.error === 'string' ? result.error : 'The desktop workspace is unavailable'), { status: response.status })
    return result
  },
  // The same route, read as a stream (the Publish button's NDJSON progress); the caller owns cancellation.
  localStream: async (operation, value, signal) => {
    if (!serverPort || !apiLaunchToken) throw new Error('Desktop is still starting')
    return fetch(`http://127.0.0.1:${serverPort}/api/hosted-workspace/${operation}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-freebuff-launch-id': apiLaunchToken },
      body: JSON.stringify(value), redirect: 'error', signal,
    })
  },
})

// The account's notifications (docs/freebuff-notifications.md): the orchestrator holds the stream,
// main shows them and opens the chat on a click.
require('./cloud-notifications.cjs').installCloudNotifications({
  fetch,
  Notification: require('electron').Notification,
  server: () => (serverPort && apiLaunchToken ? { port: serverPort, launchId: apiLaunchToken } : null),
  hostedWorkspace,
  getMainWindow: () => mainWindow,
  openMainWindow: () => boot(),
  focusApp: () => app.focus({ steal: true }),
})

const SHELL_THEMES = {
  dark: {
    background: '#1a1b1b',
    overlay: '#1a1b1b',
    overlaySymbol: '#ebecea',
    // the renderer's --surface-2 / --brand-dim: the splash bar and the one the app holds after it
    // are the same bar, and a colour change between them would show as a flicker
    splashTrack: '#191b1a',
    splashBar: '#578c32',
  },
  light: {
    background: '#edeeed',
    overlay: '#edeeed',
    overlaySymbol: '#181a19',
    splashTrack: '#f3f4f3',
    splashBar: '#507e35',
  },
}
function shellColors() {
  const colors = SHELL_THEMES[resolvedTheme()]
  const titleBarColors = shellTheme.titleBarColors()
  return titleBarColors
    ? { ...colors, overlay: titleBarColors.color, overlaySymbol: titleBarColors.symbolColor }
    : colors
}

// What to actually paint. Under 'system' the answer is Electron's, which tracks the OS and moves on
// its own when macOS switches appearance at sunset. Only called after app-ready, where
// nativeTheme is live and themeSource has been pointed at the preference.
// Anything that paints goes through here, because the preference 'system' has no colour of its own.
function resolvedTheme() {
  const themePref = shellTheme.pref()
  if (themePref !== 'system') return themePref
  return nativeTheme.shouldUseDarkColors ? 'dark' : 'light'
}

// Override package.json's "@codebuff/freebuff-desktop" name — that string leaks
// into the macOS app menu, About panel, and Windows taskbar/AppUserModelId.
app.setName('Freebuff')
app.setAppUserModelId('com.freebuff.desktop')
if (process.platform === 'darwin' && app.setAboutPanelOptions) {
  app.setAboutPanelOptions({ name: 'Freebuff' })
}

// The profile, before the first userData read below: a source build gets its own state file and its own
// Electron profile beside it, so it runs alongside the installed app instead of losing the
// single-instance lock to it (desktop-profile.cjs). An explicit --user-data-dir (drive, dev:staging,
// the packaged e2e) is Electron's to apply and is left alone. Logs follow userData: macOS keys them on
// the app NAME, so without this both apps would recreate one orchestrator-stderr.log at each launch.
// A build for another backend gets its own profile and, below, its own Electron profile, like a source build.
const profile = resolveStatePath({
  override: buildBackend
    ? backendStatePath({ override: process.env.FREEBUFF_DESKTOP_STATE_PATH, backend: buildBackend.name })
    : process.env.FREEBUFF_DESKTOP_STATE_PATH,
  packaged: app.isPackaged,
})
const buildTransitionFile = `${profile.statePath}.build-transition.json`
// read before it is rewritten: the first launch of a new version clears Chromium's rebuildable caches
const appVersionChanged = versionChanged(readTransition(buildTransitionFile), app.getVersion())
const buildTransition = recordTransition(buildTransitionFile, app.getVersion(), desktopBuildSha)
if (profile.refused) {
  console.warn(`[profile] ${profile.refused} is the installed app's profile; this source build uses ${profile.statePath}`)
}
// The shell's own /api/logs rows go through Chromium's network stack: unlike Node's fetch, it uses the
// OS's certificates and proxy settings, so the rows still arrive from a machine whose antivirus or
// corporate proxy intercepts HTTPS.
// Independent of the native service: startup and renderer crashes still reach Axiom.
const { createDiagnosticOutbox } = require('./diagnostic-outbox.cjs')
const shellDiagnostics = createDiagnosticOutbox({
  file: `${profile.statePath}.shell-diagnostics.json`,
  send: async (records) => {
    const response = await electronNet.fetch(`${apiHost()}/api/logs`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ records }), signal: AbortSignal.timeout(5_000),
    })
    return response.ok
  },
})
const diagnosticLast = new Map()
function reportWorkspaceDiagnostic(data) {
  if (!app.isPackaged && process.env.FREEBUFF_SHIP_LOGS !== 'true') return
  const key = `${data.stage}:${data.outcome}:${data.fingerprint ?? ''}`
  if (data.outcome === 'failed' && Date.now() - (diagnosticLast.get(key) ?? 0) < 60_000) return
  if (diagnosticLast.size > 200) diagnosticLast.clear()
  diagnosticLast.set(key, Date.now())
  shellDiagnostics.enqueue({
    level: data.outcome === 'failed' ? 'error' : 'info', event: 'desktop.workspace_shell',
    message: `Desktop ${data.stage} ${data.outcome}`, fingerprint_id: data.fingerprint,
    client_session_id: readAnalyticsId(profile.statePath, fs),
    data: { ...data, version: app.getVersion(), desktopBuildSha, previousAppVersion: buildTransition.previousVersion ?? null,
      platform: process.platform, arch: process.arch, nativeProtocolVersion: 3 },
  })
}
if (app.isPackaged || process.env.FREEBUFF_SHIP_LOGS === 'true') {
  void shellDiagnostics.flush()
  setInterval(() => void shellDiagnostics.flush(), 10_000).unref()
}
const shipShellRecord = (record, options) => {
  // Keep a compact durable diagnostic even if the one-shot detailed crash post fails.
  if (record.level === 'error') reportWorkspaceDiagnostic({ stage: 'native-process', outcome: 'failed',
    fingerprint: record.fingerprint_id })
  return shipCrashRecord(electronNet.fetch, record, options)
}
// Startup telemetry, made before anything can create the state file it checks (boot-telemetry.cjs).
const bootTelemetry = createBootTelemetry({
  isPackaged: app.isPackaged,
  statePath: profile.statePath,
  version: app.getVersion(),
  resourcesPath: process.resourcesPath,
  bootCompleted: () => bootCompleted,
  ship: shipShellRecord,
})
const desktopAcquisition = createDesktopAcquisition({
  isPackaged: app.isPackaged,
  statePath: profile.statePath,
  fetchImpl: electronNet.fetch.bind(electronNet),
})
app.on('will-quit', () => desktopAcquisition.dispose())

/**
 * How the last Windows update this app handed to its installer went, read at the next launch
 * (pending-update.cjs): `installed`, `superseded` by something newer, or `not_installed`, with `via`
 * the in-app restart or a launch, and the minutes in between. An anonymous /api/logs row, like
 * boot-telemetry.cjs's, and only from the installed profile.
 */
function reportUpdateInstall(result) {
  if (!app.isPackaged || profile.statePath !== realStatePath()) return undefined
  return shipShellRecord({
    level: result.outcome === 'not_installed' ? 'warn' : 'info',
    event: 'desktop.update_install',
    client_session_id: readAnalyticsId(profile.statePath, fs),
    data: {
      surface: 'desktop',
      version: app.getVersion(),
      platform: process.platform,
      arch: process.arch,
      ...result,
    },
  })
}

// Keeps this computer from idle-sleeping only while an agent works on it (keep-awake.cjs).
const keepAwake = createKeepAwake({
  powerSaveBlocker,
  working: () => hostedWorkspace.working(),
  report: (outcome, heldMs) => reportWorkspaceDiagnostic({ stage: 'keep-awake', outcome, ...(heldMs !== undefined ? { elapsedMs: heldMs } : {}) }),
})
app.on('will-quit', () => keepAwake.stop())
if (!app.isPackaged || buildBackend) {
  if (!app.commandLine.hasSwitch('user-data-dir')) app.setPath('userData', sourceUserDataDir(profile.statePath))
  app.setAppLogsPath(path.join(app.getPath('userData'), 'logs'))
}

// The window frame's theme and its `theme` mirror file; it follows the app's (shell-theme.cjs).
const shellTheme = createShellTheme({
  fs, file: path.join(app.getPath('userData'), 'theme'), nativeTheme,
  paint: () => paintWindows(),
  windows: () => BrowserWindow.getAllWindows().filter((win) => !browserNative?.isParkingWindow(win)),
})
// Diagnose > Clear display caches moves the graphics caches aside here, before Chromium opens them.
const displayCacheReset = createDisplayCacheReset({ userData: app.getPath('userData'), fs })
// Signed orchestrator hot bundles (orchestrator-bundle.cjs). Offered only to packaged launches.
const orchestratorBundleStore = orchestratorBundles.createBundleStore({
  dir: path.join(app.getPath('userData'), 'orchestrator-bundles'),
  fs,
})
// Every 2 h, by the clock rather than a timer (a laptop that sleeps through a timer never fires it),
// as the updater checks for releases. FREEBUFF_BUNDLE_CHECK_MS shortens it for a packaged test build;
// never below 30 s.
const ORCHESTRATOR_BUNDLE_CHECK_MS = Math.max(30_000, Number(process.env.FREEBUFF_BUNDLE_CHECK_MS) || 2 * 60 * 60_000)
let orchestratorBundleTimer = null
// The bundle the running orchestrator started on, or null for the shipped one (startOrchestrator).
let runningBundleVersion = null
// Set while main is stopping the orchestrator on purpose to start the newest one: its exit is
// expected, so it is neither a crash nor a failed bundle trial ('close' in startOrchestrator).
let expectedRestart = null
/**
 * One `desktop.orchestrator_bundle` row per bundle event: installed, revoked, offered to a launch,
 * passed its trial, or dropped (with why). The trial's retry hides a bad bundle from
 * desktop.boot_failed, so this is the only place a bundle's health shows.
 */
function reportBundle(outcome, version, reason = null, details = null) {
  console.error(`[orchestrator] bundle ${version} ${outcome}${reason ? ` (${reason})` : ''}${details ? ` ${JSON.stringify(details)}` : ''}`)
  if (!app.isPackaged && process.env.FREEBUFF_SHIP_LOGS !== 'true') return
  shellDiagnostics.enqueue({
    level: outcome === 'dropped' ? 'warn' : 'info',
    event: 'desktop.orchestrator_bundle',
    message: `Desktop orchestrator bundle ${outcome}`,
    client_session_id: readAnalyticsId(profile.statePath, fs),
    data: { outcome, bundleVersion: version, reason, ...details, version: app.getVersion(), platform: process.platform, arch: process.arch },
  })
}
displayCacheReset.applyAtStartup()
// A crashed GPU process: its graphics caches are moved aside at the next start, at most once a day.
app.on('child-process-gone', (_event, details) => {
  if (details.type === 'GPU' && (details.reason === 'crashed' || details.reason === 'abnormal-exit')) {
    if (displayCacheReset.scheduleAfterGpuCrash()) console.warn(`[caches] the GPU process ${details.reason}; its caches are cleared at the next start`)
  }
})
const interfaceZoom = createInterfaceZoom({
  file: path.join(app.getPath('userData'), 'interface-zoom'), fs, isAppUrl,
})

// Discord Rich Presence (discord-presence.cjs). The env override is for trying an application
// before its id is committed; with neither, the feature is absent rather than off.
const discordClientId = process.env.FREEBUFF_DISCORD_CLIENT_ID?.trim() || FREEBUFF_DISCORD_CLIENT_ID
// On unless the user turned it off: main owns this preference, not the renderer, because the
// renderer's origin (and so its localStorage) changes with the loopback port on every launch.
const discordPrefFile = path.join(app.getPath('userData'), 'discord-presence')
let discordEnabled = true
try {
  if (fs.readFileSync(discordPrefFile, 'utf8').trim() === 'off') discordEnabled = false
} catch {}
/** @type {ReturnType<typeof createDiscordPresence> | null} */
let discordPresence = null

// The Bun child and native reveal action must agree even when a diagnostic launch supplies a
// relative override and the packaged orchestrator runs from a different cwd.
function desktopStatePath() {
  return profile.statePath
}

// Desktop's session token, encrypted with safeStorage, one entry per API host. Beside state.json
// rather than in userData so it follows FREEBUFF_DESKTOP_STATE_PATH: a test or throwaway profile
// never reads the real user's login, and the real profile never loses it to one. The orchestrator
// reads the same path (`authSecretsPath` in src/server/repo/auth-store.ts) — keep them equal.
function authSecretsPath() {
  return `${desktopStatePath()}.auth-secrets.json`
}

// The OS keychain, except in an unpackaged dev launch that asks for a per-process in-memory key
// (`bun run drive` does): a dev Electron binary is not the signed app, so on macOS every access to
// the shared "Freebuff Safe Storage" item raises a keychain prompt. Never honoured when packaged.
function authSafeStorage() {
  return !app.isPackaged && process.env.FREEBUFF_DESKTOP_SAFE_STORAGE === 'memory'
    ? createMemorySafeStorage()
    : safeStorage
}

// Chromium sandbox preflight (linux-launch.cjs). No-op off Linux; on Linux it
// decides whether this process can sandbox at all. Acted on at the bottom of
// this file, next to the single-instance lock, because the remedy is to re-exec.
const linuxLaunch = planRelaunch()
if (linuxLaunch.diagnostic) console.error(linuxLaunch.diagnostic)
// Set once the first window has loaded: after that a subprocess launch failure
// is a mid-session fault, not a failed startup (see the child-process-gone
// handler, which only speaks up during the bootstrap window).
let bootCompleted = false

function resolveOrchestrator() {
  if (app.isPackaged) {
    const res = process.resourcesPath
    const orchDir = path.join(res, 'orchestrator')
    return {
      // FREEBUFF_BUN_PATH overrides the bundled binary in tests and diagnostics.
      bun: process.env.FREEBUFF_BUN_PATH || packagedBunRuntime().bun,
      args: bunLaunchArgs(path.join(orchDir, 'orchestrator.js')),
      // what runs a hot bundle (orchestrator-bundle.cjs) in place of orchestrator.js
      bundleArgs: bunLaunchArgs(path.join(orchDir, 'orchestrator-loader.mjs')),
      cwd: orchDir,
      uiDir: path.join(orchDir, 'ui'),
      wasmDir: path.join(orchDir, 'wasm'),
      packaged: true,
    }
  }
  // No --watch by default. Bun's watch mode re-executes the entry IN THE SAME PROCESS and
  // delivers no signal on the way, which defeats three things at once: the SIGTERM handler in
  // main.ts never runs, so beginShutdown() cannot stop the harness children cleanly; the orphan reaper
  // skips every harness CLI the previous incarnation spawned, because they carry
  // FREEBUFF_ORCHESTRATOR_PID equal to the pid still running (orphan-reaper.ts reads them as our
  // own live children), so each reload leaks a claude/codex process; and the close handler below
  // never fires, so Electron's crash-restart budget cannot see any of it. boot() then auto-resumes
  // the interrupted turn while the leaked CLI is still editing the same files.
  // Restarting the app is the recovery precisely because a new pid makes the orphans visible again.
  // FREEBUFF_DEV_WATCH=1 opts back in for sessions that only touch pure modules with no turn running.
  const watch = process.env.FREEBUFF_DEV_WATCH === '1' ? ['--watch', '--no-clear-screen'] : []
  return {
    bun: process.env.FREEBUFF_BUN_PATH || 'bun',
    args: bunLaunchArgs(path.join(PKG_DIR, 'src', 'server', 'main.ts'), [
      ...(app.commandLine.hasSwitch('freebuff-no-env-file') ? ['--no-env-file'] : []),
      ...watch,
    ]),
    cwd: PKG_DIR,
    // In dev the built dist-ui/ may exist (after `ui:build`); the server falls
    // back to it. When FREEBUFF_DEV_UI is set, the Vite dev server serves the UI.
    uiDir: undefined,
    wasmDir: undefined,
    packaged: false,
  }
}

// Poll the orchestrator's /healthz until it answers, or `shouldStop` says the launch is over (its
// deadline is the caller's: orchestrator-startup.cjs). Using the trivial liveness probe instead of
// /api/state keeps readiness from depending on the full engine snapshot serializing.
function waitForServer(port, launchId, pid, shouldStop) {
  return new Promise((resolve, reject) => {
    const retry = () => {
      if (shouldStop()) {
        reject(new Error('orchestrator stopped before becoming ready'))
      } else {
        setTimeout(attempt, 300)
      }
    }
    const attempt = () => {
      if (shouldStop()) {
        retry()
        return
      }
      let attemptSettled = false
      const retryAttempt = () => {
        if (attemptSettled) return
        attemptSettled = true
        retry()
      }
      const req = http.get(
        {
          host: '127.0.0.1',
          port,
          path: '/healthz',
          timeout: 1500,
          headers: { 'x-freebuff-launch-id': launchId },
        },
        (res) => {
          let body = ''
          res.setEncoding('utf8')
          res.on('data', (chunk) => {
            body += chunk
          })
          res.on('end', () => {
            if (res.statusCode !== 200) {
              retryAttempt()
              return
            }
            try {
              const health = JSON.parse(body)
              if (
                health.ok === true &&
                health.launchId === launchId &&
                health.pid === pid &&
                health.port === port
              ) {
                attemptSettled = true
                resolve()
                return
              }
            } catch {}
            retryAttempt()
          })
        },
      )
      req.on('error', retryAttempt)
      req.on('timeout', () => req.destroy())
    }
    attempt()
  })
}

function waitForProcessClose(proc, timeoutMs = 2000) {
  return new Promise((resolve) => {
    const timeout = setTimeout(() => resolve(false), timeoutMs)
    proc.once('close', () => {
      clearTimeout(timeout)
      resolve(true)
    })
  })
}

function createStderrCapture(bun, args) {
  let logPath = null
  let stderrTail = ''
  let writable = true
  try {
    const logDir = app.getPath('logs')
    fs.mkdirSync(logDir, { recursive: true })
    logPath = path.join(logDir, 'orchestrator-stderr.log')
    const header =
      `[${new Date().toISOString()}] Starting Freebuff orchestrator\n` +
      `Runtime: ${bun}\nArguments: ${args.join(' ')}\n` +
      (pathRepairDiag ? `${pathRepairDiag}\n` : '') +
      (linuxLaunch.diagnostic ? `${linuxLaunch.diagnostic}\n` : '') +
      `\n`
    if (restartAttempts > 0) {
      // Crash restart: append with a marker so the crashed instance's log survives.
      fs.appendFileSync(logPath, `\n[restart ${restartAttempts}] ${header}`)
    } else {
      // Recreate the file so a permissive mode from an older app version cannot
      // survive the mode passed to writeFileSync (which only applies on create).
      fs.rmSync(logPath, { force: true })
      fs.writeFileSync(logPath, header, { mode: 0o600 })
    }
  } catch (err) {
    writable = false
    logPath = null
    console.error('[orchestrator] could not create stderr log:', err?.message ?? err)
  }

  return {
    get logPath() {
      return logPath
    },
    get stderrTail() {
      return stderrTail
    },
    write(chunk) {
      const text = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk)
      stderrTail = appendTail(stderrTail, text)
      if (!writable || !logPath) return
      try {
        fs.appendFileSync(logPath, text)
      } catch (err) {
        writable = false
        console.error('[orchestrator] could not append to stderr log:', err?.message ?? err)
      }
    },
  }
}

/** A modal box, tolerating a parent that has already gone away — an unparented dialog is
 *  still better than none, and both callers run at moments when a window may be closing. */
function askSync(parent, options) {
  const usable = parent && !parent.isDestroyed() ? parent : null
  return usable ? dialog.showMessageBoxSync(usable, options) : dialog.showMessageBoxSync(options)
}

// The packaged Bun binary this launch runs the orchestrator on, chosen once (bun-runtime.cjs).
// Reset only by switchToBaselineRuntime, which is how the second choice differs from the first.
let bunRuntimeChoice = null

function bunRuntimeMemory() {
  return createRuntimeMemory({ file: path.join(app.getPath('userData'), 'bun-runtime.json'), fs })
}

function packagedBunRuntime() {
  if (bunRuntimeChoice) return bunRuntimeChoice
  const candidates = bunRuntimeCandidates(process.resourcesPath, process.platform, fs.existsSync)
  const identity = candidates.standard ? binaryIdentity(candidates.standard, fs.statSync) : null
  const choice = chooseBunRuntime({
    candidates,
    probe: (exe) => probeBunRuns(exe, execFileSync),
    memory: bunRuntimeMemory(),
    identity,
  })
  if (!choice.bun) {
    // neither binary is there: keep the standard path so the spawn failure names what is missing
    const exe = process.platform === 'win32' ? '.exe' : ''
    choice.bun = path.join(process.resourcesPath, 'bun', `bun${exe}`)
  }
  bunRuntimeChoice = {
    ...choice,
    identity,
    baselineBundled: Boolean(candidates.standard && candidates.baseline),
  }
  console.error(`[orchestrator] bun runtime: ${choice.runtimeFlavor} (${choice.reason})`)
  return bunRuntimeChoice
}

/**
 * The standard runtime died before the app was up and the baseline one is bundled: remember
 * that verdict for this bun.exe and make the next startOrchestrator use the baseline. Returns
 * whether there is anything to retry with. The verdict is only kept if the retry works
 * (see startWithRetries), so a crash that has nothing to do with the CPU does not pin the slower binary.
 */
function switchToBaselineRuntime(failure) {
  if (!app.isPackaged || process.env.FREEBUFF_BUN_PATH) return false
  const choice = bunRuntimeChoice
  if (!retryOnBaseline(failure, choice)) return false
  if (choice.identity) bunRuntimeMemory().write(choice.identity, 'baseline')
  bunRuntimeChoice = null
  return true
}

/**
 * Which of the two Windows x64 installers this is. The update channel follows the installer,
 * not the binary chosen at launch: the standard package carries both binaries now.
 */
function releaseFlavor() {
  return app.isPackaged ? packagedBunRuntime().installerFlavor : 'standard'
}

/**
 * Post a runtime crash's signature from the shell, because the process that normally ships
 * diagnostics is the one that died. Called once per exit diagnostic: on the close that produced
 * it (so a crash the restart budget recovers from is still counted) and again, idempotently, by
 * the fatal dialog, which awaits it so the row is out before Quit. Bounded and best-effort.
 */
function reportBunCrash(failure) {
  if (failure.crashReport) return failure.crashReport
  const { bunCrash } = describeFailure(failure)
  if (!bunCrash) return Promise.resolve(false)
  failure.crashReport = shipShellRecord(
    crashRecord({
      crash: bunCrash,
      failure,
      version: app.getVersion(),
      platform: process.platform,
      arch: process.arch,
      releaseFlavor: failure.releaseFlavor,
      runtimeFlavor: failure.runtimeFlavor,
      clientSessionId: readAnalyticsId(desktopStatePath(), fs),
    }),
  )
  return failure.crashReport
}

async function showOrchestratorFailure(failure, parent = mainWindow) {
  const { title, type, message, detail, compatibilityBuildUrl } = describeFailure(failure)
  // the dialog is what the user is owed, so the row gets a few seconds at most (see the shipper)
  await reportBunCrash(failure)
  const buttons = []
  const actions = []
  if (compatibilityBuildUrl) {
    buttons.push('Get Compatibility Build')
    actions.push(() => shell.openExternal(compatibilityBuildUrl))
  }
  if (failure.logPath) {
    buttons.push('Show Log')
    actions.push(() => shell.showItemInFolder(failure.logPath))
  }
  buttons.push('Quit')
  actions.push(() => {})

  const options = {
    type,
    title,
    message,
    detail,
    buttons,
    defaultId: 0,
    cancelId: buttons.length - 1,
    noLink: true,
  }
  const response = askSync(parent, options)
  try {
    await actions[response]?.()
  } catch (err) {
    console.error('[orchestrator] diagnostic action failed:', err?.message ?? err)
  }
}

/**
 * `trigger`: why this orchestrator is starting ('launch', 'crash_restart' or 'idle_restart'). An idle
 * restart onto a hot bundle gets a longer ready-line budget (orchestrator-startup.cjs), and every
 * bundle drop reports it with the startup state, so a timeout names the phase it stalled in.
 */
function startOrchestrator(requestedPort = 0, { trigger = 'launch' } = {}) {
  return new Promise((resolve, reject) => {
    const resolved = resolveOrchestrator()
    const { bun, cwd, uiDir, wasmDir, packaged } = resolved
    // Chosen per start, so a crash restart after a dropped bundle runs the shipped orchestrator.
    // A build for another backend runs only its shipped orchestrator: a published bundle bakes in
    // production's hosts.
    const bundle = packaged && !buildBackend
      ? orchestratorBundleStore.candidate({ shippedBuiltAt: orchestratorBundles.readShippedBuiltAt(fs, cwd) })
      : null
    const args = bundle ? resolved.bundleArgs : resolved.args
    const capture = createStderrCapture(bun, args)
    if (bundle) reportBundle('offered', bundle.version)
    runningBundleVersion = bundle ? bundle.version : null
    const bundleTrial = orchestratorBundles.createBundleTrial({
      store: orchestratorBundleStore,
      bundle,
      // a drop carries where startup got to, so a timeout names the phase it stalled in
      report: (outcome, reason) =>
        reportBundle(outcome, bundle.version, reason, outcome === 'dropped' ? startupState() : null),
    })
    const launchId = randomUUID()
    // Published to the renderer only once the orchestrator holding it is the
    // one being started; a crash restart mints a new one and the renderer
    // re-reads it on its next call.
    apiLaunchToken = launchId
    let exited = false
    let ready = false
    let startupSettled = false
    let suppressCloseFailure = false
    let stdoutBuffer = ''
    let readinessStarted = false
    let deadline = null
    let closeAfterExitTimer
    // When the spawn happened, and how much the child actually said. Both are only knowable here,
    // and for a child that dies or hangs without printing they are the only evidence that exists.
    // Counted from the child's own streams rather than from capture.stderrTail, which is a bounded
    // tail the launcher also writes its own lines into.
    let spawnedAt = 0
    const readyLineMs = readyLineBudgetMs(trigger)
    /** Where this start got to, for a bundle drop's telemetry. */
    const startupState = () => ({
      trigger,
      ...(deadline ? deadline.state() : { readyLineSeen: false, lastPhase: null }),
      elapsedMs: spawnedAt ? Date.now() - spawnedAt : null,
      readyLineMs,
    })
    let childStdoutBytes = 0
    let childStderrBytes = 0

    const failure = (kind, fields = {}) => ({
      kind,
      bunPath: bun,
      // Path-free, for the dialog: the full command is the log's first three lines.
      spawnTarget: {
        runtime: path.basename(bun),
        entry: path.basename(args[args.length - 1] ?? ''),
        packaged,
      },
      childOutput: { stdout: childStdoutBytes, stderr: childStderrBytes },
      waitedMs: spawnedAt ? Date.now() - spawnedAt : undefined,
      // whether it said it was listening, and the last boot step it reported finishing
      ...(deadline ? deadline.state() : { readyLineSeen: false, lastPhase: null }),
      platform: process.platform,
      arch: process.arch,
      releaseFlavor: releaseFlavor(),
      runtimeFlavor: packaged ? packagedBunRuntime().runtimeFlavor : 'standard',
      baselineBundled: packaged ? packagedBunRuntime().baselineBundled : false,
      restartAttempt: restartAttempts,
      logPath: capture.logPath,
      stderrTail: capture.stderrTail,
      ...fields,
    })
    const rejectStartup = (diagnostic) => {
      if (startupSettled) return
      startupSettled = true
      deadline?.settle()
      clearTimeout(closeAfterExitTimer)
      if (bundleTrial.failed(diagnostic.kind)) diagnostic.bundleDropped = true
      const err = new Error(describeFailure(diagnostic).message)
      err.orchestratorFailure = diagnostic
      reject(err)
    }

    // extraResources can lose the executable bit when unpacked; restore it.
    if (packaged && process.platform !== 'win32') {
      try {
        fs.chmodSync(bun, 0o755)
      } catch {
        /* best-effort */
      }
    }

    if (!shellLifetime) {
      rejectStartup(failure('spawn', { errorMessage: 'The shell lifetime server is unavailable.' }))
      return
    }
    // No secret goes in `env`. Another process of the same user reads a child's STARTING environment
    // with `ps eww <pid>` (macOS) or `/proc/<pid>/environ` (Linux), whatever the child deletes later,
    // and published bridges read FREEBUFF_LAUNCH_ID exactly that way. The launch id and the bridge
    // tokens ride the stdin bootstrap line below instead (src/server/launch-bootstrap.ts); only
    // ports and non-secret settings stay here.
    const env = {
      ...process.env,
      PORT: String(requestedPort),
      FREEBUFF_SHELL_LIFETIME_PORT: String(shellLifetime.port),
      FREEBUFF_DESKTOP_STATE_PATH: desktopStatePath(),
      // An immediate relaunch can reach the profile before the old orchestrator finishes its normal
      // lifetime shutdown. Wait for that lock only in Electron-owned launches; hand-run servers stay fast.
      FREEBUFF_PROFILE_LOCK_WAIT_MS: '10000',
      // The Bun process owns telemetry, but only Electron knows the installed
      // package version. Pass it across so renderer crashes group by release.
      FREEBUFF_APP_VERSION: app.getVersion(),
    }
    if (uiDir) env.FREEBUFF_UI_DIR = uiDir
    // Read and removed by orchestrator-loader.mjs before the orchestrator starts.
    if (bundle) env.FREEBUFF_ORCHESTRATOR_BUNDLE_DIR = bundle.dir
    else delete env.FREEBUFF_ORCHESTRATOR_BUNDLE_DIR
    // The orchestrator admits exactly its own origin. In dev-UI mode the renderer lives on Vite's,
    // which proxies /api/ with the page's Origin intact, so name it; otherwise never inherit one.
    if (process.env.FREEBUFF_DEV_UI) {
      env.FREEBUFF_DESKTOP_UI_ORIGIN = `http://127.0.0.1:${Number(process.env.FREEBUFF_DESKTOP_UI_PORT) || 5174}`
    } else {
      delete env.FREEBUFF_DESKTOP_UI_ORIGIN
    }
    if (wasmDir) {
      env.CODEBUFF_WASM_DIR = wasmDir
      env.CODEBUFF_TREE_SITTER_WASM_PATH = path.join(wasmDir, 'tree-sitter.wasm')
    }
    // Freebuff's git (scripts/fetch-git.ts), including Git Bash on Windows. The orchestrator
    // discovers it here and adopts its git on Windows when the user has none.
    if (packaged) {
      const gitDir = path.join(process.resourcesPath, 'git')
      if (fs.existsSync(gitDir)) env.FREEBUFF_GIT_DIR = gitDir
    }
    if (signing) {
      env.FREEBUFF_SIGNING_STATE = signing.state
      if (signing.team) env.FREEBUFF_SIGNING_TEAM = signing.team
    }
    // Never inherit a secret this shell was itself started with (a dev shell, a harness): the child
    // takes its secrets from stdin, and anything left here would be readable by other processes.
    for (const key of LAUNCH_SECRET_ENV_KEYS) delete env[key]
    // only this child ever learns the bridges' ports (here) and bearer tokens (on stdin)
    if (cdpBridge) env.FREEBUFF_CDP_BRIDGE_PORT = String(cdpBridge.port)
    if (mcpConsentBridge) env.FREEBUFF_MCP_CONSENT_PORT = String(mcpConsentBridge.port)

    lastSpawnAt = Date.now()
    spawnedAt = lastSpawnAt
    const proc = spawn(bun, args, {
      cwd,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    serverProc = proc
    serverStopPromise = null
    deadline = createStartupDeadline({ onExpired: () => void timeOutStartup(), readyLineMs })
    // stdin only bootstraps this launch's secrets; lifetime detection uses the authenticated socket.
    // Parse a newline rather than waiting for EOF because Bun can retain a Windows pipe handle.
    proc.stdin.on('error', () => {})
    proc.stdin.end(
      `${launchBootstrapLine({
        shellLifetimeToken: shellLifetime.token,
        launchId,
        cdpBridgeToken: cdpBridge?.token,
        mcpConsentToken: mcpConsentBridge?.token,
      })}\n`,
    )

    proc.on('error', (err) => {
      exited = true
      capture.write(`[launcher] ${err.message}\n`)
      if (serverProc === proc) serverProc = null
      rejectStartup(
        failure('spawn', {
          // The errno, so the dialog can say what it means rather than only quoting it. A spawn
          // that fails this way must never be left to the startup timer: ENOENT at 30 seconds
          // reads as a slow machine, and it is a missing file.
          errorCode: err.code,
          // Which file a failed spawn could not find, as yes/no answers for telemetry: Windows
          // ENOENT went from 0.3% to about 5% of launches with 0.0.184 while the runtime was
          // still on disk at boot, and the retries (#7823) never recover it. A missing cwd also
          // reads as ENOENT from spawn, so this tells a vanished runtime from a vanished folder.
          spawnCheck: {
            cwdPresent: fs.existsSync(cwd),
            runtimePresent: fs.existsSync(bun),
            missingIsRuntime: err.path === bun,
          },
          errorMessage:
            `Failed to start the orchestrator with "${bun}": ${err.message}. ` +
            (packaged
              ? 'The bundled Bun runtime could not be launched.'
              : 'Make sure Bun is installed or set FREEBUFF_BUN_PATH.'),
        }),
      )
    })

    const beginReadiness = (line) => {
      const prefix = '[orchestrator-ready] '
      if (readinessStarted || !line.startsWith(prefix)) return
      let announcement
      try {
        announcement = JSON.parse(line.slice(prefix.length))
      } catch {
        return
      }
      if (
        announcement.launchId !== launchId ||
        announcement.pid !== proc.pid ||
        !Number.isInteger(announcement.port) ||
        announcement.port <= 0 ||
        announcement.port > 65535 ||
        (requestedPort !== 0 && announcement.port !== requestedPort)
      ) {
        return
      }
      readinessStarted = true
      // past every boot step that can stall before listening: from here only /healthz is waited on
      deadline.readyLine()
      waitForServer(announcement.port, launchId, proc.pid, () => exited || startupSettled || deadline.settled()).then(
        async () => {
          if (exited || startupSettled || deadline.settled()) return
          // Before any window can load against this orchestrator: it refuses every /api/ request
          // without the secret, and the renderer's event stream and terminals carry it only here.
          // A crash restart replaces the old launch's value under the same name.
          try {
            await setLaunchCookie(require('electron').session.defaultSession.cookies, announcement.port, launchId)
          } catch (err) {
            console.error('[orchestrator] could not set the launch cookie:', err?.message ?? err)
          }
          if (exited || startupSettled || deadline.settled()) return
          ready = true
          startupSettled = true
          deadline.settle()
          bundleTrial.ready()
          clearTimeout(closeAfterExitTimer)
          resolve(announcement.port)
        },
        // stopped: the deadline already ran timeOutStartup, or the process ended or failed
        () => {},
      )
    }
    // The ready line carries the launch id. This shell's stdout is not private — a Linux desktop
    // session files it in the user's journal — so lines are echoed whole, with the id redacted,
    // unless a packaged-app harness that needs the id to call the API opts in. Whole lines, because
    // a chunk boundary inside the id would otherwise print it in two halves.
    const echoLaunchId = process.env.FREEBUFF_DESKTOP_ECHO_LAUNCH_ID === '1'
    const echo = (line) =>
      process.stdout.write(`[orchestrator] ${echoLaunchId ? line : redactLaunchId(line, launchId)}\n`)
    proc.stdout.on('data', (d) => {
      childStdoutBytes += d.length
      stdoutBuffer += d.toString('utf8')
      const lines = stdoutBuffer.split('\n')
      stdoutBuffer = lines.pop() ?? ''
      for (const line of lines) {
        echo(line)
        deadline.observe(line.trim())
        beginReadiness(line.trim())
        // the loader refused the bundle and runs the shipped orchestrator: this launch goes on, the bundle goes
        const refused = bundle ? orchestratorBundles.parseRejectedLine(line.trim()) : null
        if (refused) {
          bundleTrial.failed(`rejected:${refused}`)
          runningBundleVersion = null
        }
      }
    })
    proc.stdout.once('end', () => {
      if (stdoutBuffer) echo(stdoutBuffer)
      stdoutBuffer = ''
    })
    proc.stderr.on('data', (d) => {
      childStderrBytes += d.length
      capture.write(d)
      process.stderr.write(`[orchestrator] ${d}`)
    })

    // `exit` can precede the final stderr chunks. Mark the process dead here so
    // readiness polling stops, but build diagnostics on `close`, after stdio is
    // fully drained into the excerpt and log file.
    proc.once('exit', (code, signal) => {
      exited = true
      // ...unless `close` never comes. See CLOSE_AFTER_EXIT_GRACE_MS: from here on the startup
      // timer will not report anything, so this is the last thing that can.
      if (ready || startupSettled || shuttingDown || suppressCloseFailure) return
      closeAfterExitTimer = setTimeout(() => {
        if (startupSettled || shuttingDown || suppressCloseFailure) return
        console.error(
          `[orchestrator] process ${proc.pid} exited (code ${code ?? 'none'}, signal ${signal ?? 'none'}) ` +
            'but its output streams stayed open; reporting the exit',
        )
        const diagnostic = failure('exit', { code, signal, stdioStillOpen: true })
        void reportBunCrash(diagnostic)
        rejectStartup(diagnostic)
      }, CLOSE_AFTER_EXIT_GRACE_MS)
    })

    proc.once('close', (code, signal) => {
      exited = true
      clearTimeout(closeAfterExitTimer)
      const pid = proc.pid
      if (serverProc === proc) serverProc = null
      if (expectedRestart?.proc === proc) {
        // main asked it to stop (restartOrchestratorForBundle), which starts the next one
        const restart = expectedRestart
        expectedRestart = null
        console.error(`[orchestrator] process ${pid} stopped for an orchestrator restart (code ${code ?? 'none'})`)
        restart.closed()
        return
      }
      if (shuttingDown || suppressCloseFailure) return
      console.error(`[orchestrator] process ${pid} ended (code ${code ?? 'none'}, signal ${signal ?? 'none'})`)
      const diagnostic = failure(ready ? 'runtime' : 'exit', { code, signal })
      // a bundle that crashes soon after ready failed just as surely as one that never got there
      if (ready) bundleTrial.failed('runtime')
      // counted here, not only in the fatal dialog: a post-ready crash the restart budget absorbs
      // never reaches that dialog, and it is the same Bun bug
      void reportBunCrash(diagnostic)
      if (!ready) {
        rejectStartup(diagnostic)
      } else {
        void restartOrchestrator(diagnostic)
      }
    })

    const timeOutStartup = async () => {
      if (exited || startupSettled) return
      // The failed process must be gone before a retry. Otherwise it can keep the profile lock or
      // restart port and turn one timeout into OrchestratorAlreadyRunning or EADDRINUSE.
      suppressCloseFailure = true
      const closedProcess = waitForProcessClose(proc)
      proc.kill('SIGKILL')
      const closed = await closedProcess
      rejectStartup(
        closed
          ? failure('timeout')
          : failure('cleanup', {
              // Not "restart Windows": SIGKILL leaving a process whose pipes are still held is a
              // POSIX outcome too (see CLOSE_AFTER_EXIT_GRACE_MS), and this exact branch has been
              // telling Linux users to reboot an OS they are not running.
              errorMessage: 'The failed orchestrator could not be stopped. Restart your computer and try again.',
            }),
      )
    }
  })
}

// A post-ready orchestrator exit gets a respawn on the same port (appUrl/appOrigin
// stay valid, so the renderer's SSE client reconnects and resyncs on its own — no
// window reload). The fatal dialog is reserved for a genuine crash loop: 3 failed
// restarts without 60s of uptime in between.
async function restartOrchestrator(diagnostic) {
  while (!shuttingDown) {
    if (Date.now() - lastSpawnAt > 60_000) restartAttempts = 0 // stayed up → fresh budget
    if (restartAttempts >= 3) break
    restartAttempts++
    try {
      await startOrchestrator(serverPort, { trigger: 'crash_restart' })
      return
    } catch (err) {
      diagnostic = err?.orchestratorFailure ?? diagnostic
      if (diagnostic.kind === 'cleanup') break
    }
  }
  if (shuttingDown) return
  await showOrchestratorFailure(diagnostic)
  quitApp()
}

/**
 * Stops the running orchestrator through POST /api/app/restart and starts the newest one on the same
 * port: an installed bundle, or the shipped orchestrator after a revocation (orchestrator-idle-restart.cjs).
 * Electron and every window stay up. Resolves `{ status: 'restarted' }`, or `{ status: 'skipped', reason }`
 * when the orchestrator was busy, has no route, or did not answer; never rejects.
 */
async function restartOrchestratorForBundle() {
  const proc = serverProc
  if (!proc || !appUrl || shuttingDown || expectedRestart) return { status: 'skipped', reason: 'not_running' }
  let closed
  let exited = false
  const stopped = new Promise((resolve) => {
    closed = () => {
      exited = true
      resolve()
    }
  })
  expectedRestart = { proc, closed }
  const answer = await requestOrchestratorRestart(fetch, appUrl, apiLaunchToken)
  if (answer !== 'restarting') {
    if (expectedRestart?.proc === proc) expectedRestart = null
    // it died while being asked: its exit was taken as expected, so give it the crash restart it missed
    if (exited && !shuttingDown) void restartOrchestrator(failureFromUnexpectedStop())
    return { status: 'skipped', reason: answer }
  }
  // It shuts down as a quit does (about 3 s at most); past that, stop it the way a quit would, but
  // keep the shell lifetime server, which the next orchestrator connects to.
  const exitedInTime = await Promise.race([stopped.then(() => true), new Promise((r) => setTimeout(() => r(false), 10_000))])
  if (!exitedInTime) {
    await stopOrchestratorProcess(proc, { releaseShell: () => {} })
    await stopped
  }
  if (shuttingDown) return { status: 'skipped', reason: 'quitting' }
  // Let what the old orchestrator held settle before the next one claims the same profile and port.
  // On 0.0.204 about half of macOS idle restarts missed their ready line, yet the shipped
  // orchestrator started in the same idle state ~30 s later came straight up: the first start right
  // after a stop is the one that stalls.
  await new Promise((resolve) => setTimeout(resolve, IDLE_RESTART_SETTLE_MS))
  if (shuttingDown) return { status: 'skipped', reason: 'quitting' }
  restartAttempts = 0
  let started = true
  try {
    await startOrchestrator(serverPort, { trigger: 'idle_restart' })
  } catch (err) {
    // a bundle that fails to start is dropped by its trial; the crash path retries on the next
    // candidate (the shipped orchestrator) and owns the failure dialog
    started = false
    await restartOrchestrator(err?.orchestratorFailure ?? failureFromUnexpectedStop())
  }
  // The local windows (sign-in shell, pop-outs) serve the orchestrator's ui/, which may have
  // changed with the bundle: reload them. The hosted workspace is not served from here.
  for (const win of BrowserWindow.getAllWindows()) {
    if (win.isDestroyed()) continue
    const url = win.webContents.getURL()
    if (url && appUrl && url.startsWith(appUrl)) win.webContents.reload()
  }
  return started ? { status: 'restarted' } : { status: 'skipped', reason: 'start_failed' }
}

/** The diagnostic a restart path hands the crash path when it has none of its own. */
function failureFromUnexpectedStop() {
  return { kind: 'runtime', code: null, signal: null }
}

// Applies an installed bundle (or a revocation of the running one) at the first idle minute, without
// quitting the app. Off with FREEBUFF_BUNDLE_IDLE_RESTART=0.
const orchestratorIdleRestart = createOrchestratorIdleRestart({
  enabled: () =>
    app.isPackaged && orchestratorBundles.TRUSTED_BUNDLE_KEYS.length > 0 && process.env.FREEBUFF_BUNDLE_IDLE_RESTART !== '0',
  idle: async () => Boolean(await updateChecker?.idleForRestart?.()),
  uptimeMs: () => (serverProc ? Date.now() - lastSpawnAt : 0),
  restart: restartOrchestratorForBundle,
  report: (outcome, version, reason) => reportBundle(outcome, version, reason),
})

/**
 * Downloads a newer signed orchestrator bundle in the background; the next orchestrator start runs
 * it. Packaged builds only, and nothing at all until TRUSTED_BUNDLE_KEYS names a key.
 */
function scheduleOrchestratorBundleCheck() {
  if (!app.isPackaged || buildBackend || !orchestratorBundles.TRUSTED_BUNDLE_KEYS.length || orchestratorBundleTimer) return
  const check = async () => {
    const result = await orchestratorBundles.checkForBundle({
      store: orchestratorBundleStore,
      fetch: electronNet.fetch,
      // the same host as the rest of the app's API, so a staging-pointed build checks the staging feed
      feedUrl: `${apiHost()}/api/desktop/orchestrator-bundles/latest`,
      appVersion: app.getVersion(),
      platform: process.platform,
      arch: process.arch,
      installId: readAnalyticsId(profile.statePath, fs),
      shippedBuiltAt: orchestratorBundles.readShippedBuiltAt(fs, path.join(process.resourcesPath, 'orchestrator')),
    })
    for (const version of result.revoked) {
      reportBundle('revoked', version)
      // the running orchestrator is on a revoked bundle: back to the shipped one at the next idle minute
      if (version === runningBundleVersion) orchestratorIdleRestart.arm('revoked', version)
    }
    if (result.status === 'installed') {
      reportBundle('installed', result.version)
      orchestratorIdleRestart.arm('installed', result.version)
    }
    if (result.status === 'error') console.error(`[orchestrator] bundle check failed: ${result.reason}`)
  }
  let lastCheckAt = Date.now()
  const checkIfDue = () => {
    if (Date.now() - lastCheckAt < ORCHESTRATOR_BUNDLE_CHECK_MS) return
    lastCheckAt = Date.now()
    void check()
  }
  orchestratorBundleTimer = setInterval(checkIfDue, Math.min(60_000, ORCHESTRATOR_BUNDLE_CHECK_MS))
  orchestratorBundleTimer.unref?.()
  try {
    require('electron').powerMonitor.on('resume', checkIfDue)
  } catch { /* no powerMonitor: the interval still runs */ }
  void check()
}

function stopOrchestrator() {
  shuttingDown = true
  const releaseShell = () => {
    if (shellLifetime) {
      void shellLifetime.close()
      shellLifetime = null
    }
  }
  if (cdpBridge) {
    void cdpBridge.close()
    cdpBridge = null
  }
  if (mcpConsentBridge) {
    void mcpConsentBridge.close()
    mcpConsentBridge = null
  }
  const proc = serverProc
  if (!proc || proc.exitCode !== null || proc.signalCode !== null) {
    releaseShell()
    return Promise.resolve()
  }
  if (serverStopPromise) return serverStopPromise
  // on Windows the release waits for a reading of the orchestrator's process tree (orchestrator-stop.cjs)
  serverStopPromise = stopOrchestratorProcess(proc, { releaseShell })
  return serverStopPromise
}

/** Post a renderer death to the orchestrator's diagnostics endpoint, which ships it
 *  like any other renderer crash. Best-effort by definition: if the orchestrator is
 *  the thing that is gone, the shell already surfaces that with its own dialog. */
function reportRendererDeath(name, message, health) {
  console.error(`[renderer] ${name}: ${message}`)
  if (!appUrl) return
  postMutation(fetch, new URL('api/diagnostics/renderer-error', appUrl), apiLaunchToken, {
    name,
    message,
    boundary: 'shell',
    health,
  }).catch(() => {})
}

function loadingPage() {
  // The held frame the renderer takes over unchanged (splash.cjs explains the match). Painted in
  // the theme main last saw — the mirror file read at startup — so the handoff isn't jarring.
  const theme = resolvedTheme()
  const html = splashHtml(SHELL_THEMES[theme], theme)
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`
}

/** Whether `url` is same-origin with the trusted app origin (set in boot()).
 *  False before boot resolves the origin, or for an unparseable URL. */
function isAppUrl(url) {
  if (!appOrigin) return false
  try {
    return new URL(url).origin === appOrigin
  } catch {
    return false
  }
}

/** Hand an off-origin link to the system browser — but only http(s), so a
 *  malicious document can't get the OS to launch a file:/custom-scheme URL.
 *  Resolves false when the URL is unsafe or the OS rejects the open request. */
async function openExternal(url) {
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
    await shell.openExternal(parsed.toString())
    return true
  } catch {
    return false
  }
}


const browserNative = require('./browser-native.cjs').createBrowserNative({
  app, BrowserWindow, WebContentsView: require('electron').WebContentsView,
  session: require('electron').session, dialog, ipcMain, shell, isAppUrl, getBun: () => resolveOrchestrator().bun,
})
browserNative.install()

// One shape for push ('window-state') and pull ('window:state'): mac's
// fullscreen traffic-light inset and the frameless maximize/restore glyph both
// render from it.
function windowState(win) {
  return { fullScreen: win.isFullScreen(), maximized: win.isMaximized() }
}

function buildWindow(sizeOpts = {}) {
  // Linux otherwise stacks three rows of chrome (WM title bar, Electron menu
  // bar, our tab bar): go frameless there and let the renderer draw the window
  // buttons. macOS uses its inset traffic lights. Windows keeps native caption
  // buttons (and therefore Snap Layouts), but overlays them on our tab bar so
  // the app no longer sits below a second, disconnected title bar.
  const frameless = process.platform === 'linux'
  const colors = shellColors()
  const winOpts = {
    width: 1440,
    height: 900,
    minWidth: 720,
    minHeight: 480,
    ...sizeOpts,
    ...windowChrome(process.platform, colors),
    title: 'Freebuff',
    // Off mac the menu isn't in the system bar — Electron draws it as a row
    // inside the window. Hide it everywhere (Alt reveals it, accelerators fire
    // either way): our tab bar is the top chrome, and that row rendered as a
    // light strip across a near-black app on any OS not themed dark.
    // Native 14px traffic lights share the 48px tab row's centerline and have
    // equal space from the top and left window edges. Pop-outs use this too.
    webPreferences: {
      zoomFactor: interfaceZoom.get() / 100,
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      // The sandboxed preload can only require built-ins, so it learns whether
      // to draw a title bar from an argv flag derived from THIS window's frame
      // option — the two can't disagree.
      // The frame's theme preference, which the local shell paints from (shell-theme.cjs).
      additionalArguments: [`--custom-title-bar=${frameless ? '1' : '0'}`, `--shell-theme=${shellTheme.pref()}`],
      // The explorer panel's Preview tab embeds the thread's dev server in a
      // <webview> — its own webContents per preview (unprivileged; see the
      // will-attach-webview guard). Loading is confined to loopback servers.
      webviewTag: true,
    },
  }
  if (fs.existsSync(APP_ICON_PATH)) winOpts.icon = APP_ICON_PATH

  const win = new BrowserWindow(winOpts)
  composerContents.add(win.webContents)
  installDictationPermissions(win.webContents.session, {
    isAppContents: (contents) => composerContents.has(contents), isAppUrl,
  })
  win.on('focus', () => { if (legacyAppMenu) Menu.setApplicationMenu(legacyAppMenu) })
  interfaceZoom.attach(win)
  attachTextContextMenu(win.webContents)
  // Keep the native menu installed for accelerators, but never let Electron
  // insert the legacy File/Edit/View row between the integrated title bar and
  // the app. autoHideMenuBar covers startup; this also covers restored windows.
  if (process.platform !== 'darwin') win.setMenuBarVisibility(false)

  const sendWindowState = () => {
    if (win.isDestroyed() || win.webContents.isDestroyed()) return
    win.webContents.send('window-state', windowState(win))
  }
  win.on('enter-full-screen', sendWindowState)
  win.on('leave-full-screen', sendWindowState)
  // The maximize/restore glyph follows the WINDOW, not the click — WM-side
  // tiles, snaps, and drag-region double-clicks must update it too.
  win.on('maximize', sendWindowState)
  win.on('unmaximize', sendWindowState)
  win.webContents.on('did-finish-load', sendWindowState)

  // The window can end up blank in ways no page script can report, because no page
  // script is left running: the document fails to load, or the renderer process is
  // killed outright (out of memory, a GPU fault). Both leave the user staring at a
  // white window; neither reaches the in-page hooks in index.html. Report them from
  // here, where the process that died isn't the one doing the reporting.
  win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    // -3 is ABORTED — a navigation superseded by another one, not a failure
    if (!isMainFrame || errorCode === -3) return
    reportRendererDeath('DidFailLoad', `${errorDescription} (${errorCode}) loading ${validatedURL}`)
  })
  rendererHealth.set(win.webContents, watchRenderer(win, {
    app, dialog, isQuitting: () => quitting, isTrusted: isAppUrl,
    reportCrash: (message, health) => reportRendererDeath('RenderProcessGone', message, health),
    reportHealth: (health) => {
      if (appUrl) postMutation(fetch, new URL('api/diagnostics/renderer-health', appUrl), apiLaunchToken, health).catch(() => {})
    },
    beforeReload: () => windowLoads.initiating(win.webContents, 'crash-dialog-reload'),
  }))
  // Counts the app's own page only: the splash is a data: URL, and a reload is a navigation too.
  win.webContents.on('did-start-navigation', (_event, url, inPlace, mainFrame) => {
    if (mainFrame && !inPlace && isAppUrl(url)) windowLoads.appNavigationStarted(win.webContents)
  })

  // New windows: only the trusted app origin may open in-app (with the preload
  // bridge attached); every other URL is denied and opened in the system browser.
  // A broad "any localhost" allow would let a malicious preview link load another
  // local service in a privileged window. http(s) only — never hand the OS a
  // file:/custom-scheme URL.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isAppUrl(url)) return { action: 'allow' }
    void openExternal(url)
    return { action: 'deny' }
  })

  // Top-level navigation: keep the renderer pinned to the app origin so the
  // preload surface can't travel to an untrusted document. Off-origin link
  // clicks are cancelled and sent to the system browser instead.
  win.webContents.on('will-navigate', (event, url) => {
    if (isAppUrl(url)) return
    event.preventDefault()
    void openExternal(url)
  })

  return win
}

/** @param {'main' | 'main-reopened'} kind 'main-reopened' when the Dock brings back a closed main window */
function createWindow(kind = 'main') {
  menuRouter.mainWindowCreated()
  mainWindow = buildWindow()
  windowLoads.track(mainWindow.webContents, kind)
  mainWindow.loadURL(loadingPage())
  // Off mac, closing the main window quits (see the 'closed' handler below), so the guard
  // belongs here — by 'before-quit' the window is already gone, and a cancelled quit would
  // leave the app running with nothing on screen. On mac the window close is not a quit:
  // the app stays in the dock and turns keep running. Keep its renderer alive while
  // hidden so a later Dock Quit still knows about work across every project.
  guardMainWindowClose(mainWindow, {
    platform: process.platform,
    isQuitting: appIsLeaving,
    requestQuit,
    // A sponsored run in flight: on Windows the X (or Alt+F4) minimises instead of asking to quit,
    // since a quit ends the run for good. File > Quit still asks.
    keepRunning: () => busySignal.sponsoredRuns(Date.now()).length > 0,
  })
  const win = mainWindow
  mainWindow.on('closed', () => {
    mainWindow = null
    if (!appIsLeaving()) windowLoads.mainClosed(win.closeRequestedByApp ? 'app' : 'native')
    // off mac there is no dock to bring the main window back, so pop-outs must not outlive it;
    // quitting (not closing) keeps their threads in the workspace for the next launch
    if (process.platform !== 'darwin' && !appIsLeaving()) quitApp()
  })
  return mainWindow
}

// A link is only an invitation to review. Fetch through the signed-in host, then
// require native consent and a folder before starting any model or command.
const { parseLabLink } = require('./agentic-lab-link.cjs')
let pendingLabLink = process.argv.find((arg) => parseLabLink(arg)) ?? null
let openingLabTest = false
async function openLabTestLink(value) {
  const ref = parseLabLink(value)
  if (!ref) return
  if (!appUrl) { pendingLabLink = value; return }
  if (openingLabTest) return
  openingLabTest = true
  try {
    const call = async (body) => {
      const response = await postMutation(fetch, new URL('api/agentic-lab/test', appUrl), apiLaunchToken, body)
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Could not open this Lab test.')
      return data
    }
    const preview = await call({ ref, preview: true })
    const confirm = createConsentWindow({ BrowserWindow, ipcMain, theme: resolvedTheme, fallback: (_parent, options) => dialog.showMessageBox(options) })
    const explanation = `This runs on your computer using your Freebuff session. It can install the declared CLI, change files in the folder you choose, and open a login browser. The advertiser is not charged and no campaign is published. Choose a disposable test checkout.\n\n${ref.sha256}`
    const answer = await confirm(mainWindow, { type: 'question',
      title: 'Test agentic skill in Desktop', message: preview.title,
      detail: explanation,
      explanation,
      specText: preview.procedure,
      buttons: ['Cancel', 'Choose test folder'], defaultId: 0, cancelId: 0,
    })
    if (answer.response !== 1) return
    const folder = await dialog.showOpenDialog({ title: 'Choose a disposable test project', properties: ['openDirectory', 'createDirectory'] })
    if (folder.canceled || !folder.filePaths[0]) return
    const started = await call({ ref, projectPath: folder.filePaths[0], accepted: true })
    openThreadWindow(started.threadId, started.projectPath, true)
  } catch (error) {
    await dialog.showMessageBox({ type: 'error', title: 'Desktop Lab test', message: error.message || String(error) })
  } finally { openingLabTest = false }
}
const { createSignInLinkHandler } = require('./sign-in-link.cjs')
const signInLinks = createSignInLinkHandler(() => {
  surfaceWindow({ mainWindow, threadWindows, focusApp: () => app.focus({ steal: true }) })
})
process.argv.some((arg) => signInLinks.handle(arg))
app.on('open-url', (event, value) => {
  event.preventDefault()
  if (!signInLinks.handle(value)) void openLabTestLink(value)
})

const threadWindows = new Map()

function threadWindowUrl(threadId, projectPath) {
  const url = new URL(appUrl)
  url.searchParams.set('thread', threadId)
  url.searchParams.set('project', projectPath)
  return url.toString()
}

function openThreadWindow(threadId, projectPath, focus) {
  if (!appUrl) return
  const existing = threadWindows.get(threadId)
  if (existing && !existing.isDestroyed()) {
    if (focus) {
      if (existing.isMinimized()) existing.restore()
      existing.focus()
    }
    return
  }
  // show:false + showInactive so restoring saved pop-outs at launch cannot steal
  // focus from the main window; only an explicit gesture (focus=true) foregrounds it
  const win = buildWindow({ width: 1200, height: 800, show: false })
  windowLoads.track(win.webContents, 'thread')
  threadWindows.set(threadId, win)
  win.once('ready-to-show', () => {
    if (focus) win.show()
    else win.showInactive()
  })
  win.on('close', (event) => {
    if (appIsLeaving() || shuttingDown || win.rendererClosedThread) return
    event.preventDefault()
    closeGuard.request(win, 'chat', () => {
      // The renderer already used closeTab, including its guard and server-side close.
      win.rendererClosedThread = true
      win.close()
    }, () => {
      // A failed/loading renderer cannot host a custom dialog. Keep this path usable,
      // with a native warning since its thread's activity is unknown.
      if (askSync(win, {
        type: 'question', title: 'Close this chat?', message: 'Close this chat?',
        detail: 'Any agent still working in this chat will be interrupted.',
        buttons: ['Keep open', 'Close chat'], defaultId: 0, cancelId: 0, noLink: true,
      }) !== 1) return false
      closeThreadOnServer(threadId)
      return true
    })
  })
  win.on('closed', () => {
    threadWindows.delete(threadId)
    // rendererClosedThread: the renderer already closed the thread itself (⌘W path),
    // so a second server-side close would just churn the closed thread again
    if (!appIsLeaving() && !shuttingDown && !win.rendererClosedThread) closeThreadOnServer(threadId)
  })
  void win.loadURL(threadWindowUrl(threadId, projectPath))
}

function closeThreadOnServer(threadId) {
  if (!appUrl) return
  postMutation(
    fetch,
    new URL(`api/thread/${encodeURIComponent(threadId)}/close`, appUrl),
    apiLaunchToken,
    {},
  ).catch(() => {})
}

// ------------------------------------------------------------------ quit guard
//
// Quitting stops the orchestrator, and every turn in flight with it. The reported
// failure mode is a window closed by reflex: the user meant "get this off my screen"
// (other apps minimise to a tray), came back an hour later, and the agent had been dead
// the whole time. So a quit that would abandon live work asks first. A quit with nothing
// running must still cost exactly one click, which is why this is gated on the busy
// signal rather than shown unconditionally.
//
// Native fallback only: healthy renderers use the same squircle dialog as tab closes.

const { quitDialogDetail } = require('./quit-copy.cjs')

/** the native dialog pumps the event loop, so a second gesture can arrive while it is open */
let asking = false

/** True when the quit may proceed. */
function confirmQuit(parent, nativeBusy = false) {
  const now = Date.now()
  if (!nativeBusy && !busySignal.busy(now)) return true
  if (asking) return false
  asking = true
  try {
    const response = askSync(parent, {
      type: 'question',
      title: 'Quit Freebuff?',
      message: 'Freebuff is still working.',
      // The old process stops, but each harness checkpoints provider state while it works. Relaunch
      // resumes that state and advances from the latest durable step rather than resending the request.
      // NOT a sponsored run: its compute grant lives only in this process and the shutdown handler
      // reports it failed, so promising it continues would be false (quitDialogDetail).
      detail: quitDialogDetail(busySignal.sponsoredRuns(now)),
      buttons: ['Cancel', 'Quit anyway'],
      // a stray Return keeps the agents alive
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    })
    return response === 1
  } finally {
    asking = false
  }
}

const { createCloseGuard, guardMainWindowClose } = require('./close-guard.cjs')
const closeGuard = createCloseGuard({
  ipcMain,
  isTrusted: event => isTrustedAppSender(event, isAppUrl) || hostedWorkspace.isTrusted(event),
})

// Internal shutdowns and approved quits bypass the user-gesture guard. Updates and
// fatal startup failures must still be able to exit without a renderer to answer.
function quitApp() {
  quitting = true
  app.quit()
}

let checkingHostedQuit = false
function requestQuit(parent = BrowserWindow.getFocusedWindow() ?? mainWindow) {
  if (hostedWorkspace.isOpen()) {
    if (checkingHostedQuit) return
    checkingHostedQuit = true
    void hostedWorkspace.checkQuit().then(state => {
      if (state) {
        // Hosted activity is authoritative; the hidden legacy renderer can be stale.
        if (!state.busy) quitApp()
        else closeGuard.request(state.window, 'quit', quitApp, () => confirmQuit(state.window, true))
      } else closeGuard.request(parent, 'quit', quitApp, () => confirmQuit(parent))
    }).finally(() => { checkingHostedQuit = false })
    return
  }
  closeGuard.request(parent, 'quit', quitApp, () => confirmQuit(parent))
}

// Menu commands go to the renderer; app-menu.cjs explains which window each one targets.
const menuRouter = createMenuRouter({
  getMainWindow: () => mainWindow,
  getFocusedWindow: () => BrowserWindow.getFocusedWindow(),
  boot: () => boot(),
})
ipcMain.on('menu:ready', (event) => menuRouter.onMenuReady(event))
ipcMain.on('menu:recording', (event, recording) => {
  if (isTrustedAppSender(event, isAppUrl) && typeof recording === 'boolean')
    event.sender.setIgnoreMenuShortcuts(recording)
})
ipcMain.on('menu:shortcuts', (event, bindings) => {
  if (isTrustedAppSender(event, isAppUrl)) updateMenuShortcuts(Menu.getApplicationMenu(), bindings)
})

// Paperclip → native open dialog. Allows files and/or folders (multi-select), and
// stats each pick so the renderer can label folders vs. files. Returns [] when the
// user cancels.
// The renderer's authorization for state-changing `/api/` calls. See
// `apiLaunchToken`. Synchronous because the renderer reads it on the way into
// every fetch and must not have to await first. Only the app's own top-level
// document gets it; anything else gets null (see ipc-sender.cjs).
ipcMain.on('freebuff:apiToken', (event) => {
  event.returnValue = apiTokenReply(event, isAppUrl, apiLaunchToken)
})

ipcMain.on('renderer:history', (event, counts) => {
  if (!isTrustedAppSender(event, isAppUrl)) return
  rendererHealth.get(event.sender)?.history(counts)
})

// Main's half of a page boot (window-loads.cjs), read once by src/ui/boot-report.ts.
ipcMain.handle('renderer:boot-info', (event) => {
  if (!isTrustedAppSender(event, isAppUrl)) return null
  const info = windowLoads.info(event.sender)
  let systemFreeKb
  try {
    systemFreeKb = process.getSystemMemoryInfo?.().free
  } catch {
    // diagnostics only: unknown is absent
  }
  return {
    ...(info ?? {}),
    appUptimeSeconds: Math.round(process.uptime()),
    ...(typeof systemFreeKb === 'number' ? { systemFreeKb } : {}),
  }
})

ipcMain.handle('dialog:pickAttachments', async (event, kind) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  if (!win) return []
  const res = await dialog.showOpenDialog(win, {
    title: 'Attach files or folders',
    buttonLabel: 'Attach',
    properties: attachmentDialogProperties(kind),
  })
  if (res.canceled) return []
  return res.filePaths.map((p) => {
    let isDirectory = false
    try {
      isDirectory = fs.statSync(p).isDirectory()
    } catch {
      /* unreadable — treat as a file */
    }
    return { path: p, name: path.basename(p), isDirectory }
  })
})

// Image button → native open dialog filtered to images. Deliberately narrower
// than the paperclip above: files only (no folders), and images first. The
// default filter is the set the attachment pipeline can inline for a model to
// actually SEE (services/attachments.ts VISION_MEDIA_TYPES); the wider group
// behind it still opens the formats that are only ever referenced by path, so
// nothing that used to be attachable stops being attachable. Returns [] on
// cancel.
const VIEWABLE_IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp']
const OTHER_IMAGE_EXTENSIONS = ['bmp', 'svg', 'avif', 'heic', 'heif', 'tif', 'tiff']

ipcMain.handle('dialog:pickImages', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  if (!win) return []
  const res = await dialog.showOpenDialog(win, {
    title: 'Attach images',
    buttonLabel: 'Attach',
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: 'Images', extensions: VIEWABLE_IMAGE_EXTENSIONS },
      {
        name: 'All Images',
        extensions: [...VIEWABLE_IMAGE_EXTENSIONS, ...OTHER_IMAGE_EXTENSIONS],
      },
    ],
  })
  if (res.canceled) return []
  // isDirectory is always false here — the dialog cannot return one — but the
  // shape stays identical to pickAttachments so the renderer has one code path.
  return res.filePaths.map((p) => ({ path: p, name: path.basename(p), isDirectory: false }))
})

// Project picker → native folder chooser. Lets the user jump anywhere (home,
// favorites, type a path) instead of drilling the in-app browser from wherever
// it happens to start. Returns the chosen absolute path, or null on cancel.
ipcMain.handle('dialog:pickDirectory', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  if (!win) return null
  const res = await dialog.showOpenDialog(win, {
    title: 'Open a project folder',
    buttonLabel: 'Open',
    properties: ['openDirectory', 'createDirectory'],
  })
  return res.canceled || res.filePaths.length === 0 ? null : res.filePaths[0]
})

ipcMain.handle('file:download', async (event, request) => {
  if (!isTrustedAppSender(event, isAppUrl)) return { ok: false, error: 'Untrusted sender' }
  try {
    if (!request || typeof request !== 'object') throw new Error('Invalid file download')
    const result = await downloadThreadFile(request, {
      appUrl, token: apiLaunchToken, downloads: app.getPath('downloads'),
    })
    return { ok: true, ...result }
  } catch (error) {
    return { ok: false, error: error?.message || 'Could not download file' }
  }
})

ipcMain.handle('dialog:saveMarkdown', async (event, { filename, content }) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  if (!win) return false
  if (typeof filename !== 'string' || typeof content !== 'string') {
    throw new Error('Invalid Markdown export')
  }
  const result = await dialog.showSaveDialog(win, {
    title: 'Export thread as Markdown',
    defaultPath: path.basename(filename),
    filters: [{ name: 'Markdown', extensions: ['md'] }],
    properties: ['createDirectory', 'showOverwriteConfirmation'],
  })
  if (result.canceled || !result.filePath) return false
  await fs.promises.writeFile(result.filePath, content, 'utf8')
  return true
})

// Paste-to-attach and drop-to-attach: bytes with no path, and temp-dir files the OS is about to
// delete, are both kept by kept-attachments.cjs so the agent can still read them later.
ipcMain.handle('clipboard:saveImage', async (_e, { bytes, ext }) => saveClipboardImage(bytes, ext))
ipcMain.handle('attachment:keepTransient', async (_e, filePath) => keepTransientFile(filePath))

// Pre-send image previews use the same local path the agent receives, but the
// renderer cannot safely load arbitrary file:// URLs under context isolation.
// Keep this deliberately narrow: known image extensions, regular files, and a
// bounded payload returned as a data URL.
ipcMain.handle('attachment:readImage', async (_event, filePath) => readImage(filePath))

// Recovery flows (e.g. the "Claude Code is signed out" card) hand the user off
// to a real terminal they can type `claude /login` into. mac-only (stock
// Terminal.app, at its modern path with the pre-Catalina one as fallback);
// other platforms resolve false and the renderer hides the button — the
// copyable command is the whole flow there. shell.openPath resolves '' on
// success and an error string on failure, so the renderer can show feedback.
ipcMain.handle('shell:openTerminal', async () => {
  if (process.platform !== 'darwin') return false
  for (const terminalApp of [
    '/System/Applications/Utilities/Terminal.app',
    '/Applications/Utilities/Terminal.app',
  ]) {
    if ((await shell.openPath(terminalApp)) === '') return true
  }
  return false
})

// Open a web URL directly through Electron instead of renderer `window.open`.
// Sign-in obtains its URL asynchronously, after Chromium's popup activation
// window may have elapsed; this IPC path remains reliable and keeps the same
// http(s)-only boundary as link navigation above.
ipcMain.handle('shell:openExternal', (_event, url) => openExternal(url))

ipcMain.handle('shell:revealChange', async (event, { root, relativePath }) => {
  // openPath launches what it is given (a `.app` folder runs): app document only.
  if (!isTrustedAppSender(event, isAppUrl)) return false
  try {
    const target = resolveRevealTarget(root, relativePath)
    if (!target) return false
    if (target.directoryOnly) return (await shell.openPath(target.path)) === ''
    shell.showItemInFolder(target.path)
    return true
  } catch {
    return false
  }
})

ipcMain.handle('shell:revealAppData', async () => {
  try {
    // Reveal only project databases, not state.json beside them: that file contains auth sessions.
    return (await shell.openPath(path.join(path.dirname(desktopStatePath()), 'projects'))) === ''
  } catch {
    return false
  }
})

ipcMain.handle('shell:detectOpenTargets', () =>
  detectOpenTargets().map(({ id, label, kind }) => ({ id, label, kind })),
)

ipcMain.handle('shell:openIn', async (event, request) => {
  if (!isTrustedAppSender(event, isAppUrl)) return { ok: false, error: 'Untrusted sender' }
  return openInApp(request)
})

ipcMain.handle('window:state', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  return win ? windowState(win) : { fullScreen: false, maximized: false }
})

// Raw attention/power state for the ad request's clientContext. The renderer
// buckets it (common/src/types/ad-client-context.ts) so only buckets leave the
// machine. Every field is optional and the reply never rejects (ad-context.cjs).
// Built on first use: `screen` and `powerMonitor` cannot be touched before
// ready. Untrusted senders get {} rather than the user's idle time.
let adContextReader = null
// Wave 2: installed at boot (after ready) so a sleep before the first ad request still counts.
let adResumeClock = null
// Built at boot (warmAdContextReader) so the first ad request of a launch does
// not pay construction, editor detection and the GPU query inside the
// renderer's 50ms IPC budget (AD_CONTEXT_IPC_TIMEOUT_MS) -- on a cold start that
// cost lost every Electron field on the launch's first impression. The handler
// still builds it lazily if boot has not yet run.
function ensureAdContextReader() {
  if (!adContextReader) {
    const { screen, powerMonitor, nativeTheme } = require('electron')
    adContextReader = createAdContextReader({
      screen,
      powerMonitor,
      detectEditors: installedEditorDetector({ detectOpenTargets }),
      getGpuInfo: () => app.getGPUInfo('basic'),
      getLoginItemSettings: () => app.getLoginItemSettings(),
      processUptime: () => process.uptime(),
      // read through the binding: the clock is installed at boot, possibly after this reader
      resumeClock: { secondsAgo: () => (adResumeClock ? adResumeClock.secondsAgo() : undefined) },
      nativeTheme,
      appFacts: {
        channel: app.isPackaged ? 'stable' : 'dev',
        installMethod: installMethodOf({
          isPackaged: app.isPackaged,
          platform: process.platform,
          env: process.env,
          resourcesPath: process.resourcesPath,
        }),
        electronVersion: process.versions.electron,
        // Desktop has no tray or menu-bar mode: it always lives in the dock / taskbar.
        tray: false,
      },
    })
  }
  return adContextReader
}

function warmAdContextReader() {
  try {
    // A window-less read starts the editor and GPU caches; its result is discarded.
    ensureAdContextReader().read(null)
  } catch {
    // Warming is best effort; the handler builds the reader on demand.
  }
}

ipcMain.handle('ads:context', (event) => {
  try {
    if (!isTrustedAppSender(event, isAppUrl)) return {}
    return ensureAdContextReader().read(BrowserWindow.fromWebContents(event.sender))
  } catch {
    return {}
  }
})

// Frameless (Linux) title-bar buttons. Preview content can't reach these — a
// <webview> gets no preload at all (see will-attach-webview), so it has no
// ipcRenderer; acting on the sender's window is just belt-and-braces. Results
// come back on 'window-state' like any WM-driven change.
ipcMain.handle('window:minimize', (event) => {
  BrowserWindow.fromWebContents(event.sender)?.minimize()
})

ipcMain.handle('window:toggleMaximize', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  if (win?.isMaximized()) win.unmaximize()
  else win?.maximize()
})

// close(), not destroy(), so shutdown runs the same as a native close.
ipcMain.handle('window:close', (event, rendererClosedThread) => {
  if (!isTrustedAppSender(event, isAppUrl)) return
  const win = BrowserWindow.fromWebContents(event.sender)
  if (!win) return
  // Cmd+W closes the thread before its now-empty renderer asks to close the window. The custom
  // title-bar x does not, so its native close must still post the server request below.
  if (rendererClosedThread === true) win.rendererClosedThread = true
  // the boot report of a main window reopened later says which kind of close preceded it
  win.closeRequestedByApp = true
  win.close()
})

ipcMain.handle('window:openThread', (_event, { threadId, projectPath, focus }) => {
  if (typeof threadId !== 'string' || !threadId) return
  if (typeof projectPath !== 'string' || !projectPath) return
  openThreadWindow(threadId, projectPath, focus !== false)
})

installFileNavigation({
  ipcMain,
  getMainWindow: () => mainWindow,
  openMainWindow: boot,
  focusApp: () => app.focus({ steal: true }),
})

// The end of a sign-in the user left the app to finish. Their browser is showing "you're signed
// in" and the thing they wanted is behind it, so the app comes back to them rather than waiting to
// be found — the same courtesy `second-instance` already extends to a re-launch.
//
// Which window, and the platform handling, live in surface-window.cjs so they can be tested without
// Electron. Focusing one window several times is a no-op, so the several windows that each report
// the same sign-in need no de-duplication here.
ipcMain.on('window:signInCompleted', () => {
  surfaceWindow({ mainWindow, threadWindows, focusApp: () => app.focus({ steal: true }) })
})

// The window frame Electron draws is ours to colour; the page inside re-tones itself.
function paintWindows() {
  const colors = shellColors()
  for (const win of BrowserWindow.getAllWindows()) {
    if (browserNative?.isParkingWindow(win)) continue
    win.setBackgroundColor(colors.background)
    if (process.platform === 'win32') {
      win.setTitleBarOverlay({ color: colors.overlay, symbolColor: colors.overlaySymbol })
    }
  }
}

ipcMain.on('theme:set', (event, theme, colors) => {
  if (!interfaceZoom.trusted(event)) return
  shellTheme.set(theme, colors, event.sender.id)
})

ipcMain.handle('interface-zoom:get', (event) => {
  if (!interfaceZoom.trusted(event)) throw new Error('Untrusted interface size request')
  return interfaceZoom.get()
})
ipcMain.handle('interface-zoom:set', (event, value) => {
  if (!interfaceZoom.trusted(event)) throw new Error('Untrusted interface size request')
  return interfaceZoom.set(value)
})

// null when this build has no Discord application: the renderer hides the setting entirely
ipcMain.handle('discord:enabled', () => (discordClientId ? discordEnabled : null))
ipcMain.handle('discord:setEnabled', (_event, value) => {
  if (!discordClientId) return null
  discordEnabled = value === true
  try {
    fs.writeFileSync(discordPrefFile, discordEnabled ? 'on' : 'off')
  } catch {}
  discordPresence?.setEnabled(discordEnabled)
  return discordEnabled
})
// A second listener on the renderer's busy heartbeat (updater.cjs owns the first): the activity
// says whether an agent is working. Repeats of the same answer are dropped in discord-presence.
ipcMain.on('update:busy', (_event, value) => discordPresence?.setBusy(!!value))

// The OS changed appearance — macOS switching at sunset, or the user flipping it. Renderers learn
// this themselves through `prefers-color-scheme`, so this only repaints the native chrome around
// them. A pinned theme ignores it: themeSource is holding Chromium to our choice either way.
nativeTheme.on('updated', () => {
  if (shellTheme.pref() !== 'system') return
  paintWindows()
})

installTextEditing(ipcMain, (event) => isTrustedAppSender(event, isAppUrl))

ipcMain.handle('menu:tabContext', (event) => {
  return new Promise((resolve) => {
    let settled = false
    const done = (action) => {
      if (settled) return
      settled = true
      resolve(action)
    }
    const menu = Menu.buildFromTemplate([
      { label: 'Mark as unread', click: () => done('mark-unread') },
      { label: 'Rename Tab', click: () => done('rename') },
      { label: 'Export as Markdown…', click: () => done('export-markdown') },
      { label: 'Move to New Window', click: () => done('move-to-window') },
      { label: 'Close Tab', click: () => done('close') },
    ])
    menu.popup({
      window: BrowserWindow.fromWebContents(event.sender) ?? undefined,
      // the callback fires on dismissal AND before a click lands; give the click a beat
      callback: () => setTimeout(() => done(null), 100),
    })
  })
})

function reloadApp() {
  const focused = BrowserWindow.getFocusedWindow()
  if (hostedWorkspace.ownsWindow(focused)) {
    focused.webContents.reload()
    return
  }
  if (focused && [...threadWindows.values()].includes(focused)) {
    windowLoads.initiating(focused.webContents, 'menu-reload')
    void focused.loadURL(focused.webContents.getURL())
    return
  }
  if (mainWindow) windowLoads.initiating(mainWindow.webContents, 'menu-reload')
  if (appUrl) void mainWindow?.loadURL(appUrl)
}

function buildMenu() {
  const template = appMenuTemplate({
    platform: process.platform,
    appName: app.name,
    sendMenuCommand: (name) => menuRouter.sendMenuCommand(name),
    checkForUpdates: () => checkForUpdatesInteractive(),
    requestQuit: () => requestQuit(),
    reloadApp,
    zoomCommand: (action) => interfaceZoom.command(action),
  })
  legacyAppMenu = Menu.buildFromTemplate(template)
  Menu.setApplicationMenu(legacyAppMenu)
}

// Hosted workspace actions live in its shared web UI. The native menu must not
// send legacy tab/project commands into the hidden broker's renderer.
function buildHostedMenu() {
  const template = appMenuTemplate({
    platform: process.platform,
    appName: app.name,
    sendMenuCommand: (command) => hostedWorkspace.sendMenuCommand(command),
    checkForUpdates: () => checkForUpdatesInteractive(),
    requestQuit: () => requestQuit(),
    reloadApp,
    zoomCommand: (action) => hostedWorkspace.sendMenuCommand(`zoom-${action}`),
    allowTabPopout: false,
  })
  const menu = Menu.buildFromTemplate(template)
  updateMenuShortcuts(menu, hostedWorkspace.shortcutBindings())
  Menu.setApplicationMenu(menu)
}

// macOS shows the Dock / Cmd+Tab icon from the running .app bundle, NOT from a
// BrowserWindow's `icon` option (that one is ignored on macOS). In the packaged
// app the bundled icon.icns covers this, but in dev the running bundle is
// Electron's own, so without this the switcher shows the Electron logo. Setting
// the dock icon at runtime fixes both Dock and Cmd+Tab in dev. (The Cmd+Tab
// *name* comes from the bundle's CFBundleName, which has no runtime API — see
// scripts/brand-dev-electron.ts for the dev-only fix.)
function applyDockIcon() {
  if (process.platform !== 'darwin' || !app.dock) return
  try {
    if (fs.existsSync(APP_ICON_PATH)) app.dock.setIcon(APP_ICON_PATH)
  } catch {
    /* best-effort — a bad icon shouldn't stop the app booting */
  }
}

async function boot() {
  // The chrome Electron draws around the UI — the revealed menu bar, the native
  // title bar, context menus, file dialogs — follows the OS theme, so a
  // light-themed OS framed the dark app in white. Pin it to the app's theme
  // instead: the mirror file read at startup (the app's last theme), replaced
  // when the hosted workspace reports its account appearance. A preference of
  // 'system' hands that pinning back to the OS, which is the whole point of it.
  // (Widgets *inside* the page are a separate opt-in: `color-scheme` in app.css.)
  nativeTheme.themeSource = shellTheme.pref()
  applyDockIcon()
  // Reattach, don't respawn: on a macOS dock re-activate the window may have been
  // closed while the orchestrator stayed alive. Spawning another would overwrite
  // serverProc and leak the first. Reuse the live one and just open a window.
  if (serverProc && appUrl) {
    const win = createWindow('main-reopened')
    await loadAppURL(win, appUrl)
    // Drop the startup splash from history, just as on a fresh boot below.
    win.webContents.navigationHistory.clear()
    bootCompleted = true
    return
  }
  // Persist the receipt's first-launch moment before Bun can create state.json. Network delivery
  // runs independently and is retried from disk if this launch is offline or the runtime fails.
  desktopAcquisition.started()
  bootTelemetry.started()
  const win = createWindow()
  try {
    // Dev-UI mode: Vite serves the renderer, so the orchestrator must listen on exactly
    // the port Vite proxies to. scripts/dev.ts picks both and passes them here; the
    // 5174/8787 fallbacks cover a hand-rolled `FREEBUFF_DEV_UI=1 electron .`.
    // Otherwise the Bun server serves the built SPA and any free port will do.
    const devUi = !!process.env.FREEBUFF_DEV_UI
    const devUiPort = Number(process.env.FREEBUFF_DESKTOP_UI_PORT) || 5174
    const devApiPort = Number(process.env.FREEBUFF_DESKTOP_API_PORT) || 8787
    const requestedPort = devUi ? devApiPort : 0
    // Bun reads the acquisition id once. A short-code install has only its code until the first
    // report trades it for the receipt, so give that a bounded head start; a no-op otherwise.
    const acquisitionReady = desktopAcquisition.ready(3_000)
    shellLifetime = await createShellLifetimeServer((error) => {
      console.error(`[shell-lifetime] worker failed: ${error.message}`)
      shellLifetime = null
      shuttingDown = true
      quitApp()
    })
    // must exist before the spawn: its port rides the orchestrator's env, its token the stdin bootstrap
    cdpBridge = await createCdpBridge({
      getWebContents: (id) => webContents.fromId(id),
      browserNative,
    })
    // must also exist before the spawn: its port rides the orchestrator's env, its token the stdin bootstrap.
    //
    // Wrapped, because this sits on the path that gates spawning the orchestrator and every user
    // executes it whether or not they have a single connector. A throw or a hang here is not a
    // degraded feature, it is an app that never finishes starting — which is exactly what happened
    // when the keychain probe blocked boot on a machine whose login keychain was locked. So: bounded,
    // caught, and left null. Both places that read it already guard for null, so the app comes up
    // and only MCP approval is unavailable — the correct thing to lose. The encrypted sign-in store
    // rides this bridge too, so without it the orchestrator falls back to the plaintext token in
    // state.json for that launch (an already-encrypted one stays unread, not deleted) — see
    // src/server/repo/auth-store.ts.
    // The kill switch covers boot too, not only `toolsForTurn` — otherwise disabling MCP still
    // leaves every user executing its startup path.
    await acquisitionReady.catch(() => {})
    mcpConsentBridge = process.env.FREEBUFF_MCP_DISABLED === '1' ? null : await withBoundedBoot('mcp-consent-bridge', () =>
      createMcpConsentBridge({
      // Unavailable on a host with no keychain — a Linux box with no keyring, say. `/secret` then reports
      // that it cannot store anything, which is the right answer: the fallback is not a plaintext
      // file of refresh tokens, it is asking the user to sign in again after a restart.
      secrets: createSecretStore({
        safeStorage,
        file: path.join(app.getPath('userData'), 'mcp-secrets.json'),
      }),
      // The sign-in token. Constructing it touches nothing (same lazy probe), and the orchestrator
      // only asks when it has a plaintext token to migrate or an encrypted one to read, so a fresh
      // profile — a CI runner with a locked keychain — never reaches the keychain at all.
      // `basic_text` is refused: Chromium's no-keyring fallback uses a hardcoded key, and a token
      // there stays honestly in state.json instead (see src/server/repo/auth-store.ts).
      authSecrets: createSecretStore({
        safeStorage: authSafeStorage(),
        file: authSecretsPath(),
        refuseBackends: ['basic_text'],
      }),
      // Freebuff's own window rather than the OS message box — but still drawn by MAIN, which is
      // the part that matters: the app's renderer displays untrusted agent and MCP output, so an
      // approval sharing that DOM would be one XSS away from approving itself. This window is a
      // separate process with its own origin that the transcript cannot reach.
      confirm: createConsentWindow({
        BrowserWindow,
        ipcMain,
        theme: resolvedTheme,
        // A host that cannot open a window must still be able to ask a human; it must never
        // degrade to assuming yes.
        fallback: (parent, options) =>
          parent && !parent.isDestroyed()
            ? dialog.showMessageBox(parent, options)
            : dialog.showMessageBox(options),
      }),
      // On macOS a message box parented to a hidden or minimized window becomes a sheet nobody can
      // see, and this prompt can arrive without the user having asked for anything — so it must be
      // findable. Prefer a visible window; otherwise go unparented, which floats free. Same
      // reasoning as askSync's tolerance of a parent that has gone away.
      getWindow: () => {
        const focused = BrowserWindow.getFocusedWindow()
        if (focused && !focused.isDestroyed() && focused.isVisible()) return focused
        const visible = BrowserWindow.getAllWindows().find(
          (w) => !w.isDestroyed() && w.isVisible() && !w.isMinimized(),
        )
        return visible ?? null
      },
      }),
    )
    // bounded and non-throwing (see signing.cjs), so awaiting it can't stall boot
    signing = await detectSigning({
      platform: process.platform,
      isPackaged: app.isPackaged,
      execPath: process.execPath,
    })
    // A launch while a Windows update is still writing the new version waits for it here, before
    // the runtime is chosen (bun-runtime.cjs). The installer's own relaunch at the end of the
    // install lands on `second-instance` and focuses this window.
    if (app.isPackaged && process.platform === 'win32') {
      await waitForInstall({
        entry: path.join(process.resourcesPath, 'orchestrator', 'orchestrator.js'),
        finished: path.join(
          path.dirname(process.execPath),
          `Uninstall ${path.parse(process.execPath).name}.exe`,
        ),
        exists: fs.existsSync,
        log: (line) => console.error(`[orchestrator] ${line}`),
      })
    }
    const port = await startWithRetries({
      start: () => startOrchestrator(requestedPort),
      switchToBaseline: switchToBaselineRuntime,
      forgetBaseline: () => bunRuntimeMemory().forget(),
      log: (line) => console.error(`[orchestrator] ${line}`),
    })
    serverPort = port
    appUrl = devUi ? `http://127.0.0.1:${devUiPort}/` : `http://127.0.0.1:${port}/`
    // Pin the navigation/window-open guards to this exact origin.
    appOrigin = new URL(appUrl).origin
    await loadAppURL(win, appUrl)
    // Native mouse Back bypasses will-navigate and can return to the inert splash.
    win.webContents.navigationHistory.clear()
  } catch (err) {
    // before the dialog, which stalls this process's network
    await bootTelemetry.failed(err)
    if (err?.orchestratorFailure) {
      await showOrchestratorFailure(err.orchestratorFailure, win)
    } else {
      dialog.showErrorBox('Freebuff failed to start', String(err?.message ?? err))
    }
    quitApp()
    return
  }
  // The renderer is up: from here a subprocess launch failure is a mid-session
  // fault, not a failed startup.
  bootCompleted = true
  buildMenu()

  // Ad context wave 2 (COD-757): time since the last wake from sleep. Once per process.
  if (!adResumeClock) {
    try {
      adResumeClock = createResumeClock({ powerMonitor: require('electron').powerMonitor })
    } catch {
      adResumeClock = null
    }
  }
  warmAdContextReader()

  // Start checking for new releases (no-op in dev; see updater.cjs). init() is
  // idempotent, so a macOS dock re-activate that re-runs boot() won't double it.
  updateChecker = updater.init({
    currentVersion: app.getVersion(),
    isPackaged: app.isPackaged,
    releaseFlavor: releaseFlavor(),
    getWindow: () => mainWindow,
    busy: busySignal,
    hosted: hostedWorkspace.updateSurface,
  })
  scheduleOrchestratorBundleCheck()

  // after the window, not before: presence is garnish, and boot() re-runs on a dock re-activate
  if (discordClientId && !discordPresence) {
    discordPresence = createDiscordPresence({
      clientId: discordClientId,
      paths: discordIpcPaths(process.platform, process.env),
      connect: (socketPath) => net.createConnection(socketPath),
      enabled: discordEnabled,
      log: (line) => console.error(`[discord] ${line}`),
    })
  }
}

// This machine cannot sandbox, so re-exec with --no-sandbox on the real command
// line — appending the switch from JS is too late to matter (see linux-launch.cjs).
// Checked BEFORE the single-instance lock so this short-lived process never takes
// the lock the replacement is about to need. app.relaunch only records the intent;
// app.exit performs it, skipping before-quit/will-quit — correct here, since
// nothing has been started yet for those handlers to tear down.
if (linuxLaunch.relaunchArgs && linuxLaunch.relaunchExecPath) {
  // execPath is resolved in linux-launch.cjs: $APPIMAGE, not process.execPath,
  // because the latter points inside the /tmp squashfs mount that unmounts the
  // moment we exit — the relaunch would never come back.
  app.relaunch({ execPath: linuxLaunch.relaunchExecPath, args: linuxLaunch.relaunchArgs })
  app.exit(0)
} else if (linuxLaunch.relaunchArgs) {
  // We need to re-exec but have nowhere to re-exec FROM — the AppImage was moved,
  // deleted, or half-replaced by an interrupted update. Relaunching anyway would
  // exit into nothing and the app would vanish without a word, so say it instead.
  // showErrorBox is the one dialog usable before `ready`.
  const { message, detail } = describeSandboxFailure({
    sandbox: linuxLaunch.sandbox,
    sandboxOff: false,
    canRelaunch: false,
  })
  dialog.showErrorBox(message, detail)
  app.exit(1)
}
// Single-instance lock — a second launch focuses the existing window.
else if (!app.requestSingleInstanceLock()) {
  quitApp()
} else {
  // Holding the lock, before ready: no window and no GPU process of ours has these open yet.
  // Shader and code caches from the previous build can leave a blank, flickering or stale window
  // after an update; Chromium rebuilds them (stale-caches.cjs).
  if (appVersionChanged) void clearStaleCaches({ userData: app.getPath('userData') })
  app.on('second-instance', (_event, argv) => {
    if (argv.some((arg) => signInLinks.handle(arg))) return
    const labLink = argv.find((arg) => parseLabLink(arg))
    if (labLink) void openLabTestLink(labLink)
    else if (hostedWorkspace.focus()) return
    const win =
      mainWindow ?? [...threadWindows.values()].find((w) => !w.isDestroyed())
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })

  app.whenReady().then(async () => {
    // A source build must not steal the installed app's OS protocol registration.
    if (app.isPackaged) app.setAsDefaultProtocolClient('freebuff')
    // Windows installs an update downloaded in an earlier session here, before any window or the
    // orchestrator exists; the installer relaunches the new version (updater.cjs).
    const installing = await updater.installAtLaunch({
      currentVersion: app.getVersion(),
      isPackaged: app.isPackaged,
      // from the files alone: releaseFlavor() runs bun.exe, which must not start before an install
      releaseFlavor: app.isPackaged
        ? installerFlavor(bunRuntimeCandidates(process.resourcesPath, process.platform, fs.existsSync))
        : 'standard',
      report: reportUpdateInstall,
    })
    if (installing) {
      quitApp()
      return
    }
    await boot()
    keepAwake.start()
    watchAppMemory({
      app, BrowserWindow, webContents, isHosted: (win) => hostedWorkspace.ownsWindow(win),
      report: (sample) => {
        if (appUrl) postMutation(fetch, new URL('api/diagnostics/app-memory', appUrl), apiLaunchToken, sample).catch(() => {})
      },
    })
    signInLinks.ready()
    if (pendingLabLink) {
      const value = pendingLabLink
      pendingLabLink = null
      void openLabTestLink(value)
    }
  })

  // A Chromium subprocess that fails to LAUNCH (as opposed to crashing later) is
  // the sandbox symptom this file's preflight exists to prevent: the zygote can't
  // fork, so the GPU process, the network service, and every renderer die in turn
  // and the user gets a dead window with the explanation only on stderr — which a
  // GUI launch throws away. Catch it here and say something.
  //
  // Best-effort by nature: when Chromium decides the GPU process is unusable it
  // aborts the browser process outright ("Goodbye"), and no handler runs at all.
  // The preflight is the actual fix; this is the net under it, and it also covers
  // the machines whose sandbox breaks in a way the sysctl probes don't predict.
  //
  // Scoped to the bootstrap window on purpose. `child-process-gone` covers GPU,
  // Zygote and Utility children for the WHOLE session, and a utility process can
  // fail to fork mid-run for reasons that have nothing to do with the sandbox —
  // memory pressure being the obvious one, in an app that also runs preview
  // <webview>s. Firing this two hours in would put a modal titled "Freebuff
  // failed to start" over a working session, with both buttons ending it. Once
  // the first window has loaded, a launch failure is not a startup failure, so
  // it goes to the log instead.
  let sandboxDialogShown = false
  app.on('child-process-gone', (_event, details) => {
    if (process.platform !== 'linux' || details.reason !== 'launch-failed') return
    if (sandboxDialogShown) return
    if (bootCompleted) {
      console.error(
        `[linux-launch] ${details.type} process failed to launch after startup: ${details.reason}`,
      )
      return
    }
    sandboxDialogShown = true

    // Resolved fresh, not reused from startup: the AppImage can be moved or
    // replaced by an update while the app is running, and a retry button that
    // exits into nothing is worse than no button at all.
    const relaunchExecPath = resolveRelaunchExecPath()
    const { message, detail, canRetryWithoutSandbox } = describeSandboxFailure({
      sandbox: linuxLaunch.sandbox,
      sandboxOff: linuxLaunch.sandboxOff,
      canRelaunch: !!relaunchExecPath,
    })
    const buttons = canRetryWithoutSandbox
      ? ['Relaunch Without Sandbox', 'Quit']
      : ['Show Log', 'Quit']
    const body = `${detail}\n\n(${details.type} process: ${details.reason})`
    // A launch failure this early can land before `ready`, where the dialog
    // module throws — and an exception here would replace the message we came to
    // show with a silent crash, which is the exact failure being fixed.
    // showErrorBox is the one dialog documented as safe before ready; it has no
    // buttons, so the pre-ready path explains and quits rather than offering the
    // retry. Nothing is running yet, so there is nothing to tear down.
    if (!app.isReady()) {
      dialog.showErrorBox('Freebuff failed to start', body)
      app.exit(1)
      return
    }
    let response
    try {
      response = dialog.showMessageBoxSync({
        type: 'error',
        title: 'Freebuff failed to start',
        message,
        detail: body,
        buttons,
        defaultId: 0,
        cancelId: 1,
        noLink: true,
      })
    } catch (err) {
      console.error('[linux-launch] could not show the failure dialog:', err?.message ?? err)
      // quit(), not exit(): same orchestrator-orphaning reason as the retry below.
      quitApp()
      return
    }
    if (response !== 0) {
      quitApp()
      return
    }
    if (canRetryWithoutSandbox) {
      // Re-exec with the switch on argv rather than persisting a "sandbox off"
      // flag: the retry lasts exactly one run, so a single odd failure can never
      // leave this install permanently unsandboxed. A machine that is genuinely
      // broken gets caught by the preflight on the next launch instead.
      // canRetryWithoutSandbox is only true when relaunchExecPath resolved, so
      // this cannot relaunch into a path that no longer exists.
      //
      // quit(), NOT exit(): unlike the startup branch, this handler can run after
      // boot() has spawned the Bun orchestrator, and app.exit skips before-quit —
      // the only place stopOrchestrator() runs. That would strand a live
      // orchestrator on 127.0.0.1 holding its sessions, and the replacement picks
      // a fresh port so nothing would ever collide to make the leak visible.
      // app.relaunch only records the intent, so it still fires after a clean quit.
      app.relaunch({
        execPath: relaunchExecPath,
        args: [...process.argv.slice(1), NO_SANDBOX],
      })
      quitApp()
      return
    }
    try {
      shell.showItemInFolder(path.join(app.getPath('logs'), 'orchestrator-stderr.log'))
    } catch {
      /* the log may not exist yet — the dialog was still the point */
    }
    quitApp()
  })

  app.on('activate', () => {
    if (hostedWorkspace.focus()) return
    if (!mainWindow) boot()
    else {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.show()
      mainWindow.focus()
    }
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') quitApp()
  })

  let orchestratorStoppedForQuit = false
  let waitingToQuit = false
  app.on('before-quit', (event) => {
    // Includes Quit from the macOS Dock, which bypasses the application menu.
    if (!quitting && !updateChecker?.restartingForUpdate()) {
      event.preventDefault()
      requestQuit()
      return
    }
    quitting = true
    if (orchestratorStoppedForQuit) return
    event.preventDefault()
    if (waitingToQuit) return
    waitingToQuit = true
    // The updater's restart relaunches at once: the orchestrator keeps every paid hour held for the
    // relaunch to adopt, as after a crash, instead of ending it (docs/crash-safety.md). Asked before
    // the stop, which is what starts its shutdown.
    const announced = updateChecker?.restartingForUpdate()
      ? announceUpdateRestart(fetch, appUrl, apiLaunchToken)
      : Promise.resolve(false)
    const stopped = announced.then(() => stopOrchestrator())
    // quitting before the app came up is a launch that never did: a slow (scanned) or stuck start
    void Promise.allSettled([browserNative.close(), stopped, bootTelemetry.failed()]).finally(() => {
      orchestratorStoppedForQuit = true
      quitApp()
    })
  })
  app.on('will-quit', () => {
    discordPresence?.stop()
    void stopOrchestrator()
  })
}
