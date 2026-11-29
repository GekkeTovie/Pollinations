/**
 * This dialog is the last thing between a broken launch and a user who cannot start the app, so
 * what it says is the behaviour under test — not an implementation detail of it.
 */

import { describe, expect, test } from 'bun:test'
import { createRequire } from 'node:module'

const require_ = createRequire(import.meta.url)
const { describeFailure, COMPATIBILITY_BUILD_URL, PROFILE_BUSY_EXIT } = require_('./orchestrator-failure.cjs') as {
  describeFailure: (failure: {
    kind: string
    code?: number | null
    signal?: string | null
    platform: string
    arch?: string
    releaseFlavor?: string
    runtimeFlavor?: string
    baselineBundled?: boolean
    errorMessage?: string
    errorCode?: string
    stderrTail?: string
    spawnTarget?: { runtime: string; entry?: string; packaged?: boolean }
    childOutput?: { stdout: number; stderr: number }
    waitedMs?: number
    stdioStillOpen?: boolean
  }) => {
    title: string
    type: string
    message: string
    detail: string
    compatibilityBuildUrl?: string
    bunCrash?: { panic?: string; reportUrl?: string }
  }
  COMPATIBILITY_BUILD_URL: string
  PROFILE_BUSY_EXIT: number
}

// what the reported launch actually put on screen: bun's minified frames, ending in the throw
const MINIFIED_STACK = `139989 |     const code = error46 && typeof error46 === "object" && "code" in error46 ?
139990 |     throw new OrchestratorAlreadyRunningError(path23);
                     ^
OrchestratorAlreadyRunningError: Another Freebuff orchestrator is already using this Desktop state profile.`

describe('a profile another orchestrator already owns', () => {
  const busy = (platform: string) =>
    describeFailure({ kind: 'exit', code: PROFILE_BUSY_EXIT, platform, stderrTail: MINIFIED_STACK })

  test('reads as a sentence about Freebuff, not as a crash', () => {
    const { title, type, message, detail } = busy('win32')

    expect(message).toBe('Freebuff is already open')
    // the heading that used to sit above a stack trace claimed something had gone wrong
    expect(message).not.toMatch(/failed|unexpected/i)
    // and neither the title bar nor the icon may contradict it — both used to say "failed"
    expect(title).not.toMatch(/failed/i)
    expect(type).not.toBe('error')
    // nothing a person has to decode: no frames, no class names, no paths
    expect(detail).not.toContain('OrchestratorAlreadyRunningError')
    expect(detail).not.toContain(MINIFIED_STACK)
    expect(detail).not.toMatch(/\bat \w+ \(|\.sqlite|\bcode \d/)
  })

  test('names the place the reader would go, in their own platform s words', () => {
    expect(busy('win32').detail).toContain('Task Manager')
    expect(busy('darwin').detail).toContain('Activity Monitor')
    expect(busy('linux').detail).toContain('system monitor')
    // and the thing to look for there, which is not called "Freebuff"
    expect(busy('win32').detail).toContain('"bun"')
  })

  test('answers both halves: use the window you have, or clear the one you cannot see', () => {
    const { detail } = busy('darwin')

    expect(detail).toMatch(/if you can see a Freebuff window/i)
    expect(detail).toMatch(/leftover background process/i)
  })
})

describe('every other way a launch dies', () => {
  test('still reports the fault, and still hands over the log', () => {
    const { title, type, message, detail } = describeFailure({
      kind: 'exit',
      code: 1,
      signal: null,
      platform: 'darwin',
      stderrTail: 'SyntaxError: unexpected token\n',
    })

    expect(message).toBe('The Freebuff orchestrator failed to start or stopped unexpectedly.')
    expect(title).toBe('Freebuff failed to start')
    expect(type).toBe('error')
    expect(detail).toContain('Process ended (code 1, signal none).')
    expect(detail).toContain('SyntaxError: unexpected token')
  })

  test('a spawn failure keeps the reason it was given', () => {
    const { detail } = describeFailure({
      kind: 'spawn',
      platform: 'darwin',
      errorMessage: 'Failed to start the orchestrator with "bun": ENOENT.',
    })

    expect(detail).toContain('ENOENT')
  })

  test('a readiness timeout says so, and carries no exit code to confuse it with one', () => {
    const { message, detail } = describeFailure({ kind: 'timeout', platform: 'win32' })

    expect(message).toBe('The Freebuff orchestrator failed to start or stopped unexpectedly.')
    expect(detail).toContain('did not become ready in time')
  })
})

describe('a child that never said anything', () => {
  // The reported Fedora AppImage launch: the orchestrator child was spawned, wrote zero bytes to
  // both pipes, and never announced readiness. Everything the shell knows about it is in these
  // fields, because the child contributed nothing.
  const silent = (overrides: Record<string, unknown>) =>
    describeFailure({
      platform: 'linux',
      arch: 'x64',
      spawnTarget: { runtime: 'bun', entry: 'orchestrator.js', packaged: true },
      childOutput: { stdout: 0, stderr: 0 },
      stderrTail: '',
      ...overrides,
    } as never)

  test('a readiness timeout says what it started, how long it waited, and that nothing was printed', () => {
    // before this the whole dialog was one sentence, identical whether the child died in 20ms or
    // sat silent for the full 30 seconds — nothing in it was worth pasting into a bug report
    const { detail } = silent({ kind: 'timeout', waitedMs: 30_012 })

    expect(detail).toContain('orchestrator.js')
    expect(detail).toContain('30 seconds')
    expect(detail).toContain('did not become ready in time')
    expect(detail).toMatch(/printed nothing at all/)
  })

  test('a timeout after the ready line says it was listening, not that it never came up', () => {
    const { detail } = silent({
      kind: 'timeout',
      waitedMs: 90_000,
      readyLineSeen: true,
      childOutput: { stdout: 120, stderr: 0 },
    })

    expect(detail).toContain('It said it was listening')
    expect(detail).toContain('90 seconds')
    expect(detail).not.toContain('did not become ready in time')
  })

  test('an exit with no output carries its status AND the fact that there was no output', () => {
    const { detail } = silent({ kind: 'exit', code: 1, signal: null, waitedMs: 142 })

    expect(detail).toContain('Process ended (code 1, signal none).')
    expect(detail).toMatch(/printed nothing at all/)
    expect(detail).toContain('142ms')
    // and it is a real body, not a bare status line
    expect(detail.length).toBeGreaterThan(120)
  })

  test('an exit reported from the exit itself says why, so the missing output is not a mystery', () => {
    // the shell reports this when `close` never follows `exit` — stdio held open by a grandchild
    const { detail } = silent({ kind: 'exit', code: 1, signal: null, waitedMs: 3200, stdioStillOpen: true })

    expect(detail).toContain('still held open')
  })

  test('says nothing about output it has no count for: unknown is not "nothing"', () => {
    const { detail } = describeFailure({ kind: 'timeout', platform: 'linux', waitedMs: 30_000 })

    expect(detail).not.toMatch(/printed nothing/)
  })

  test('never claims silence of a child that did print, even when the tail is all it kept', () => {
    const { detail } = silent({
      kind: 'exit',
      code: 1,
      signal: null,
      waitedMs: 500,
      childOutput: { stdout: 0, stderr: 4096 },
      stderrTail: 'error: Invalid environment configuration\n',
    })

    expect(detail).not.toMatch(/printed nothing/)
    expect(detail).toContain('Invalid environment configuration')
  })

  test('keeps the runtime path out of the dialog: the log it offers already has the whole command', () => {
    const { detail } = silent({
      kind: 'timeout',
      waitedMs: 30_000,
      spawnTarget: { runtime: 'bun', entry: 'orchestrator.js', packaged: true },
    })

    expect(detail).not.toContain('/')
    expect(detail).toContain('"bun"')
  })

  test('no failure, however empty, produces an empty dialog', () => {
    // the belt-and-braces floor: a body with nothing in it is the bug this whole branch is for
    expect(describeFailure({ kind: 'exit', platform: 'linux' }).detail.trim()).not.toBe('')
  })
})

describe('a spawn that failed', () => {
  const failedSpawn = (code: string) =>
    describeFailure({
      kind: 'spawn',
      platform: 'linux',
      errorCode: code,
      errorMessage: `Failed to start the orchestrator with "/tmp/.mount_q/resources/bun/bun": spawn ${code}. The bundled Bun runtime could not be launched.`,
      spawnTarget: { runtime: 'bun', entry: 'orchestrator.js', packaged: true },
      // a spawn that failed ran nothing, so its silence is not a finding about it
      childOutput: { stdout: 0, stderr: 0 },
    } as never)

  test('surfaces as itself, with the errno it failed on', () => {
    const { detail } = failedSpawn('ENOENT')

    expect(detail).toContain('ENOENT')
    // and emphatically not as a slow start: a missing file is not something more waiting fixes
    expect(detail).not.toMatch(/ready in time|was given/)
  })

  test.each([
    ['ENOENT', /re-download/i],
    ['EACCES', /noexec|executable bit/],
    ['EPERM', /Security software|execution\s+policy/],
  ])('%s is translated into something the reader can act on', (code, expected) => {
    expect(failedSpawn(code).detail).toMatch(expected)
  })

  test('an errno we have no advice for still reports the error it was given', () => {
    const { detail } = failedSpawn('EMFILE')

    expect(detail).toContain('EMFILE')
    expect(detail.trim()).not.toBe('')
  })

  test('does not tell a spawn that never ran that it printed nothing', () => {
    expect(failedSpawn('ENOENT').detail).not.toMatch(/printed nothing|It lasted/)
  })
})

describe('the runtime itself crashing', () => {
  // the report a Windows user's orchestrator-stderr.log carried on 2026-09-08 (home renamed); Bun's
  // crash handler died before the bun.report link, so the panic line is all there is
  const BUN_CRASH = `============================================================
Bun v1.3.14 (0d9b296a) Windows x64
Windows v.win10_cu
CPU: sse42 avx avx2
Args: "C:\\Users\\owen\\AppData\\Local\\Programs\\@codebufffreebuff-desktop\\resources\\bun\\bun.exe" "C:\\Users\\owen\\AppData\\Local\\Programs\\@codebufffreebuff-desktop\\resources\\orchestrator\\orchestrator.js"
Elapsed: 1093ms | User: 1265ms | Sys: 93ms

panic(main thread): Internal assertion failure
oh no: Bun has crashed. This indicates a bug in Bun, not your code.

To send a redacted crash report to Bun's team,
please file a GitHub issue using the link below:

`
  const crashed = (overrides: Record<string, unknown> = {}) =>
    describeFailure({
      kind: 'exit',
      code: 3,
      signal: null,
      platform: 'win32',
      arch: 'x64',
      stderrTail: BUN_CRASH,
      ...overrides,
    } as never) as ReturnType<typeof describeFailure> & {
      compatibilityBuildUrl?: string
      bunCrash?: { panic: string }
    }

  test('says whose crash it is and quotes the line that identifies it', () => {
    const { message, detail, type } = crashed()
    expect(type).toBe('error')
    expect(message).toBe("Freebuff's runtime crashed")
    expect(detail).toContain('bug inside Bun')
    expect(detail).toContain('panic(main thread): Internal assertion failure')
    expect(detail).toContain('Bun v1.3.14 (0d9b296a) Windows x64')
  })

  test('keeps the user s path out of the dialog even though the log has it', () => {
    expect(crashed().detail).not.toContain('owen')
    expect(crashed().detail).not.toContain('Args:')
  })

  test('offers the compatibility build on Windows x64, where one exists', () => {
    const { detail, compatibilityBuildUrl } = crashed()
    expect(compatibilityBuildUrl).toBe(COMPATIBILITY_BUILD_URL)
    expect(detail).toContain(COMPATIBILITY_BUILD_URL)
  })

  test.each([
    ['the baseline build itself', { releaseFlavor: 'baseline' }],
    ['a standard install that already ran the bundled baseline binary', { runtimeFlavor: 'baseline' }],
    ['a standard install that carries the baseline binary (the shell tries it itself)', { baselineBundled: true }],
    ['Windows on ARM', { arch: 'arm64' }],
    ['macOS', { platform: 'darwin', code: 134 }],
  ])('does not offer it on %s, which has no other build to try', (_name, overrides) => {
    const { detail, compatibilityBuildUrl } = crashed(overrides)
    expect(compatibilityBuildUrl).toBeUndefined()
    expect(detail).not.toContain('compatibility build')
  })

  test('exposes the crash signature so the shell can report it', () => {
    expect(crashed().bunCrash?.panic).toBe('panic(main thread): Internal assertion failure')
  })

  test('a JavaScript failure that merely mentions Bun is not a runtime crash', () => {
    const { message } = describeFailure({
      kind: 'exit',
      code: 1,
      signal: null,
      platform: 'win32',
      stderrTail: 'error: Invalid environment configuration\nBun v1.3.14 (Windows x64)\n',
    })
    expect(message).toBe('The Freebuff orchestrator failed to start or stopped unexpectedly.')
  })

  test('a report whose panic line was lost is still the crash its bun.report link identifies', () => {
    // Bun's crash handler prints the link after the panic line, so the two are lost independently;
    // summarizeBunCrash keeps either, and this used to require the panic specifically.
    const { message, detail, bunCrash } = describeFailure({
      kind: 'exit',
      code: 3,
      signal: null,
      platform: 'win32',
      arch: 'x64',
      stderrTail: 'Bun v1.3.14 (0d9b296a) Windows x64\n\nhttps://bun.report/1.3.14/wr1abc\n',
    })

    expect(message).toBe("Freebuff's runtime crashed")
    expect(detail).toContain('https://bun.report/1.3.14/wr1abc')
    expect(bunCrash?.reportUrl).toBe('https://bun.report/1.3.14/wr1abc')
  })
})

describe('the runtime killed by the operating system, with nothing printed', () => {
  // The 2026-10 Windows x64 reports: the orchestrator says it is listening, then vanishes ~1s in
  // with 0xC0000005 and an empty crash report. Nothing in the log names the exception, so until
  // the status itself is read this reads as an ordinary failed launch and reports no telemetry.
  const ACCESS_VIOLATION = 0xc0000005
  const killed = (overrides: Record<string, unknown> = {}) =>
    describeFailure({
      kind: 'exit',
      code: ACCESS_VIOLATION,
      signal: null,
      platform: 'win32',
      arch: 'x64',
      stderrTail: '[orchestrator-ready] http://127.0.0.1:8787\n',
      ...overrides,
    } as never)

  test('names the exception instead of printing the exit status as a number', () => {
    const { message, detail, type } = killed()

    expect(type).toBe('error')
    expect(message).toBe("Freebuff's runtime was stopped by the system")
    expect(detail).toContain('STATUS_ACCESS_VIOLATION')
    expect(detail).toContain('0xC0000005')
    // the sentence this replaced, which told the reader nothing they could use
    expect(detail).not.toContain('Process ended (code 3221225477')
  })

  test('is reported, so the population behind it can be counted at all', () => {
    // `reportBunCrash` in main.cjs ships a row only when describeFailure returns a signature, and
    // the generic branch returns none — which is why a panic-less crash was invisible in Axiom.
    expect(killed().bunCrash?.panic).toBe('terminated by the operating system: STATUS_ACCESS_VIOLATION')
    expect(
      describeFailure({ kind: 'exit', code: 1, signal: null, platform: 'win32' }).bunCrash,
    ).toBeUndefined()
  })

  test('reads the signed form of the same status as the same crash', () => {
    expect(killed({ code: ACCESS_VIOLATION - 2 ** 32 }).detail).toContain('STATUS_ACCESS_VIOLATION')
  })

  test('an illegal instruction on the baseline runtime says the processor is too old, with no download', () => {
    const tooOld = killed({ code: 0xc000001d, runtimeFlavor: 'baseline' })
    expect(tooOld.message).toBe("This computer's processor is too old for Freebuff Desktop")
    expect(tooOld.detail).toContain('SSE4.2')
    expect(tooOld.compatibilityBuildUrl).toBeUndefined()
    expect(tooOld.bunCrash?.panic).toBe('terminated by the operating system: STATUS_ILLEGAL_INSTRUCTION')
    // on the standard runtime the same status still points at the baseline build, which may run
    expect(killed({ code: 0xc000001d }).compatibilityBuildUrl).toBe(COMPATIBILITY_BUILD_URL)
  })

  test('offers the compatibility build on Windows x64, and withholds it from the build that is already baseline', () => {
    expect(killed().compatibilityBuildUrl).toBe(COMPATIBILITY_BUILD_URL)
    // the user who reported this is already on the baseline runtime: pointing at it would point
    // at what just failed. They still get the exception named, and still get counted.
    const onBaseline = killed({ runtimeFlavor: 'baseline' })
    expect(onBaseline.compatibilityBuildUrl).toBeUndefined()
    expect(onBaseline.detail).toContain('STATUS_ACCESS_VIOLATION')
    expect(onBaseline.bunCrash?.panic).toContain('STATUS_ACCESS_VIOLATION')
  })

  test.each([
    ['STATUS_ACCESS_VIOLATION', 0xc0000005],
    ['STATUS_STACK_BUFFER_OVERRUN', 0xc0000409],
    ['STATUS_DLL_INIT_FAILED', 0xc0000142],
    // the loader failing, not the program: the commonest unnamed status in the first day of these
    // reports, and the one that sent ten launches to "an unhandled exception"
    ['STATUS_ENTRYPOINT_NOT_FOUND', 0xc0000139],
  ])('still reads a real status as the crash it is: %s', (name, code) => {
    for (const reading of [code, code - 2 ** 32]) {
      const { message, detail, bunCrash } = killed({ code: reading })
      expect(message).toBe("Freebuff's runtime was stopped by the system")
      expect(detail).toContain(name)
      expect(bunCrash?.panic).toBe(`terminated by the operating system: ${name}`)
    }
  })

  test('an unnamed exception keeps its status but never borrows another crash s signature', () => {
    const { detail, bunCrash } = killed({ code: 0xc0000008 })

    expect(detail).toContain('0xC0000008')
    // crashFingerprint() rewrites every 0x… to 0x#, so a signature carrying the status would make
    // every unlike exception one crash. The row keeps the exit code in its own field instead.
    expect(bunCrash?.panic).not.toContain('0x')
  })

  test.each([
    ['Ctrl-C, which ends the orchestrator this way every day in development', { code: 0xc000013a }],
    ['the profile being busy', { code: PROFILE_BUSY_EXIT }],
    ['an ordinary non-zero exit', { code: 1 }],
    ['a readiness timeout', { kind: 'timeout', code: undefined }],
    ['shutdown by signal', { code: undefined, signal: 'SIGTERM' }],
  ])('is not what happened on %s', (_name, overrides) => {
    expect(killed(overrides).message).not.toContain('stopped by the system')
  })

  test('counts a hardware fault on the Unix platforms too, where no second build exists', () => {
    const { message, detail, compatibilityBuildUrl, bunCrash } = killed({
      platform: 'darwin',
      code: undefined,
      signal: 'SIGSEGV',
    })

    expect(message).toBe("Freebuff's runtime was stopped by the system")
    expect(detail).toContain('SIGSEGV')
    expect(bunCrash?.panic).toBe('terminated by the operating system: SIGSEGV')
    expect(compatibilityBuildUrl).toBeUndefined()
  })
})

describe('the runtime terminated from outside, which is not a crash', () => {
  // Four Windows x64 installs reported this in the first day the OS-stopped class existed, all
  // after readiness: exit code -1, which is what TerminateProcess leaves when a .NET caller
  // (PowerShell's Stop-Process, an antivirus agent) ends a process. Read as an unsigned NTSTATUS
  // it is 0xFFFFFFFF, which is no status at all — and every one of those launches was told its
  // runtime had died of "an unhandled exception", with another build of Bun offered as the cure.
  const terminated = (overrides: Record<string, unknown> = {}) =>
    describeFailure({
      kind: 'runtime',
      code: -1,
      signal: null,
      platform: 'win32',
      arch: 'x64',
      stderrTail: '[orchestrator-ready] http://127.0.0.1:8787\n',
      ...overrides,
    } as never)

  test.each([
    ['as Node reports it', -1],
    ['read unsigned, the way the status band sees it', 0xffffffff],
  ])('is never named a crash or an exception (%s)', (_name, code) => {
    const { message, detail, bunCrash } = terminated({ code })

    expect(message).toBe("Freebuff's runtime was stopped by something on this computer")
    expect(message).not.toMatch(/crash|exception/i)
    expect(detail).toMatch(/did not crash/i)
    expect(detail).not.toMatch(/exception/i)
    expect(bunCrash?.panic).not.toMatch(/exception/i)
  })

  test('counts under its own signature, so a kill never inflates a crash', () => {
    // crashFingerprint() groups rows by this text, and the signature is also what makes the row
    // ship at all: sharing the exception wording made a terminated process indistinguishable from
    // an access violation, and dropping the signature would stop counting kills altogether.
    expect(terminated().bunCrash?.panic).toBe('runtime killed (exit -1)')
    expect(terminated().bunCrash?.panic).not.toMatch(/terminated by the operating system/)
  })

  test('never offers the compatibility build: a different runtime gets killed the same way', () => {
    expect(terminated().compatibilityBuildUrl).toBeUndefined()
    expect(terminated().detail).not.toContain(COMPATIBILITY_BUILD_URL)
  })

  test('points at what kills processes, in the platform s own words', () => {
    expect(terminated().detail).toContain('Task Manager')
    expect(terminated({ platform: 'darwin' }).detail).toContain('Activity Monitor')
    expect(terminated().detail).toMatch(/security software/i)
  })

  test('and neither heading claims a failure the runtime did not have', () => {
    expect(terminated().title).not.toMatch(/failed/i)
    expect(terminated().type).not.toBe('error')
  })

  test('nor is any other exit code above the status band read as a status', () => {
    // 0xC0000000-0xCFFFFFFF is the Microsoft-defined error band; the customer and reserved bits
    // above it are never set by a Windows status, so a value there is an ordinary exit code.
    for (const code of [-2, 0xd0000005, 0xf0000005]) {
      expect(describeFailure({ kind: 'exit', code, platform: 'win32' }).message).toBe(
        'The Freebuff orchestrator failed to start or stopped unexpectedly.',
      )
    }
  })
})
