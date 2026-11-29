'use strict'

// Shared by Electron and the Bun broker. Local source builds may use their
// configured loopback pair; packaged apps keep the reviewed hosted pairs only.
function localWorkspaceOrigin(apiOrigin, authOrigin, runningFromSource) {
  if (!runningFromSource) return null
  try {
    const urls = [apiOrigin, authOrigin].map(value => new URL(value))
    for (const url of urls) {
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
          url.pathname !== '/' || url.search || url.hash ||
          !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return null
    }
    return urls[1].origin
  } catch { return null }
}

module.exports = { localWorkspaceOrigin }
