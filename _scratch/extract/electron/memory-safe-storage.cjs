'use strict'

/**
 * An in-memory stand-in for Electron's `safeStorage`: the sync methods and their async twins.
 *
 * Real encryption (AES-256-GCM) under a key that exists only in this process, so what reaches the
 * disk through it is as unreadable as the real thing — and, by design, unreadable by the NEXT
 * process too. That is the property a test or a throwaway dev profile wants: exercise the whole
 * encrypted path without touching the OS keychain (which prompts, on macOS, for any binary that is
 * not the signed app, and can block a headless runner outright).
 *
 * Never used by a packaged build: main.cjs honours `FREEBUFF_DESKTOP_SAFE_STORAGE=memory` only when
 * `!app.isPackaged`, and tests inject it directly.
 */

const crypto = require('node:crypto')

function createMemorySafeStorage({ available = true } = {}) {
  const key = crypto.randomBytes(32)
  const sync = {
    isEncryptionAvailable: () => available,
    encryptString(plainText) {
      if (!available) throw new Error('Encryption is not available.')
      const iv = crypto.randomBytes(12)
      const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
      const body = Buffer.concat([cipher.update(String(plainText), 'utf8'), cipher.final()])
      return Buffer.concat([iv, cipher.getAuthTag(), body])
    },
    decryptString(encrypted) {
      if (!available) throw new Error('Decryption is not available.')
      const buf = Buffer.from(encrypted)
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12))
      decipher.setAuthTag(buf.subarray(12, 28))
      return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString('utf8')
    },
  }
  return {
    ...sync,
    // Electron 44's async API: a key that never rotates, so nothing ever asks to be re-encrypted.
    isAsyncEncryptionAvailable: async () => available,
    encryptStringAsync: async (plainText) => sync.encryptString(plainText),
    decryptStringAsync: async (encrypted) => ({ result: sync.decryptString(encrypted), shouldReEncrypt: false }),
  }
}

module.exports = { createMemorySafeStorage }
