'use strict'

/**
 * The keyed secret store behind the consent bridge's `/secret` route.
 *
 * Ciphertext lives in one file in userData; the key never leaves the OS keychain (`safeStorage`
 * asks it for one under this app's identity). So what an attacker gets from the disk — a stolen
 * laptop, a backup, another account on the machine — is bytes they cannot read. That is the threat
 * this exists for; it does not, and cannot, defend against a process already running as the user.
 *
 * Values are encrypted individually rather than the file as a whole, so a corrupt or
 * undecryptable entry costs one connector's sign-in rather than everybody's.
 *
 * No top-level `require('electron')`: safeStorage and the path are injected, so this unit-tests
 * under Bun without an Electron runtime.
 */

const fs = require('node:fs')
const path = require('node:path')

/** Linux's `v10` is os_crypt's PosixKeyProvider: a key derived from the hardcoded "peanuts". */
const LINUX_HARDCODED_KEY_TAG = 'v10'
/** Encrypted once to learn whether encryption works; never written anywhere. Not empty: os_crypt
 * returns an empty buffer for an empty string without consulting any key. */
const PROBE = 'freebuff-secret-store-probe'

/**
 * Electron 44 added the async API, 45 deprecates the sync one and 46 removes it. The async API runs
 * the keychain read on a worker thread, so a keychain prompt holds the request that caused it, not
 * main. The sync methods stay as the fallback only for an Electron that predates the async ones.
 */
function cryptoOf(safeStorage) {
  if (typeof safeStorage?.isAsyncEncryptionAvailable === 'function') {
    return {
      ready: () => safeStorage.isAsyncEncryptionAvailable(),
      encrypt: (plainText) => safeStorage.encryptStringAsync(plainText),
      decrypt: (encrypted) => safeStorage.decryptStringAsync(encrypted),
    }
  }
  return {
    ready: async () => safeStorage?.isEncryptionAvailable?.() === true,
    encrypt: async (plainText) => safeStorage.encryptString(plainText),
    decrypt: async (encrypted) => ({ result: safeStorage.decryptString(encrypted), shouldReEncrypt: false }),
  }
}

/**
 * @param safeStorage  Electron's, or anything with the same methods: the async trio
 *                     (`isAsyncEncryptionAvailable`, `encryptStringAsync`, `decryptStringAsync`)
 *                     or, failing that, the sync one.
 * @param refuseBackends  Linux backends (`safeStorage.getSelectedStorageBackend()`) to treat as
 *                        unavailable. `basic_text` is Chromium's fallback when no keyring is found,
 *                        and it encrypts under a key hardcoded into Chromium — obfuscation that
 *                        reads as protection. The auth store refuses it, so a token there stays
 *                        visibly in the clear instead of looking encrypted when it is not.
 * @param platform  main's `process.platform`, injected so a test can be Linux.
 */
function createSecretStore({ safeStorage, file, refuseBackends = [], platform = process.platform }) {
  const api = cryptoOf(safeStorage)

  // On Linux the async API never says "unavailable": with no keyring it falls back to the
  // hardcoded key and says so only in the ciphertext's tag. The sync API refused that case
  // (`isEncryptionAvailable()` was false), and both stores keep refusing it.
  const encrypt = async (plainText) => {
    const encrypted = Buffer.from(await api.encrypt(plainText))
    if (platform === 'linux' && encrypted.subarray(0, 3).toString('latin1') === LINUX_HARDCODED_KEY_TAG) {
      throw new Error('this host has no secure storage')
    }
    return encrypted
  }

  // Availability is resolved on FIRST USE, never at construction.
  //
  // This is built during `boot()`, on the path that gates spawning the orchestrator, and the probe
  // reaches the OS keychain. On a machine whose login keychain is not unlocked — a CI runner, a
  // headless box, a fresh login — the old sync probe could block rather than return false, and a
  // blocked boot is an app that starts and never finishes starting. It cost three packaged-restart
  // e2e tests, each hanging its full 60s with the process alive and no error anywhere, which is
  // the least diagnosable shape a failure can take.
  //
  // Nothing needs the keychain until a connector actually signs in, which is long after boot. So
  // construction touches nothing, and the first `/secret` request pays for the probe — where a
  // slow or hostile keychain costs one sign-in instead of the whole app. One probe per store:
  // concurrent first requests share the promise.
  let availability = null
  const probe = async () => {
    try {
      // Not "is a keychain present" — on a Linux box with no keyring the honest answer is that
      // there is nowhere safe to put this. A throw means the same thing: we cannot store secrets.
      if ((await api.ready()) !== true) return false
      if (refuseBackends.length > 0) {
        const backend = safeStorage.getSelectedStorageBackend?.()
        if (typeof backend === 'string' && refuseBackends.includes(backend)) return false
      }
      // `isAsyncEncryptionAvailable()` only says the encryptor finished initialising, which it
      // does even when the keychain refused its key. Encrypting is the question that matters.
      await encrypt(PROBE)
      return true
    } catch {
      return false
    }
  }
  const available = () => {
    if (availability === null) availability = probe()
    return availability
  }

  // Encryption now yields, so a write is decided at the call and applied after it. Each `set` and
  // `delete` takes a ticket per key, and a `set` writes only if no later one was issued for that
  // key while it encrypted. Otherwise a `set` still encrypting when a `delete` lands would write
  // the value back after it: a sign-out that the next launch undoes. A delete never waits on the
  // keychain, so a prompt nobody answers cannot hold up a sign-out either.
  const tickets = new Map()
  const issue = (key) => {
    const ticket = (tickets.get(key) ?? 0) + 1
    tickets.set(key, ticket)
    return ticket
  }

  const readAll = () => {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
    } catch {
      // Missing is the ordinary case on first run; unreadable means somebody edited it, and
      // refusing to start over would leave the user unable to sign in to anything.
      return {}
    }
  }

  const writeAll = (all) => {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const tmp = `${file}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(all), { mode: 0o600 })
    fs.renameSync(tmp, file)
  }

  return {
    available,
    async get(key) {
      if (!(await available())) return null
      const raw = readAll()[key]
      if (typeof raw !== 'string') return null
      let decrypted
      try {
        decrypted = await api.decrypt(Buffer.from(raw, 'base64'))
      } catch {
        // Written under a key this machine no longer has — a restored backup, a changed login
        // keychain — or a keychain that is unavailable for now. Unreadable is the same as absent:
        // the user signs in again, and the entry stays for a launch that can read it.
        return null
      }
      if (decrypted.shouldReEncrypt) {
        // Read under a key that is no longer the one encryption uses (rotated, or a stronger
        // provider is now available). Rewritten in the background, and only if nothing has
        // replaced or removed the entry meanwhile; a failure leaves the old one, still readable.
        encrypt(decrypted.result)
          .then((encrypted) => {
            const all = readAll()
            if (all[key] === raw) writeAll({ ...all, [key]: encrypted.toString('base64') })
          })
          .catch(() => {})
      }
      return decrypted.result
    },
    async set(key, value) {
      const ticket = issue(key)
      if (!(await available())) throw new Error('this host has no secure storage')
      const encrypted = (await encrypt(value)).toString('base64')
      if (tickets.get(key) !== ticket) return // a later set or delete for this key decides it
      // read after the awaits, so another key written meanwhile is kept
      writeAll({ ...readAll(), [key]: encrypted })
    },
    // Needs no key, so it never probes the keychain and works where `set` cannot: a sign-out on a
    // launch whose keychain is locked or gone must still remove the ciphertext, or the old login
    // comes back on the next launch that can read it.
    async delete(key) {
      issue(key)
      const all = readAll()
      if (!(key in all)) return
      delete all[key]
      writeAll(all)
    },
  }
}

module.exports = { createSecretStore }
