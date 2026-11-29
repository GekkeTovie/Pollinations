// Chromium's remote-debugging switches have no Electron fuse. On a packaged
// build they would let any process running as the user launch the signed app
// with a DevTools endpoint and drive it: the keychain-backed session token, the
// browser profiles and the app's macOS privacy grants. Node's `--inspect`,
// `NODE_OPTIONS` and `ELECTRON_RUN_AS_NODE` are switched off by fuses at pack
// time (scripts/ad-hoc-sign.cjs); this covers the rest. Chromium reads a
// switch after `--` or `-` (and `/` on Windows) and folds its case on Windows,
// so every spelling it accepts is refused.
const REMOTE_DEBUGGING_SWITCH = /^(--|-|\/)remote-debugging-(port|pipe|address)(=|$)/i

function hasRemoteDebuggingSwitch(argv) {
  return argv.some((arg) => REMOTE_DEBUGGING_SWITCH.test(arg))
}

module.exports = { hasRemoteDebuggingSwitch }
