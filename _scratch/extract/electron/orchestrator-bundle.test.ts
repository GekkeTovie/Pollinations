import { afterEach, expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import * as fs from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { entryFilter } from './orchestrator-loader.mjs'

type Result = { ok: boolean; reason?: string }
const bundles = require('./orchestrator-bundle.cjs') as {
  ORCHESTRATOR_SHELL_ABI: number
  verifyManifest: (o: object) => Result
  readVerifiedBundle: (o: object) => Result & { uiFiles?: Map<string, string> }
  checkForBundle: (o: object) => Promise<{ status: string; reason?: string; version?: string }>
  createBundleTrial: (o: object) => { ready(): void; failed(reason: string): void }
  parseRejectedLine: (line: string) => string | null
  createBundleStore: (o: object) => {
    candidate(o: { shippedBuiltAt: string }): { version: string; dir: string } | null
    known(version: string): boolean
    install(o: object): Result
    drop(version: string): boolean
  }
}

const SHIPPED_BUILT_AT = '2026-11-01T00:00:00.000Z'
const dirs: string[] = []
afterEach(() => { for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true }) })
function scratch() {
  const dir = fs.mkdtempSync(join(tmpdir(), 'fb-orch-bundle-'))
  dirs.push(dir)
  return fs.realpathSync(dir)
}

// P-256, what the KMS signing keys are (infra/aws-account/desktop-bundle-signing.tf)
function keyPair() {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  return { privateKey, publicKey: publicKey.export({ format: 'der', type: 'spki' }).toString('base64') }
}
const trusted = keyPair()

const UI = { 'ui/index.html': '<!doctype html><title>bundle</title>', 'ui/assets/index-abc.js': 'export {}' }

/** A bundle as the signing script makes it: `contents` by manifest name, signed by `privateKey`. */
function signed(contents: Record<string, string>, privateKey = trusted.privateKey, overrides: object = {}) {
  const files = new Map(Object.entries(contents).map(([name, text]) => [name, Buffer.from(text)]))
  const manifestBytes = Buffer.from(JSON.stringify({
    format: 1,
    version: '0.0.203-b1',
    shellAbi: bundles.ORCHESTRATOR_SHELL_ABI,
    builtAt: '2026-11-12T00:00:00.000Z',
    files: Object.fromEntries([...files].map(([name, bytes]) => [name, {
      sha256: createHash('sha256').update(bytes).digest('hex'),
      size: bytes.length,
    }])),
    ...overrides,
  }))
  return { manifestBytes, signature: sign('sha256', manifestBytes, { key: privateKey, dsaEncoding: 'der' }), files }
}

function write(dir: string, bundle: ReturnType<typeof signed>) {
  for (const [name, bytes] of bundle.files) {
    fs.mkdirSync(dirname(join(dir, name)), { recursive: true })
    fs.writeFileSync(join(dir, name), bytes)
  }
  fs.writeFileSync(join(dir, 'manifest.json'), bundle.manifestBytes)
  fs.writeFileSync(join(dir, 'manifest.sig'), bundle.signature.toString('base64'))
}

const context = { publicKeys: [trusted.publicKey], shellAbi: bundles.ORCHESTRATOR_SHELL_ABI, shippedBuiltAt: SHIPPED_BUILT_AT }

test('trusts only a manifest a trusted key signed, built for this shell and newer than the shipped one', () => {
  const verify = (bundle: ReturnType<typeof signed>, publicKeys = [trusted.publicKey]) =>
    bundles.verifyManifest({ ...bundle, ...context, publicKeys })
  const bundle = signed({ 'orchestrator.js': 'x', ...UI })
  expect(verify(bundle)).toMatchObject({ ok: true })
  expect(verify(bundle, [])).toMatchObject({ ok: false, reason: 'no_trusted_keys' })
  expect(verify(bundle, [keyPair().publicKey])).toMatchObject({ ok: false, reason: 'signature' })
  // one algorithm only: an Ed25519 key, or a P-384 one, verifies nothing even over its own signature
  for (const other of [generateKeyPairSync('ed25519'), generateKeyPairSync('ec', { namedCurve: 'P-384' })]) {
    const own = { ...bundle, signature: sign(other.publicKey.asymmetricKeyType === 'ed25519' ? null : 'sha256', bundle.manifestBytes, other.privateKey) }
    expect(verify(own, [other.publicKey.export({ format: 'der', type: 'spki' }).toString('base64')])).toMatchObject({ ok: false, reason: 'signature' })
  }
  const edited = Buffer.from(bundle.manifestBytes.toString().replace('0.0.203-b1', '0.0.203-b2'))
  expect(verify({ ...bundle, manifestBytes: edited })).toMatchObject({ ok: false, reason: 'signature' })
  expect(verify(signed({ 'orchestrator.js': 'x', ...UI }, trusted.privateKey, { shellAbi: 99 }))).toMatchObject({ reason: 'shell_abi' })
  expect(verify(signed({ 'orchestrator.js': 'x', ...UI }, trusted.privateKey, { builtAt: SHIPPED_BUILT_AT }))).toMatchObject({ reason: 'not_newer' })
  // a name that could leave the bundle folder is refused even when signed
  expect(verify(signed({ 'orchestrator.js': 'x', ...UI, 'ui/../../evil.js': 'x' }))).toMatchObject({ reason: 'manifest_file_name' })
  expect(verify(signed({ 'orchestrator.js': 'x', ...UI, 'ui\\evil.js': 'x' }))).toMatchObject({ reason: 'manifest_file_name' })
})

test('a launch reads the bytes it runs and refuses a bundle with a changed entry or a partial ui/', () => {
  const dir = scratch()
  write(dir, signed({ 'orchestrator.js': 'console.log(1)', ...UI }))
  const read = () => bundles.readVerifiedBundle({ dir, fs, ...context })
  expect(read()).toMatchObject({ ok: true })
  expect([...read().uiFiles!.keys()].sort()).toEqual(['assets/index-abc.js', 'index.html'])
  fs.writeFileSync(join(dir, 'orchestrator.js'), 'console.log(2)')
  expect(read()).toMatchObject({ ok: false, reason: 'entry_mismatch' })
  fs.writeFileSync(join(dir, 'orchestrator.js'), 'console.log(1)')
  fs.rmSync(join(dir, 'ui', 'assets', 'index-abc.js'))
  expect(read()).toMatchObject({ ok: false, reason: 'ui_incomplete' })
})

test('only a fully verified download is offered, and a dropped bundle never again', () => {
  const store = bundles.createBundleStore({ dir: scratch(), fs, publicKeys: [trusted.publicKey] })
  const install = (bundle: ReturnType<typeof signed>) => store.install({ ...bundle, shippedBuiltAt: SHIPPED_BUILT_AT })
  const first = signed({ 'orchestrator.js': 'a', ...UI })
  expect(install({ ...first, files: new Map([...first.files, ['orchestrator.js', Buffer.from('b')]]) })).toMatchObject({ reason: 'file_mismatch' })
  expect(store.candidate({ shippedBuiltAt: SHIPPED_BUILT_AT })).toBeNull()
  expect(install(first)).toMatchObject({ ok: true })
  expect(store.candidate({ shippedBuiltAt: SHIPPED_BUILT_AT })?.version).toBe('0.0.203-b1')
  store.drop('0.0.203-b1')
  expect(store.candidate({ shippedBuiltAt: SHIPPED_BUILT_AT })).toBeNull()
  expect(install(first)).toMatchObject({ ok: false, reason: 'known_bad' })
  // a newer bundle is offered again
  expect(install(signed({ 'orchestrator.js': 'b', ...UI }, trusted.privateKey, { version: '0.0.203-b2' }))).toMatchObject({ ok: true })
  expect(store.candidate({ shippedBuiltAt: SHIPPED_BUILT_AT })?.version).toBe('0.0.203-b2')
  // a full app update to a newer shipped orchestrator drops the bundle it left behind
  expect(store.candidate({ shippedBuiltAt: '2026-11-20T00:00:00.000Z' })).toBeNull()
  expect(store.candidate({ shippedBuiltAt: SHIPPED_BUILT_AT })).toBeNull()
  expect(store.known('0.0.203-b2')).toBe(true)
})

test('a launch drops its bundle if it fails before staying up for the trial, and not after', () => {
  const run = () => {
    const dropped: string[] = []
    const reports: string[] = []
    const timers: Array<() => void> = []
    const trial = bundles.createBundleTrial({
      store: { drop: (version: string) => dropped.push(version) },
      bundle: { version: 'v1', dir: '/b' },
      timers: { setTimeout: (fn: () => void) => timers.push(fn), clearTimeout: () => {} },
      report: (outcome: string, reason?: string) => reports.push(reason ? `${outcome} ${reason}` : outcome),
    })
    return { trial, dropped, reports, elapse: () => timers.forEach((fn) => fn()) }
  }
  const beforeReady = run()
  beforeReady.trial.failed('timeout')
  beforeReady.trial.failed('timeout')
  expect(beforeReady.dropped).toEqual(['v1'])
  expect(beforeReady.reports).toEqual(['dropped timeout'])

  const soonAfter = run()
  soonAfter.trial.ready()
  soonAfter.trial.failed('runtime')
  expect(soonAfter.dropped).toEqual(['v1'])

  const passed = run()
  passed.trial.ready()
  passed.elapse()
  passed.trial.failed('runtime')
  expect(passed.dropped).toEqual([])
  expect(passed.reports).toEqual(['passed'])

  // a launch offered no bundle has nothing to drop
  const none = bundles.createBundleTrial({ store: { drop: () => { throw new Error('dropped') } }, bundle: null })
  none.failed('timeout')
})

test('the feed check installs only a newer bundle whose every downloaded file matches', async () => {
  const bundle = signed({ 'orchestrator.js': 'console.log(1)', ...UI })
  const offer = { manifest: bundle.manifestBytes.toString('base64'), signature: bundle.signature.toString('base64'), baseUrl: '/files/' }
  const serve = (files: Map<string, Buffer>, feed: Response | null = null) => {
    const requests: string[] = []
    const fetch = async (url: URL) => {
      requests.push(url.pathname)
      if (url.pathname === '/latest') return feed ?? Response.json(offer)
      const body = files.get(decodeURIComponent(url.pathname.slice('/files/'.length)))
      return body ? new Response(body) : new Response('missing', { status: 404 })
    }
    return { fetch, requests }
  }
  const check = (store: object, fetch: unknown) =>
    bundles.checkForBundle({ store, fetch, feedUrl: 'https://feed.test/latest', appVersion: '0.0.203', platform: 'darwin', arch: 'arm64', shippedBuiltAt: SHIPPED_BUILT_AT })
  const newStore = () => bundles.createBundleStore({ dir: scratch(), fs, publicKeys: [trusted.publicKey] })

  const store = newStore()
  const good = serve(bundle.files)
  expect(await check(store, good.fetch)).toEqual({ status: 'installed', version: '0.0.203-b1', revoked: [] })
  expect(store.candidate({ shippedBuiltAt: SHIPPED_BUILT_AT })?.version).toBe('0.0.203-b1')
  expect(good.requests).toContain('/files/ui/assets/index-abc.js')
  // the same version again downloads nothing
  const again = serve(bundle.files)
  expect(await check(store, again.fetch)).toEqual({ status: 'current', version: '0.0.203-b1', revoked: [] })
  expect(again.requests).toEqual(['/latest'])

  // a file swapped in transit installs nothing
  const swapped = newStore()
  const tampered = serve(new Map([...bundle.files, ['ui/index.html', Buffer.from('<script>steal()</script>')]]))
  expect(await check(swapped, tampered.fetch)).toMatchObject({ status: 'error', reason: 'file_mismatch' })
  expect(swapped.candidate({ shippedBuiltAt: SHIPPED_BUILT_AT })).toBeNull()

  const empty = newStore()
  expect(await check(empty, serve(bundle.files, new Response(null, { status: 204 })).fetch)).toEqual({ status: 'none', revoked: [] })
  expect(await check(empty, serve(new Map()).fetch)).toMatchObject({ status: 'error', reason: 'download_404' })
  expect(empty.candidate({ shippedBuiltAt: SHIPPED_BUILT_AT })).toBeNull()

  // the kill switch: a revoked version is dropped, files and all at the next start, and never installs again
  const bundleDir = join(scratch(), 'revoke')
  const revocable = bundles.createBundleStore({ dir: bundleDir, fs, publicKeys: [trusted.publicKey] })
  await check(revocable, serve(bundle.files).fetch)
  const revoke = (body: object) => serve(bundle.files, Response.json(body)).fetch
  expect(await check(revocable, revoke({ revoked: ['0.0.203-b1', 'not a version!'] }))).toEqual({ status: 'none', revoked: ['0.0.203-b1'] })
  expect(await check(revocable, revoke({ revoked: ['0.0.203-b1'] }))).toEqual({ status: 'none', revoked: [] })
  expect(fs.existsSync(join(bundleDir, '0.0.203-b1'))).toBe(true)
  expect(revocable.candidate({ shippedBuiltAt: SHIPPED_BUILT_AT })).toBeNull()
  expect(fs.existsSync(join(bundleDir, '0.0.203-b1'))).toBe(false)
  expect(await check(revocable, revoke({ ...offer, revoked: ['0.0.203-b1'] }))).toEqual({ status: 'current', version: '0.0.203-b1', revoked: [] })
  expect(revocable.candidate({ shippedBuiltAt: SHIPPED_BUILT_AT })).toBeNull()
})

test('the feed check names this shell, app, platform and install, and leaves out an install id it has not got', async () => {
  const asked: URL[] = []
  const fetch = async (url: URL) => {
    asked.push(url)
    return new Response(null, { status: 204 })
  }
  const store = bundles.createBundleStore({ dir: scratch(), fs, publicKeys: [trusted.publicKey] })
  const check = (installId?: string | null) =>
    bundles.checkForBundle({ store, fetch, feedUrl: 'https://staging.feed.test/api/desktop/orchestrator-bundles/latest', appVersion: '0.0.203', platform: 'win32', arch: 'arm64', installId, shippedBuiltAt: SHIPPED_BUILT_AT })

  expect(await check('anon_abc')).toEqual({ status: 'none', revoked: [] })
  expect(asked[0]!.origin).toBe('https://staging.feed.test')
  expect(Object.fromEntries(asked[0]!.searchParams)).toEqual({ shellAbi: '1', appVersion: '0.0.203', platform: 'win32-arm64', installId: 'anon_abc' })
  await check(null)
  await check()
  expect(asked[1]!.searchParams.has('installId')).toBe(false)
  expect(asked[2]!.searchParams.has('installId')).toBe(false)
})

test('the entry filter matches a Windows path in either separator and any case, and nothing beside it', () => {
  const entry = 'C:\\Users\\Ana (Work)\\AppData\\Local\\Programs\\Freebuff\\resources\\orchestrator\\orchestrator.js'
  const filter = entryFilter(entry, 'win32')
  expect(filter.test(entry)).toBe(true)
  expect(filter.test(entry.replaceAll('\\', '/'))).toBe(true)
  expect(filter.test(entry.toLowerCase())).toBe(true)
  expect(filter.test(`${entry}x`)).toBe(false)
  expect(filter.test(entry.replace('orchestrator\\orchestrator.js', 'orchestrator\\x\\orchestrator.js'))).toBe(false)
  expect(filter.test(entry.replace('orchestrator.js', 'orchestratorXjs'))).toBe(false)
  // elsewhere a path is exactly itself: another case is another file
  const posix = entryFilter('/Applications/Freebuff.app/Contents/Resources/orchestrator/orchestrator.js', 'darwin')
  expect(posix.test('/Applications/Freebuff.app/Contents/Resources/orchestrator/orchestrator.js')).toBe(true)
  expect(posix.test('/applications/freebuff.app/contents/resources/orchestrator/orchestrator.js')).toBe(false)
})

test('the loader runs a verified bundle as the shipped orchestrator.js and the shipped file otherwise', () => {
  const root = scratch()
  const shippedDir = join(root, 'orchestrator')
  fs.mkdirSync(shippedDir)
  for (const file of ['orchestrator-loader.mjs', 'orchestrator-bundle.cjs']) {
    fs.copyFileSync(join(import.meta.dir, file), join(shippedDir, file))
  }
  fs.writeFileSync(join(shippedDir, 'build-info.json'), JSON.stringify({ builtAt: SHIPPED_BUILT_AT }))
  fs.writeFileSync(join(shippedDir, 'orchestrator.js'), 'console.log("ran shipped", import.meta.dir)\n')
  const bundleDir = join(root, 'bundle')
  write(bundleDir, signed({
    'orchestrator.js': 'const b = globalThis[Symbol.for("freebuff.orchestrator-bundle")]; console.log("ran bundle", import.meta.dir, b?.uiDir, b?.uiFiles.size)\n',
    ...UI,
  }))

  // the production entry with this test's key, which the shipped loader never takes from outside
  const run = () => {
    const script = `
      const { prepareOrchestrator } = await import(${JSON.stringify(join(shippedDir, 'orchestrator-loader.mjs'))})
      const shippedEntry = ${JSON.stringify(join(shippedDir, 'orchestrator.js'))}
      prepareOrchestrator({ shippedEntry, bundleDir: ${JSON.stringify(bundleDir)}, publicKeys: [${JSON.stringify(trusted.publicKey)}] })
      await import(shippedEntry)
    `
    const result = spawnSync(process.execPath, ['-e', script], { cwd: root, encoding: 'utf8' })
    return result.stdout + result.stderr
  }

  const loaded = run()
  expect(loaded).toContain('[orchestrator-bundle] running 0.0.203-b1')
  // the bundle's code ran with the shipped folder as its own, serving the bundle's ui/
  expect(loaded).toContain(`ran bundle ${shippedDir} ${join(bundleDir, 'ui')} 2`)
  expect(loaded).not.toContain('ran shipped')

  fs.writeFileSync(join(bundleDir, 'orchestrator.js'), 'console.log("ran tampered")\n')
  const tampered = run()
  expect(tampered).toContain('(entry_mismatch); running the shipped orchestrator')
  // main reads the refusal from this exact line to drop the bundle (main.cjs)
  const refusal = tampered.split('\n').find((line) => line.startsWith('[orchestrator-bundle]')) ?? ''
  expect(bundles.parseRejectedLine(refusal)).toBe('entry_mismatch')
  expect(bundles.parseRejectedLine('[orchestrator-bundle] running 0.0.203-b1')).toBeNull()
  expect(tampered).toContain('ran shipped')
  expect(tampered).not.toContain('ran tampered')
})
