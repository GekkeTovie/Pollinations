import { afterEach, expect, test } from 'bun:test'
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  existsSync,
  readdirSync,
  rmSync,
} from 'node:fs'
import * as fs from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import {
  extractDesktopInstallerCode,
  parseDesktopAcquisitionReceipt,
} from '@codebuff/common/util/desktop-acquisition-receipt'

const require_ = createRequire(import.meta.url)
const {
  acquisitionFile,
  codeFromFilename,
  createDesktopAcquisition,
  installerReceiptFile,
  parseReceipt,
  receiptFromFilename,
} = require_('./desktop-acquisition.cjs')
const { realStatePath } = require_('./desktop-profile.cjs')
const ACQUISITION = '5b6e7cae-dae8-4ea0-95cb-bc6c38efdd33'
const EVENT = '209ca34b-5cb1-4ae1-a366-571dbf499f82'
const AT = '2026-10-18T22:00:00.000Z'
const token = (platform = 'mac-arm64') =>
  `v1.${ACQUISITION}.${Math.floor(Date.parse(AT) / 1000).toString(36)}.${platform}.${'a'.repeat(43)}`
const cleanup: Array<() => void> = []
afterEach(() => {
  for (const dispose of cleanup.splice(0).reverse()) dispose()
})

function harness({
  platform = 'darwin',
  receipt = token(),
  hasState = false,
  isPackaged = true,
  customProfile = false,
} = {}) {
  const home = mkdtempSync(join(tmpdir(), 'freebuff-receipt-'))
  cleanup.push(() => rmSync(home, { recursive: true, force: true }))
  const statePath = customProfile
    ? join(home, 'scratch', 'state.json')
    : realStatePath(home)
  const env = {
    LOCALAPPDATA: join(home, 'local-app-data'),
    APPIMAGE: `/downloads/Freebuff--fb_${receipt}.AppImage`,
  }
  const source = installerReceiptFile({ platform, env, home })
  // Linux AppImage receipt is taken from its launch artifact, never this machine's /var/lib.
  if (platform !== 'linux') {
    mkdirSync(dirname(source), { recursive: true })
    writeFileSync(source, receipt)
  }
  if (hasState) {
    mkdirSync(dirname(statePath), { recursive: true })
    writeFileSync(statePath, '{"analyticsId":"existing-install"}')
  }
  const requests: Array<{
    url: string
    init: RequestInit
    body: Record<string, unknown>
  }> = []
  let respond: () => Promise<Response> = async () =>
    new Response('', { status: 503 })
  const make = (overrides: Record<string, unknown> = {}) => {
    const acquisition = createDesktopAcquisition({
      isPackaged,
      statePath,
      platform,
      env,
      home,
      now: () => new Date(AT),
      uuid: () => EVENT,
      fetchImpl: async (url: string, init: RequestInit) => {
        requests.push({ url, init, body: JSON.parse(String(init.body)) })
        return respond()
      },
      ...overrides,
    })
    cleanup.push(() => acquisition.dispose())
    return acquisition
  }
  return {
    home,
    statePath,
    env,
    source,
    requests,
    make,
    respond: (next: () => Promise<Response>) => {
      respond = next
    },
    file: acquisitionFile(statePath),
    record: () => JSON.parse(readFileSync(acquisitionFile(statePath), 'utf8')),
  }
}

test('the packaged shell parser matches shared syntax for every release platform', () => {
  for (const platform of [
    'mac-arm64',
    'mac-intel',
    'windows',
    'windows-arm64',
    'windows-baseline',
    'linux',
    'linux-arm64',
    'linux-appimage',
    'linux-arm64-appimage',
  ]) {
    expect(parseReceipt(token(platform))).toEqual(
      parseDesktopAcquisitionReceipt(token(platform)),
    )
  }
  for (const invalid of [
    '',
    token().replace('v1.', 'v2.'),
    token('unknown'),
    token().slice(0, -1),
    token().replace(ACQUISITION, '../path'),
  ]) {
    expect(parseReceipt(invalid)).toBeNull()
    expect(parseDesktopAcquisitionReceipt(invalid)).toBeNull()
  }
  expect(
    receiptFromFilename(
      `/downloads/Freebuff--fb_${token('linux-appimage')}.AppImage`,
    ),
  ).toEqual(parseReceipt(token('linux-appimage')))
  expect(receiptFromFilename('/downloads/Freebuff.AppImage')).toBeNull()
})

test.each([
  ['darwin', 'mac-arm64'],
  ['win32', 'windows'],
  ['linux', 'linux-appimage'],
])(
  '%s persists attribution before the request and never creates the Desktop state file',
  async (platform, receiptPlatform) => {
    const h = harness({ platform, receipt: token(receiptPlatform) })
    const acquisition = h.make()
    acquisition.started()
    expect(existsSync(h.statePath)).toBe(false)
    expect(h.record()).toEqual({
      version: 1,
      receipt: token(receiptPlatform),
      event_id: EVENT,
      launched_at: AT,
      acknowledged: false,
    })
    await acquisition.flush()
    expect(h.requests).toHaveLength(1)
    expect(h.requests[0]!.url).toBe(
      'https://freebuff.com/api/desktop/acquisition/launch',
    )
    expect(h.requests[0]!.body).toEqual({
      receipt: token(receiptPlatform),
      event_id: EVENT,
      launched_at: AT,
    })
    expect(h.requests[0]!.init.headers).toEqual({
      'content-type': 'application/json',
    })
    expect(h.requests[0]!.init.credentials).toBe('omit')
    expect(h.requests[0]!.init.signal).toBeInstanceOf(AbortSignal)
  },
)

test('a failed/offline report survives restart and is acknowledged only after success', async () => {
  const h = harness()
  const first = h.make()
  first.started()
  await first.flush()
  first.dispose()
  expect(h.record().acknowledged).toBe(false)
  // The orchestrator created its profile after the shell queued the launch.
  writeFileSync(h.statePath, '{"analyticsId":"anon-install"}')
  h.respond(async () => new Response('', { status: 200 }))
  const restart = h.make({
    now: () => new Date('2026-10-20T00:00:00Z'),
    uuid: () => '66ee18e4-4764-4427-bbee-589b0c4539db',
  })
  restart.started()
  await restart.flush()
  expect(h.requests[1]!.body).toEqual(h.requests[0]!.body)
  expect(h.record()).toMatchObject({
    event_id: EVENT,
    launched_at: AT,
    acknowledged: true,
  })
  restart.dispose()
  const again = h.make()
  again.started()
  await again.flush()
  expect(h.requests).toHaveLength(2)
})

test('an established profile, a source build, and a packaged scratch profile cannot adopt a receipt', async () => {
  for (const options of [
    { hasState: true },
    { isPackaged: false },
    { customProfile: true },
  ]) {
    const h = harness(options)
    const acquisition = h.make()
    acquisition.started()
    await acquisition.flush()
    expect(h.requests).toEqual([])
    expect(existsSync(h.file)).toBe(false)
  }
})

test('a later installer never replaces an established receipt and a corrupt receipt is preserved', async () => {
  const h = harness()
  const original = {
    version: 1,
    receipt: token(),
    event_id: EVENT,
    launched_at: AT,
    acknowledged: true,
  }
  mkdirSync(dirname(h.file), { recursive: true })
  writeFileSync(h.file, JSON.stringify(original))
  writeFileSync(
    h.source,
    token().replace(ACQUISITION, 'b1951f82-974f-4c11-a13a-606e16bd2432'),
  )
  const established = h.make()
  established.started()
  await established.flush()
  expect(h.record()).toEqual(original)
  expect(h.requests).toEqual([])
  writeFileSync(h.file, '{broken')
  const corrupt = h.make()
  corrupt.started()
  await corrupt.flush()
  expect(readFileSync(h.file, 'utf8')).toBe('{broken')
  expect(h.requests).toEqual([])
})

test('platform mismatch and malformed/oversized installer files do not mint a receipt', async () => {
  for (const receipt of [
    token('windows'),
    'arbitrary-user-id',
    'a'.repeat(4_097),
  ]) {
    const h = harness({ receipt })
    const acquisition = h.make()
    acquisition.started()
    await acquisition.flush()
    expect(existsSync(h.file)).toBe(false)
    expect(h.requests).toEqual([])
  }
})

test('an AppImage uses only its own receipt and never falls back to a leftover Debian install', async () => {
  const staleDebReceipt = token('linux').replace(
    ACQUISITION,
    '264f4795-73b3-4602-a868-28adff1347cc',
  )
  for (const personalized of [true, false]) {
    const h = harness({ platform: 'linux', receipt: token('linux-appimage') })
    let debReads = 0
    const acquisition = h.make({
      env: {
        ...h.env,
        APPIMAGE: personalized
          ? h.env.APPIMAGE
          : '/downloads/Freebuff.AppImage',
      },
      fsImpl: {
        ...fs,
        statSync: (file: string) => {
          if (file === '/var/lib/freebuff/install-receipt.txt') {
            debReads++
            return { size: staleDebReceipt.length }
          }
          return fs.statSync(file)
        },
        readFileSync: (file: string, encoding: BufferEncoding) => {
          if (file === '/var/lib/freebuff/install-receipt.txt') {
            debReads++
            return staleDebReceipt
          }
          return fs.readFileSync(file, encoding)
        },
      },
    })
    acquisition.started()
    await acquisition.flush()
    expect(debReads).toBe(0)
    if (personalized) {
      expect(h.record().receipt).toBe(token('linux-appimage'))
      expect(h.requests).toHaveLength(1)
    } else {
      expect(existsSync(h.file)).toBe(false)
      expect(h.requests).toEqual([])
    }
  }
})

test('a receipt write failure does not stop startup or claim delivery', async () => {
  const h = harness()
  const acquisition = h.make({
    fsImpl: {
      ...fs,
      openSync: () => {
        throw new Error('disk full')
      },
    },
  })
  expect(() => acquisition.started()).not.toThrow()
  await acquisition.flush()
  expect(h.requests).toEqual([])
})

test('a failure before exclusive publication leaves no partial receipt and cleans the temporary file', async () => {
  const h = harness()
  let synced = false
  const acquisition = h.make({
    fsImpl: {
      ...fs,
      fsyncSync: (fd: number) => {
        fs.fsyncSync(fd)
        synced = true
      },
      linkSync: (source: string, destination: string) => {
        expect(synced).toBe(true)
        expect(JSON.parse(readFileSync(source, 'utf8'))).toMatchObject({
          event_id: EVENT,
          receipt: token(),
        })
        expect(existsSync(destination)).toBe(false)
        throw new Error('power loss before publication')
      },
    },
  })
  acquisition.started()
  await acquisition.flush()
  expect(existsSync(h.file)).toBe(false)
  expect(readdirSync(dirname(h.file))).toEqual([])
  expect(h.requests).toEqual([])
  const retried = h.make()
  retried.started()
  await retried.flush()
  expect(h.record()).toMatchObject({
    event_id: EVENT,
    receipt: token(),
    acknowledged: false,
  })
  expect(h.requests).toHaveLength(1)
})

test('a partial temp write never becomes the permanent receipt', async () => {
  const h = harness()
  const acquisition = h.make({
    fsImpl: {
      ...fs,
      writeFileSync: (target: number, data: string) => {
        fs.writeFileSync(target, data.slice(0, 10))
        throw new Error('disk full midway through write')
      },
    },
  })
  acquisition.started()
  await acquisition.flush()
  expect(existsSync(h.file)).toBe(false)
  expect(readdirSync(dirname(h.file))).toEqual([])
  expect(h.requests).toEqual([])
})

test('exclusive publication preserves a competing receipt claim and removes its losing temp file', async () => {
  const h = harness()
  const winner = {
    version: 1,
    receipt: token(),
    event_id: '264f4795-73b3-4602-a868-28adff1347cc',
    launched_at: AT,
    acknowledged: true,
  }
  const acquisition = h.make({
    fsImpl: {
      ...fs,
      linkSync: (source: string, destination: string) => {
        writeFileSync(destination, JSON.stringify(winner), { flag: 'wx' })
        fs.linkSync(source, destination)
      },
    },
  })
  acquisition.started()
  await acquisition.flush()
  expect(h.record()).toEqual(winner)
  expect(readdirSync(dirname(h.file))).toEqual(['desktop-acquisition.json'])
  expect(h.requests).toEqual([])
})

test('a hanging request neither blocks startup nor causes concurrent retry requests', async () => {
  const h = harness()
  let finish!: (response: Response) => void
  h.respond(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  const acquisition = h.make()
  acquisition.started()
  acquisition.started()
  const drained = acquisition.flush()
  await Promise.resolve()
  expect(h.requests).toHaveLength(1)
  expect(h.record().acknowledged).toBe(false)
  finish(new Response('', { status: 200 }))
  await drained
  expect(h.record().acknowledged).toBe(true)
})

test('the AppImage short-code name parses like the shared one', () => {
  for (const name of [
    'Freebuff-k7m2qx.AppImage',
    '/home/a/Downloads/Freebuff-k7m2qx (2).AppImage',
  ]) {
    expect(codeFromFilename(name)).toBe('k7m2qx')
    expect(extractDesktopInstallerCode(name)).toBe('k7m2qx')
  }
  for (const name of [
    'Freebuff-k7m2q1.AppImage',
    'Freebuff-K7M2QX.AppImage',
    'Freebuff-k7m2qx copy.AppImage',
    'Freebuff-1.2.3-linux-x86_64.AppImage',
  ])
    expect(codeFromFilename(name)).toBeNull()
})

test.each([
  ['darwin', 'mac-arm64'],
  ['win32', 'windows'],
  ['linux', 'linux-appimage'],
])(
  '%s trades a short installer code for its receipt on the first report',
  async (platform, receiptPlatform) => {
    const h = harness({ platform, receipt: 'k7m2qx\n' })
    h.env.APPIMAGE = '/downloads/Freebuff-k7m2qx (1).AppImage'
    // Capture fails but the receipt still comes back: it is kept, and the retry sends it.
    h.respond(async () =>
      Response.json(
        { accepted: false, receipt: token(receiptPlatform) },
        { status: 503 },
      ),
    )
    const acquisition = h.make()
    acquisition.started()
    expect(h.record()).toEqual({
      version: 1,
      code: 'k7m2qx',
      event_id: EVENT,
      launched_at: AT,
      acknowledged: false,
    })
    await acquisition.ready(1_000)
    expect(h.requests[0]!.body).toEqual({
      code: 'k7m2qx',
      event_id: EVENT,
      launched_at: AT,
    })
    expect(h.record()).toEqual({
      version: 1,
      receipt: token(receiptPlatform),
      event_id: EVENT,
      launched_at: AT,
      acknowledged: false,
    })
    h.respond(async () => Response.json({ accepted: true }))
    await acquisition.flush()
    expect(h.requests[1]!.body).toEqual({
      receipt: token(receiptPlatform),
      event_id: EVENT,
      launched_at: AT,
    })
    expect(h.record().acknowledged).toBe(true)
    // Resolved: nothing left to wait for.
    await acquisition.ready(1_000)
    expect(h.requests).toHaveLength(2)
  },
)

test("a code's receipt for another platform is not adopted, and an unknown code stops retrying", async () => {
  const h = harness({ receipt: 'k7m2qx' })
  h.respond(async () =>
    Response.json({ accepted: true, receipt: token('windows') }),
  )
  const acquisition = h.make()
  acquisition.started()
  await acquisition.flush()
  expect(h.record()).toMatchObject({ code: 'k7m2qx', acknowledged: false })
  expect(h.record().receipt).toBeUndefined()

  h.respond(async () => Response.json({ accepted: false }, { status: 400 }))
  await acquisition.flush()
  acquisition.dispose()
  // A restart reads the pending code record back and tries it once more.
  const restart = h.make()
  restart.started()
  await restart.flush()
  expect(h.requests.map((request) => request.body.code)).toEqual([
    'k7m2qx',
    'k7m2qx',
    'k7m2qx',
  ])
})

test('ready() is bounded when the code cannot be resolved', async () => {
  const h = harness({ receipt: 'k7m2qx' })
  h.respond(() => new Promise<Response>(() => {}))
  const acquisition = h.make()
  acquisition.started()
  const started = Date.now()
  await acquisition.ready(50)
  expect(Date.now() - started).toBeLessThan(1_000)
  expect(h.record().code).toBe('k7m2qx')
})
