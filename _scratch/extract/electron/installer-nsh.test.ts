// build/installer.nsh cannot import the values it hardcodes, so this holds it to the modules that
// own them: a rename on either side alone would silently break `fresh` and `runtime_present`, or
// send the installer rows nowhere.
import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

import {
  DESKTOP_INSTALLER_CODE_ALPHABET,
  DESKTOP_INSTALLER_CODE_LENGTH,
} from '@codebuff/common/util/desktop-acquisition-receipt'

const require_ = createRequire(import.meta.url)
const { realStatePath } = require_('./desktop-profile.cjs')
const { bunRuntimeCandidates } = require_('./bun-runtime.cjs')
const { apiHost, shipCrashRecord } = require_(
  './orchestrator-crash-telemetry.cjs',
)

const nsh = readFileSync(
  path.join(import.meta.dir, '..', 'build', 'installer.nsh'),
  'utf8',
)
/** `file` relative to `root`, written the way Windows (and so NSIS) writes it. */
const below = (root: string, file: string) =>
  path.relative(root, file).split(path.sep).join('\\')

test('installer.nsh checks the paths and posts to the endpoint the shell itself uses', async () => {
  const checked = [...nsh.matchAll(/\$\{FileExists\} "([^"]+)"/g)].map(
    (match) => match[1],
  )
  const home = path.resolve('home')
  expect(checked).toContain(`$PROFILE\\${below(home, realStatePath(home))}`)
  // the installer's resources\ is Electron's process.resourcesPath
  const resources = path.resolve('resources')
  const { standard, baseline } = bunRuntimeCandidates(
    resources,
    'win32',
    () => true,
  )
  expect(checked).toContain(
    `$INSTDIR\\resources\\${below(resources, standard)}`,
  )
  expect(checked).toContain(
    `$INSTDIR\\resources\\${below(resources, baseline)}`,
  )

  let posted = ''
  await shipCrashRecord(
    async (url: string) => ((posted = url), { ok: true }),
    {},
    { host: apiHost({}) },
  )
  expect([
    ...new Set(
      [...nsh.matchAll(/"(https?:\/\/[^"]+)"/g)].map((match) => match[1]),
    ),
  ]).toEqual([posted])
})

test('receipt hooks run before telemetry and never attribute updates or an existing profile', () => {
  const read = nsh.slice(
    nsh.indexOf('Function freebuffReadInstallReceipt'),
    nsh.indexOf('Function freebuffPersistInstallReceipt'),
  )
  expect(read).toContain('${If} ${isUpdated}\n    Return')
  expect(read).not.toContain('${Silent}')
  expect(read).toContain(
    '${FileExists} "$PROFILE\\.config\\freebuff-desktop\\state.json"',
  )
  expect(read).toContain('StrCpy $FreebuffInstallReceipt ""')
  const persist = nsh.slice(
    nsh.indexOf('Function freebuffPersistInstallReceipt'),
    nsh.indexOf('; Install telemetry'),
  )
  expect(persist).toContain('$FreebuffFreshInstall != "true"')
  expect(persist).toContain(
    '${AndIfNot} ${FileExists} "$LOCALAPPDATA\\Freebuff\\install-receipt.txt"',
  )
  expect(persist).toContain('FileWrite $R0 "$FreebuffInstallReceipt$\\r$\\n"')
  expect(persist).toContain('IfErrors 0 +2')
  expect(persist).toContain('SetErrors')
  expect(persist).toContain('Pop $0')
  expect(nsh).toContain(
    '!macro customInit\n  Call freebuffReadInstallReceipt\n',
  )
  expect(nsh).toContain(
    '!macro customInstall\n  Call freebuffPersistInstallReceipt\n',
  )
})

test('Windows receipt parser accepts only the bounded filename carrier, not an arbitrary command argument', () => {
  expect(nsh).toContain('StrCpy $R0 $EXEFILE')
  expect(nsh).toContain('StrCmpS $R1 "--fb_" freebuff_marker_found')
  expect(nsh).toContain('StrCmpS $R1 "v1."')
  expect(nsh).toContain('StrCmpS $R1 "windows."')
  expect(nsh).toContain('StrCmpS $R1 "windows-arm64."')
  expect(nsh).toContain('StrCmpS $R1 "windows-baseline."')
  expect(nsh).toContain('${If} $R1 != 43')
  expect(nsh).toContain('StrCmp $R1 " ("')
  expect(nsh).toContain(
    'StrCpy $R6 "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ_-"',
  )
  expect(nsh).not.toContain('$CMDLINE')
})

test('Windows receipt parser also accepts a Freebuff-Setup-<code>.exe short code', () => {
  expect(nsh).toContain('StrCmpS $R1 "Freebuff-Setup-" 0 freebuff_marker_scan')
  // common/util/desktop-acquisition-receipt.ts owns the alphabet and length.
  expect(nsh).toContain(
    `StrCpy $R6 "${DESKTOP_INSTALLER_CODE_ALPHABET}"`,
  )
  expect(nsh).toContain(`\${If} $R2 < ${DESKTOP_INSTALLER_CODE_LENGTH}`)
  expect(nsh).toContain(`StrCpy $R3 $R3 ${DESKTOP_INSTALLER_CODE_LENGTH}`)
})

// customCheckAppRunning replaces electron-builder's stock check, which ended only Freebuff.exe by
// image name and left bun.exe and Git Bash holding the install directory's files.
const macroBody = (name: string) => {
  const start = nsh.indexOf(`!macro ${name}\n`)
  expect(start).toBeGreaterThanOrEqual(0)
  return nsh.slice(start, nsh.indexOf('!macroend', start))
}
const appProcesses = /!define FREEBUFF_APP_PROCESSES "(.+)"\n/.exec(nsh)?.[1] ?? ''
/** An nsExec command line as the installer runs it: defines expanded, `$$` unescaped. */
const runtime = (line: string) =>
  line
    .replaceAll('${FREEBUFF_APP_PROCESSES}', appProcesses)
    .replaceAll('${APP_EXECUTABLE_FILENAME}', 'Freebuff.exe')
    .replaceAll('$SYSDIR', 'C:\\WINDOWS\\system32')
    .replaceAll('$$', '$')
const commands = [...nsh.matchAll(/nsExec::Exec `([^`]+)`/g)].map((match) =>
  runtime(match[1]!),
)

test('the app-running check matches every process under the install directory but itself', () => {
  expect(appProcesses).toContain('$$_.ExecutablePath.StartsWith(')
  // the trailing separator keeps a sibling such as "Freebuff Beta" from matching
  expect(appProcesses).toContain(
    "$$env:FREEBUFF_INSTDIR.TrimEnd('\\') + '\\', 'OrdinalIgnoreCase'",
  )
  expect(appProcesses).toContain(
    '$$_.ProcessId -ne $$env:FREEBUFF_INSTALLER_PID',
  )
  expect(appProcesses).toContain('-ErrorAction Stop')
  const kill = macroBody('freebuffKillAppProcesses')
  expect(kill).toContain('Stop-Process -Id $$_.ProcessId -Force')
  // the shell goes first, so it cannot start another orchestrator while the rest are killed
  expect(kill).toContain(
    "Sort-Object { $$_.Name -ne '${APP_EXECUTABLE_FILENAME}' }",
  )
})

test('no path is spliced into a PowerShell command line', () => {
  const check = macroBody('customCheckAppRunning')
  expect(check).toContain('StrCpy $R0 $INSTDIR')
  expect(check).toContain(
    'SetEnvironmentVariable(t "FREEBUFF_INSTDIR", t R0)',
  )
  const powershell = commands.filter((line) => line.includes('powershell.exe'))
  expect(powershell).toHaveLength(2)
  for (const command of powershell) {
    expect(command).not.toContain('$INSTDIR')
    // inside -Command "...", a double quote would end the script
    const script = command.slice(command.indexOf('-Command "') + 10, -1)
    expect(script).not.toContain('"')
  }
  // and the app the installer starts afterwards does not inherit them
  expect(check).toContain(
    'SetEnvironmentVariable(t "FREEBUFF_INSTALLER_PID", p 0)',
  )
  expect(check).toContain('SetEnvironmentVariable(t "FREEBUFF_INSTDIR", p 0)')
})

test('every command fits in an NSIS string (NSIS_MAX_STRLEN, 1024)', () => {
  expect(commands.length).toBeGreaterThanOrEqual(4)
  for (const command of commands) expect(command.length).toBeLessThan(1024)
})

test('an update waits for the app to close itself; a manual install asks first', () => {
  const check = macroBody('customCheckAppRunning')
  expect(check).toContain('${OrIfNot} ${isUpdated}\n    ${OrIf} $R1 >= 20')
  expect(check).toContain(
    'MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "$(appRunning)" /SD IDOK IDOK freebuff_close_app',
  )
  expect(check).toContain(
    '"$(appCannotBeClosed)" /SD IDCANCEL IDRETRY freebuff_retry_close',
  )
  // without PowerShell, the stock kill by image name, but with the app's tree
  expect(check).toContain('taskkill /F /T /IM "${APP_EXECUTABLE_FILENAME}"')
  // the stock check's process-info helper is not included once this macro exists
  expect(check).not.toContain('$pid')
  expect(check).not.toContain('GetProcessInfo')
  for (const label of [
    'freebuff_close_app',
    'freebuff_retry_close',
    'freebuff_close_by_name',
  ]) {
    expect(check.split(`${label}:`).length - 1).toBe(1)
  }
})

// Between the old version's uninstall and this one's files there is no app on disk. A shutdown
// there left people with nothing, so the next sign-in finishes the install until it is done.
test('an install in progress is finished at the next sign-in, and only while it is in progress', () => {
  const key = '"${FREEBUFF_RUNONCE_KEY}" "${FREEBUFF_RUNONCE_VALUE}"'
  expect(nsh).toContain(
    '!define FREEBUFF_RUNONCE_KEY "Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce"',
  )
  // registered last in the check, once every process is gone and right before the old uninstall,
  // and never from the uninstaller, which inserts the same check
  const check = macroBody('customCheckAppRunning')
  expect(check.trimEnd()).toEndWith(
    '!ifndef BUILD_UNINSTALLER\n    !insertmacro freebuffRegisterFinishInstall\n  !endif',
  )
  expect(macroBody('freebuffRegisterFinishInstall')).toContain(
    `WriteRegStr HKCU ${key} '"$EXEPATH" --updated --force-run'`,
  )
  // cleared as the last step of an install whose files, Apps entry and shortcuts are in
  expect(macroBody('customInstall').trimEnd()).toEndWith(
    '!insertmacro freebuffClearFinishInstall',
  )
  const clear = macroBody('freebuffClearFinishInstall')
  expect(clear).toContain(`DeleteRegValue HKCU ${key}`)
  expect(clear).toContain('SetErrors')
  // a person removing Freebuff by hand clears it; the update's run of the old uninstaller must not
  const uninstall = macroBody('customUnInstall')
  expect(uninstall).toContain('${IfNot} ${isUpdated}')
  expect(uninstall).toContain(`DeleteRegValue HKCU ${key}`)
})
