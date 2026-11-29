import { describe, expect, test } from 'bun:test'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const require_ = createRequire(import.meta.url)
const runtime = require_('./bun-runtime.cjs') as {
  bunRuntimeCandidates: (
    resources: string,
    platform: string,
    exists: (p: string) => boolean,
  ) => { standard: string | null; baseline: string | null }
  installerFlavor: (c: {
    standard: string | null
    baseline: string | null
  }) => string
  probeBunRuns: (exe: string, exec: (...args: any[]) => string) => boolean
  binaryIdentity: (
    exe: string,
    stat: (p: string) => { size: number; mtimeMs: number },
  ) => string | null
  bunLaunchArgs: (entry: string, bunOptions?: string[]) => string[]
  startWithRetries: (opts: {
    start: () => Promise<unknown>
    switchToBaseline: (failure: { kind: string }) => boolean
    forgetBaseline: () => void
    log: (line: string) => void
    sleep?: (ms: number) => Promise<void>
  }) => Promise<unknown>
  waitForInstall: (opts: {
    entry: string
    finished: string
    exists: (p: string) => boolean
    log: (line: string) => void
    sleep?: (ms: number) => Promise<void>
    now?: () => number
    timeoutMs?: number
    pollMs?: number
  }) => Promise<number>
  createRuntimeMemory: (opts: { file: string; fs: any }) => {
    read: (id: string) => string | null
    write: (id: string, v: string) => void
    forget: () => void
  }
  chooseBunRuntime: (input: {
    candidates: { standard: string | null; baseline: string | null }
    probe: (exe: string) => boolean
    memory?: {
      read: (id: string) => string | null
      write: (id: string, v: string) => void
    }
    identity?: string | null
  }) => {
    bun: string
    runtimeFlavor: string
    installerFlavor: string
    reason: string
  }
}

const resources = join('app', 'resources')
const standard = join(resources, 'bun', 'bun.exe')
const baseline = join(resources, 'bun', 'bun-baseline.exe')
const both = { standard, baseline }

function memoryStub() {
  let saved: string | null = null
  const fs = {
    readFileSync: () => {
      if (saved === null) throw new Error('ENOENT')
      return saved
    },
    writeFileSync: (_p: string, data: string) => {
      saved = data
    },
    rmSync: () => {
      saved = null
    },
  }
  return {
    memory: runtime.createRuntimeMemory({ file: 'bun-runtime.json', fs }),
    saved: () => saved,
  }
}

describe('what is on disk', () => {
  test('the standard Windows package carries both binaries', () => {
    expect(
      runtime.bunRuntimeCandidates(resources, 'win32', () => true),
    ).toEqual(both)
  })

  test('the baseline package and the unix packages carry one', () => {
    const only = (name: string) => (p: string) => p.endsWith(name)
    expect(
      runtime.bunRuntimeCandidates(
        resources,
        'win32',
        only('bun-baseline.exe'),
      ),
    ).toEqual({
      standard: null,
      baseline,
    })
    expect(
      runtime.bunRuntimeCandidates(
        resources,
        'darwin',
        only(`${join('bun', 'bun')}`),
      ),
    ).toEqual({
      standard: join(resources, 'bun', 'bun'),
      baseline: null,
    })
  })

  test('the installer flavor follows the package, not the binary chosen', () => {
    expect(runtime.installerFlavor(both)).toBe('standard')
    expect(runtime.installerFlavor({ standard: null, baseline })).toBe(
      'baseline',
    )
    expect(runtime.installerFlavor({ standard, baseline: null })).toBe(
      'standard',
    )
  })
})

describe('choosing', () => {
  test('one binary is chosen without a probe', () => {
    const probe = () => {
      throw new Error('must not probe')
    }
    expect(
      runtime.chooseBunRuntime({
        candidates: { standard, baseline: null },
        probe,
      }),
    ).toMatchObject({
      bun: standard,
      runtimeFlavor: 'standard',
      installerFlavor: 'standard',
    })
    expect(
      runtime.chooseBunRuntime({
        candidates: { standard: null, baseline },
        probe,
      }),
    ).toMatchObject({
      bun: baseline,
      runtimeFlavor: 'baseline',
      installerFlavor: 'baseline',
    })
  })

  test('with both, a standard binary that runs is the one used', () => {
    const { memory, saved } = memoryStub()
    const probed: string[] = []
    const choice = runtime.chooseBunRuntime({
      candidates: both,
      probe: (exe) => {
        probed.push(exe)
        return true
      },
      memory,
      identity: 'id-1',
    })
    expect(choice).toMatchObject({
      bun: standard,
      runtimeFlavor: 'standard',
      installerFlavor: 'standard',
    })
    expect(probed).toEqual([standard])
    // nothing to remember: a machine that runs the standard binary is asked again only because
    // the probe is cheap, and remembering "standard" would outlive a CPU swap
    expect(saved()).toBeNull()
  })

  test('with both, a standard binary that cannot run here picks the baseline and remembers it', () => {
    const { memory, saved } = memoryStub()
    const choice = runtime.chooseBunRuntime({
      candidates: both,
      probe: () => false,
      memory,
      identity: 'id-1',
    })
    expect(choice).toMatchObject({
      bun: baseline,
      runtimeFlavor: 'baseline',
      installerFlavor: 'standard',
    })
    expect(JSON.parse(saved()!)).toMatchObject({
      identity: 'id-1',
      verdict: 'baseline',
    })
  })

  test('a remembered verdict skips the probe for the same binary, and not for a replaced one', () => {
    const { memory } = memoryStub()
    memory.write('id-1', 'baseline')
    let probes = 0
    const probe = () => {
      probes++
      return true
    }
    expect(
      runtime.chooseBunRuntime({
        candidates: both,
        probe,
        memory,
        identity: 'id-1',
      }).bun,
    ).toBe(baseline)
    expect(probes).toBe(0)
    // an update replaced bun.exe: the new binary gets its own probe
    expect(
      runtime.chooseBunRuntime({
        candidates: both,
        probe,
        memory,
        identity: 'id-2',
      }).bun,
    ).toBe(standard)
    expect(probes).toBe(1)
  })

  test('forgetting the verdict re-probes', () => {
    const { memory } = memoryStub()
    memory.write('id-1', 'baseline')
    memory.forget()
    expect(
      runtime.chooseBunRuntime({
        candidates: both,
        probe: () => true,
        memory,
        identity: 'id-1',
      }).bun,
    ).toBe(standard)
  })
})

describe('the probe', () => {
  test('a binary that prints a version runs here', () => {
    expect(runtime.probeBunRuns(standard, () => '1.4.2\n')).toBe(true)
  })

  test.each([
    [
      'dies with an illegal instruction',
      () => {
        const error = new Error('spawn failed') as Error & { status: number }
        error.status = 0xc000001d
        throw error
      },
    ],
    [
      'times out',
      () => {
        throw Object.assign(new Error('ETIMEDOUT'), { code: 'ETIMEDOUT' })
      },
    ],
    ['prints garbage', () => 'panic: Illegal instruction'],
  ])('a binary that %s does not', (_name, exec) => {
    expect(runtime.probeBunRuns(standard, exec as never)).toBe(false)
  })

  test('identity is the binary s size and mtime, so an update is a new question', () => {
    const stat = () => ({ size: 123, mtimeMs: 1700000000123.9 })
    expect(runtime.binaryIdentity(standard, stat)).toBe('123:1700000000123')
    expect(
      runtime.binaryIdentity(standard, () => {
        throw new Error('ENOENT')
      }),
    ).toBeNull()
  })
})

describe('retrying on the baseline after a startup crash', () => {
  const bothBundled = {
    baselineBundled: true,
    runtimeFlavor: 'standard' as const,
  }
  const panic = {
    kind: 'exit',
    code: 3,
    stderrTail:
      'Bun v1.4.2 (abc) Windows x64\npanic(main thread): Internal assertion failure\n',
  }

  test('a Bun crash report on the standard binary, with the baseline bundled, retries', () => {
    expect(runtime.retryOnBaseline(panic, bothBundled)).toBe(true)
  })

  test('an illegal-instruction exit leaves no report and still retries', () => {
    expect(
      runtime.retryOnBaseline({ kind: 'exit', code: 0xc000001d }, bothBundled),
    ).toBe(true)
    expect(
      runtime.retryOnBaseline(
        { kind: 'exit', code: 0xc000001d - 2 ** 32 },
        bothBundled,
      ),
    ).toBe(true)
  })

  test.each([
    [
      'the baseline binary already ran',
      panic,
      { baselineBundled: true, runtimeFlavor: 'baseline' },
    ],
    [
      'no baseline is bundled',
      panic,
      { baselineBundled: false, runtimeFlavor: 'standard' },
    ],
    ['nothing was chosen yet', panic, null],
    [
      'the startup only timed out',
      { kind: 'timeout', stderrTail: panic.stderrTail },
      bothBundled,
    ],
    ['the profile was busy', { kind: 'exit', code: 75 }, bothBundled],
    [
      'the app exited on its own',
      { kind: 'exit', code: 1, stderrTail: 'Error: bad config' },
      bothBundled,
    ],
  ])('does not retry when %s', (_name, failure, choice) => {
    expect(runtime.retryOnBaseline(failure as never, choice as never)).toBe(
      false,
    )
  })
})

describe('starting it', () => {
  // Bun ignores a flag it does not know, or one placed after the script, without a word.
  test('--use-system-ca comes first, ahead of any other option and the entry script', () => {
    expect(runtime.bunLaunchArgs('orchestrator.js')).toEqual([
      '--use-system-ca',
      'orchestrator.js',
    ])
    expect(runtime.bunLaunchArgs('main.ts', ['--watch'])).toEqual([
      '--use-system-ca',
      '--watch',
      'main.ts',
    ])
  })
})

describe('starting it, with retries', () => {
  const failed = (kind: string, errorCode?: string) =>
    Object.assign(new Error(kind), { orchestratorFailure: { kind, errorCode } })
  const timeout = () => failed('timeout')
  const missed = () => failed('spawn', 'ENOENT')
  // a crash of the standard runtime, which switchToBaseline below accepts
  const crash = () => failed('exit')

  /** Starts with one outcome per attempt: an Error is thrown, anything else is the port. */
  async function run(outcomes: unknown[]) {
    let starts = 0
    let forgot = false
    let error: unknown
    const waits: number[] = []
    const lines: string[] = []
    const port = await runtime
      .startWithRetries({
        start: async () => {
          const outcome = outcomes[starts++]
          if (outcome instanceof Error) throw outcome
          return outcome
        },
        switchToBaseline: (failure) => failure.kind === 'exit',
        forgetBaseline: () => {
          forgot = true
        },
        log: (line) => lines.push(line),
        sleep: async (ms) => {
          waits.push(ms)
        },
      })
      .catch((e) => {
        error = e
      })
    return { port, error, starts, waits, lines, forgot }
  }

  // a launch whose hot bundle crashed it dropped the bundle; the next attempt runs the shipped one
  const bundleCrash = () =>
    Object.assign(new Error('exit'), { orchestratorFailure: { kind: 'exit', bundleDropped: true } })

  test('an attempt that dropped its hot bundle is retried once on the shipped orchestrator', async () => {
    const recovered = await run([bundleCrash(), 4242])
    expect(recovered).toMatchObject({ port: 4242, starts: 2, forgot: false })
    // before the baseline: the crash was the bundle's, not the runtime's
    expect(recovered.lines).toEqual(['start attempt 1 failed (exit); retrying on the shipped orchestrator'])
    // once: a second dropped bundle cannot happen, and a crash of the shipped one goes to the baseline
    expect(await run([bundleCrash(), crash(), 4242])).toMatchObject({ port: 4242, starts: 3 })
    expect(await run([bundleCrash(), bundleCrash(), crash()])).toMatchObject({ starts: 3 })
  })

  test('every attempt is judged by the same rules, a retry included', async () => {
    // a missed spawn whose retry times out still gets the timeout retry
    const missedThenTimedOut = await run([missed(), timeout(), 4242])
    expect(missedThenTimedOut).toMatchObject({
      port: 4242,
      starts: 3,
      waits: [2_000],
    })
    expect(missedThenTimedOut.lines).toEqual([
      'start attempt 1 failed (ENOENT); trying again in 2 s',
      'start attempt 2 failed (timeout); retrying once with a clean process',
    ])
    // a baseline retry that misses its spawn still gets the ENOENT retries, and keeps the baseline
    expect(await run([crash(), missed(), missed(), 4242])).toMatchObject({
      port: 4242,
      waits: [2_000, 6_000],
      forgot: false,
    })
  })

  test('each rule is spent once, then the last failure is thrown', async () => {
    const cases: [unknown[], object][] = [
      [[timeout(), timeout()], { starts: 2 }],
      // giving up forgets a baseline switch that did not help
      [[crash(), crash()], { forgot: true }],
      [
        [missed(), missed(), missed(), missed()],
        { waits: [2_000, 6_000, 12_000] },
      ],
      [[failed('cleanup')], { starts: 1, waits: [] }],
    ]
    for (const [outcomes, expected] of cases) {
      const result = await run(outcomes)
      expect(result).toMatchObject(expected)
      expect(result.error).toBe(outcomes.at(-1))
    }
  })
})

describe('waiting for an update that is still installing', () => {
  const entry = join(resources, 'orchestrator', 'orchestrator.js')
  const finished = join('app', 'Uninstall Freebuff.exe')

  /** `present(file, now)` says what is on disk at that moment; sleeping advances the clock. */
  async function wait(present: (file: string, now: number) => boolean) {
    let now = 0
    const checked: string[] = []
    const lines: string[] = []
    const waited = await runtime.waitForInstall({
      entry,
      finished,
      exists: (file) => {
        checked.push(file)
        return present(file, now)
      },
      log: (line) => lines.push(line),
      sleep: async (ms) => {
        now += ms
      },
      now: () => now,
    })
    return { waited, checked, lines }
  }

  test('a complete install starts at once, having checked only the orchestrator', async () => {
    expect(await wait(() => true)).toEqual({
      waited: 0,
      checked: [entry],
      lines: [],
    })
  })

  test('a launch mid-install waits for the orchestrator and then for the installer to finish', async () => {
    // the orchestrator lands at 40 s, the uninstaller (the installer's last file) at 43 s
    const result = await wait((file, now) =>
      file === entry ? now >= 40_000 : now >= 43_000,
    )
    expect(result.waited).toBe(43_000)
    expect(result.lines).toEqual([
      'orchestrator.js is not installed yet; waiting for an update to finish installing',
      'the update finished installing after 43 s',
    ])
  })

  test('an install that never finishes is given five minutes, then the launch goes ahead', async () => {
    const result = await wait((file) => file === finished)
    expect(result.waited).toBe(300_000)
    expect(result.lines.at(-1)).toBe(
      'no finished install after 300 s; starting anyway',
    )
  })
})
