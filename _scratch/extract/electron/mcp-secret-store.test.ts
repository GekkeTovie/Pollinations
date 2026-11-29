/// <reference types="bun" />
//
// What this is for is the disk: a stolen laptop, a backup, another account on the machine. So what
// is pinned is that nothing readable reaches the file, and that every way the file can go wrong
// costs one sign-in rather than leaving a connector permanently broken.

import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

type Store = {
  available(): Promise<boolean>
  get(k: string): Promise<string | null>
  set(k: string, v: string): Promise<void>
  delete(k: string): Promise<void>
}
const { createSecretStore } = require('./mcp-secret-store.cjs') as {
  createSecretStore: (o: {
    safeStorage: unknown
    file: string
    refuseBackends?: string[]
    platform?: string
  }) => Store
}

const dirs: string[] = []
const tmp = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'mcp-secrets-'))
  dirs.push(dir)
  return join(dir, 'nested', 'mcp-secrets.json')
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const decode = (b: Buffer, tag: string) => {
  const text = b.toString()
  if (!text.startsWith(`${tag}:`)) throw new Error('not ours')
  return Buffer.from(text.slice(tag.length + 1), 'hex').toString()
}
const encode = (s: string, tag: string) => Buffer.from(`${tag}:${Buffer.from(s).toString('hex')}`)

/**
 * Stands in for Electron 44's async API: reversible, but nothing in the ciphertext resembles the
 * input. `tag` is the key-provider prefix the ciphertext carries, as os_crypt's does.
 */
const fakeSafeStorage = (over: Partial<Record<string, unknown>> = {}, tag = 'v11') => ({
  isAsyncEncryptionAvailable: async () => true,
  encryptStringAsync: async (s: string) => encode(s, tag),
  decryptStringAsync: async (b: Buffer) => ({ result: decode(b, tag), shouldReEncrypt: false }),
  ...over,
})

/** Electron 33: the sync API only, which is what Desktop ran before the async one existed. */
const syncSafeStorage = (over: Partial<Record<string, unknown>> = {}) => ({
  isEncryptionAvailable: () => true,
  encryptString: (s: string) => encode(s, 'v1'),
  decryptString: (b: Buffer) => decode(b, 'v1'),
  ...over,
})

/** A promise and the function that settles it, to hold an encryption open mid-test. */
const gate = () => {
  let open!: () => void
  const opened = new Promise<void>((resolve) => (open = resolve))
  return { open, opened }
}

describe('the secret store', () => {
  test('round-trips a value, and the file holds none of it', async () => {
    const file = tmp()
    const store = createSecretStore({ safeStorage: fakeSafeStorage(), file })
    await store.set(
      'mcp/abc/tokens',
      JSON.stringify({ refresh_token: 'super-secret-refresh' }),
    )

    expect(await store.get('mcp/abc/tokens')).toContain('super-secret-refresh')
    // the point of the whole thing: what lands on disk is not the token
    expect(readFileSync(file, 'utf8')).not.toContain('super-secret-refresh')
  })

  test('keeps other keys when one is written or deleted', async () => {
    const store = createSecretStore({
      safeStorage: fakeSafeStorage(),
      file: tmp(),
    })
    await store.set('mcp/abc/tokens', 'a')
    await store.set('mcp/def/tokens', 'b')
    await store.delete('mcp/abc/tokens')

    expect(await store.get('mcp/abc/tokens')).toBeNull()
    expect(await store.get('mcp/def/tokens')).toBe('b')
  })

  test('a value written under a key this machine no longer has reads as absent', async () => {
    // a restored backup, or a changed login keychain. Absent means the user signs in again;
    // throwing would leave the connector unusable with nothing to press
    const file = tmp()
    const store = createSecretStore({ safeStorage: fakeSafeStorage(), file })
    await store.set('mcp/abc/tokens', 'a')
    writeFileSync(
      file,
      JSON.stringify({
        'mcp/abc/tokens': Buffer.from('garbage').toString('base64'),
      }),
    )

    expect(await store.get('mcp/abc/tokens')).toBeNull()
    // and it can be written over
    await store.set('mcp/abc/tokens', 'fresh')
    expect(await store.get('mcp/abc/tokens')).toBe('fresh')
  })

  test('a file someone hand-edited into nonsense starts over rather than throwing', async () => {
    const file = tmp()
    const store = createSecretStore({ safeStorage: fakeSafeStorage(), file })
    await store.set('mcp/abc/tokens', 'a')
    writeFileSync(file, 'not json at all')

    expect(await store.get('mcp/abc/tokens')).toBeNull()
    await store.set('mcp/abc/tokens', 'fresh')
    expect(await store.get('mcp/abc/tokens')).toBe('fresh')
  })

  test('a missing key reads as null rather than exploding on a first run', async () => {
    const store = createSecretStore({
      safeStorage: fakeSafeStorage(),
      file: tmp(),
    })
    expect(await store.get('mcp/never/tokens')).toBeNull()
    await store.delete('mcp/never/tokens')
  })

  test('a host with no keychain stores nothing, rather than storing it in the clear', async () => {
    // the fallback for a Linux box with no keyring is signing in again after a restart — never a
    // readable file of refresh tokens
    for (const safeStorage of [
      fakeSafeStorage({ isAsyncEncryptionAvailable: async () => false }),
      // Electron 44's own shape for it: the encryptor initialises with no key, so it reports
      // ready and only encrypting fails
      fakeSafeStorage({
        encryptStringAsync: async () => {
          throw new Error('Error while encrypting the text provided to safeStorage.encryptStringAsync.')
        },
      }),
      syncSafeStorage({ isEncryptionAvailable: () => false }),
      undefined,
    ]) {
      const file = tmp()
      const store = createSecretStore({ safeStorage, file })
      expect(await store.available()).toBe(false)
      expect(await store.get('mcp/x/tokens')).toBeNull()
      await expect(store.set('mcp/x/tokens', 'secret')).rejects.toThrow(/secure storage/)
      await store.delete('mcp/x/tokens')
      expect(existsSync(file)).toBe(false)
    }
  })

  // The bug: this is constructed inside `boot()`, on the path that gates spawning the
  // orchestrator, and the availability probe reaches the OS keychain. On a runner whose login
  // keychain is not unlocked that call can BLOCK rather than return false — so the app started,
  // never finished starting, and three packaged-restart e2e tests each hung their full 60s with
  // the process alive and no error printed anywhere.
  test('constructing the store does not touch the keychain', async () => {
    let probes = 0
    const store = createSecretStore({
      safeStorage: fakeSafeStorage({
        isAsyncEncryptionAvailable: async () => {
          probes++
          return true
        },
      }),
      file: tmp(),
    })
    expect(probes).toBe(0)

    // first use pays for it, and only once, even when the first requests arrive together
    await Promise.all([store.get('mcp/x/tokens'), store.get('mcp/y/tokens')])
    expect(probes).toBe(1)
    await store.get('mcp/x/tokens')
    await store.available()
    expect(probes).toBe(1)
  })

  test('a keychain that throws on probe reads as unavailable, not as a crash', async () => {
    const store = createSecretStore({
      safeStorage: fakeSafeStorage({
        isAsyncEncryptionAvailable: () => {
          throw new Error('keychain is locked')
        },
      }),
      file: tmp(),
    })
    expect(await store.available()).toBe(false)
    expect(await store.get('mcp/x/tokens')).toBeNull()
    const rejecting = createSecretStore({
      safeStorage: fakeSafeStorage({
        isAsyncEncryptionAvailable: async () => {
          throw new Error('keychain is locked')
        },
      }),
      file: tmp(),
    })
    expect(await rejecting.available()).toBe(false)
  })

  test('a refused Linux backend reads as unavailable (basic_text is a hardcoded key)', async () => {
    const store = createSecretStore({
      safeStorage: fakeSafeStorage({ getSelectedStorageBackend: () => 'basic_text' }),
      file: tmp(),
      refuseBackends: ['basic_text'],
    })
    expect(await store.available()).toBe(false)
    await expect(store.set('auth/x', 'token')).rejects.toThrow(/secure storage/)
    // the MCP store refuses nothing, as before
    const mcp = createSecretStore({
      safeStorage: fakeSafeStorage({ getSelectedStorageBackend: () => 'basic_text' }),
      file: tmp(),
    })
    expect(await mcp.available()).toBe(true)
  })

  test('a delete removes ciphertext without the key, and without probing the keychain', async () => {
    const file = tmp()
    await createSecretStore({ safeStorage: fakeSafeStorage(), file }).set('auth/x', 'token')
    let probes = 0
    const locked = createSecretStore({
      safeStorage: fakeSafeStorage({
        isAsyncEncryptionAvailable: () => {
          probes++
          // a keychain prompt nobody answers
          return new Promise(() => {})
        },
      }),
      file,
    })
    await locked.delete('auth/x')
    expect(probes).toBe(0)
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({})
  })

  test('the file keeps its format, so the async API reads what the sync one wrote', async () => {
    // Electron 44 has both APIs over one key; a launch after this upgrade must read the entry the
    // last sync launch wrote, and the file must stay { key: base64(ciphertext) }
    const file = tmp()
    await createSecretStore({ safeStorage: syncSafeStorage(), file }).set('auth/x', 'token')
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({
      'auth/x': encode('token', 'v1').toString('base64'),
    })
    const syncCalls: string[] = []
    const electron44 = {
      ...syncSafeStorage(
        Object.fromEntries(
          ['isEncryptionAvailable', 'encryptString', 'decryptString'].map((name) => [
            name,
            () => {
              syncCalls.push(name)
              throw new Error(`${name} is removed in Electron 46`)
            },
          ]),
        ),
      ),
      ...fakeSafeStorage({}, 'v1'),
    }
    const store = createSecretStore({ safeStorage: electron44, file })
    expect(await store.get('auth/x')).toBe('token')
    await store.set('auth/y', 'other')
    expect(JSON.parse(readFileSync(file, 'utf8'))['auth/y']).toBe(encode('other', 'v1').toString('base64'))
    expect(syncCalls).toEqual([])
  })

  test('on an Electron with only the sync API, it still round-trips', async () => {
    const file = tmp()
    const store = createSecretStore({ safeStorage: syncSafeStorage(), file })
    await store.set('mcp/abc/tokens', 'a')
    expect(await store.get('mcp/abc/tokens')).toBe('a')
    expect(readFileSync(file, 'utf8')).not.toContain('"a"')
  })

  describe('shouldReEncrypt', () => {
    // a value read under a key that is no longer the one encryption uses: old provider tag 'v1',
    // current one 'v11'
    const rotated = (over: Partial<Record<string, unknown>> = {}) =>
      fakeSafeStorage({
        decryptStringAsync: async (b: Buffer) =>
          b.toString().startsWith('v1:')
            ? { result: decode(b, 'v1'), shouldReEncrypt: true }
            : { result: decode(b, 'v11'), shouldReEncrypt: false },
        ...over,
      })
    const seed = (file: string, entries: Record<string, string>) => {
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(
        file,
        JSON.stringify(
          Object.fromEntries(Object.entries(entries).map(([k, v]) => [k, encode(v, 'v1').toString('base64')])),
        ),
      )
    }
    const entry = (file: string, key: string) =>
      Buffer.from(JSON.parse(readFileSync(file, 'utf8'))[key], 'base64').toString()
    const settle = () => new Promise((resolve) => setTimeout(resolve, 10))

    test('the value is returned at once and rewritten under the current key', async () => {
      const file = tmp()
      seed(file, { 'auth/x': 'token', 'auth/y': 'other' })
      const store = createSecretStore({ safeStorage: rotated(), file })
      expect(await store.get('auth/x')).toBe('token')
      await settle()
      expect(entry(file, 'auth/x')).toBe(encode('token', 'v11').toString())
      // the entries it did not read are left as they were
      expect(entry(file, 'auth/y')).toBe(encode('other', 'v1').toString())
      expect(await store.get('auth/x')).toBe('token')
    })

    test('a write or delete that lands during the rewrite wins over it', async () => {
      const file = tmp()
      seed(file, { 'auth/x': 'token', 'auth/y': 'other' })
      const held = gate()
      let calls = 0
      const store = createSecretStore({
        safeStorage: rotated({
          encryptStringAsync: async (v: string) => {
            // the first call is the availability probe; hold the re-encryption, the second
            if (++calls === 2) await held.opened
            return encode(v, 'v11')
          },
        }),
        file,
      })
      expect(await store.get('auth/x')).toBe('token')
      expect(await store.get('auth/y')).toBe('other')
      await store.set('auth/x', 'newer')
      await store.delete('auth/y')
      held.open()
      await settle()
      expect(await store.get('auth/x')).toBe('newer')
      expect(JSON.parse(readFileSync(file, 'utf8'))).not.toHaveProperty('auth/y')
    })

    test('a rewrite that fails leaves the old entry, still readable', async () => {
      const file = tmp()
      seed(file, { 'auth/x': 'token' })
      let calls = 0
      const store = createSecretStore({
        safeStorage: rotated({
          encryptStringAsync: async (v: string) => {
            if (++calls > 1) throw new Error('keychain went away')
            return encode(v, 'v11')
          },
        }),
        file,
      })
      expect(await store.get('auth/x')).toBe('token')
      await settle()
      expect(entry(file, 'auth/x')).toBe(encode('token', 'v1').toString())
    })
  })

  test("Linux's hardcoded-key fallback is refused by both stores; the same tag elsewhere is not", async () => {
    // With no keyring, Electron 44's async encryptor reports ready and encrypts under os_crypt's
    // PosixKeyProvider, whose key is derived from a string in Chromium's source. Its only tell is
    // the `v10` tag. The sync API reported that host as unavailable, and so does this.
    for (const refuseBackends of [[], ['basic_text']]) {
      const file = tmp()
      const store = createSecretStore({
        safeStorage: fakeSafeStorage({ getSelectedStorageBackend: () => 'gnome_libsecret' }, 'v10'),
        file,
        refuseBackends,
        platform: 'linux',
      })
      expect(await store.available()).toBe(false)
      await expect(store.set('auth/x', 'token')).rejects.toThrow(/secure storage/)
      expect(existsSync(file)).toBe(false)
    }
    // a keyring's key (v11) is fine on Linux, and on macOS v10 IS the Keychain's key
    for (const [platform, tag] of [
      ['linux', 'v11'],
      ['darwin', 'v10'],
      ['win32', 'v10'],
    ]) {
      const store = createSecretStore({ safeStorage: fakeSafeStorage({}, tag), file: tmp(), platform })
      expect(await store.available()).toBe(true)
      await store.set('auth/x', 'token')
      expect(await store.get('auth/x')).toBe('token')
    }
  })

  test('a delete that lands while a set is still encrypting is not undone by it', async () => {
    // a sign-out during a sign-in's write: the next launch must not come back signed in
    const file = tmp()
    const held = gate()
    let calls = 0
    const store = createSecretStore({
      safeStorage: fakeSafeStorage({
        encryptStringAsync: async (v: string) => {
          if (++calls === 3) await held.opened // probe, the first set, then the one held here
          return encode(v, 'v11')
        },
      }),
      file,
    })
    await store.set('auth/x', 'old')
    const writing = store.set('auth/x', 'new')
    await store.delete('auth/x')
    held.open()
    await writing
    expect(await store.get('auth/x')).toBeNull()
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({})
  })

  test('of two sets for one key, the later call wins whichever finishes encrypting last', async () => {
    const file = tmp()
    const held = gate()
    let calls = 0
    const store = createSecretStore({
      safeStorage: fakeSafeStorage({
        encryptStringAsync: async (v: string) => {
          if (++calls === 2) await held.opened // the first set, after the probe
          return encode(v, 'v11')
        },
      }),
      file,
    })
    await store.available()
    const first = store.set('auth/x', 'first')
    const other = store.set('auth/y', 'other')
    await store.set('auth/x', 'second')
    held.open()
    await Promise.all([first, other])
    expect(await store.get('auth/x')).toBe('second')
    expect(await store.get('auth/y')).toBe('other')
  })
})
