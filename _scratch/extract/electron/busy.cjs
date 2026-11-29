/**
 * Whether the app is in the middle of something, as last reported by the renderer.
 *
 * The renderer owns this answer, reported and heartbeated over `update:busy`. Its only
 * sender was the retired local UpdateCard (deleted 2026-11-08); the hosted workspace
 * does not report it, so today every report is stale and the defaults below decide.
 *
 * Two consumers, and the interesting part is that they need OPPOSITE defaults when the
 * renderer has gone quiet — a window reloading, a renderer that crashed:
 *
 *   - the updater asks `idle()` before restarting the app under the user. No fresh word
 *     is not the same as "idle", so silence must not authorise a restart.
 *   - the quit guard asks `busy()` before interrupting a quit. No fresh word is not the
 *     same as "busy" either: a dead renderer must not hold the app open with a dialog
 *     about work it can no longer see.
 *
 * Both fall out of one freshness rule, which is why they live together here.
 */

// past this a report says nothing about now
const BUSY_STALE_MS = 90 * 1000

function createBusySignal(staleMs = BUSY_STALE_MS) {
  /** the renderer's last word, with the time it spoke; null until it first speaks */
  let last = null
  const fresh = (now) => last !== null && now - last.at <= staleMs
  return {
    record: (busy, now, sponsoredRuns) => {
      last = { busy: !!busy, at: now, sponsoredRuns: sponsoredNames(sponsoredRuns) }
    },
    fresh,
    busy: (now) => fresh(now) && last.busy,
    idle: (now) => fresh(now) && !last.busy,
    /**
     * The advertiser of each unsettled sponsored run, on the same freshness rule: a silent
     * renderer reports none, so a dead one can never keep a Windows window from closing.
     */
    sponsoredRuns: (now) => (fresh(now) ? last.sponsoredRuns : []),
  }
}

// Untrusted-shaped input from IPC: strings only, bounded, so a dialog can name them.
const MAX_SPONSORED_NAMES = 10
const MAX_SPONSORED_NAME = 80
function sponsoredNames(value) {
  if (!Array.isArray(value)) return []
  return value
    .filter((name) => typeof name === 'string' && name.trim())
    .slice(0, MAX_SPONSORED_NAMES)
    .map((name) => name.trim().slice(0, MAX_SPONSORED_NAME))
}

module.exports = { createBusySignal, BUSY_STALE_MS }
