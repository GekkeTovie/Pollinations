'use strict'
const fs = require('node:fs')
const path = require('node:path')
const sha = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value) ? value : null
const version = value => typeof value === 'string' && /^[a-zA-Z0-9.+_-]{1,64}$/.test(value) ? value : null
function readBuildSha(file) {
  try { return sha(JSON.parse(fs.readFileSync(file, 'utf8')).commitSha) } catch { return null }
}
function readTransition(file) {
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'))
    return { currentVersion: version(saved.currentVersion), previousVersion: version(saved.previousVersion),
      currentBuildSha: sha(saved.currentBuildSha), previousBuildSha: sha(saved.previousBuildSha) }
  } catch { return {} }
}
function recordTransition(file, currentVersion, currentBuildSha) {
  const previous = readTransition(file)
  const next = previous.currentVersion === currentVersion && previous.currentBuildSha === currentBuildSha
    ? previous : { currentVersion: version(currentVersion), currentBuildSha: sha(currentBuildSha),
      previousVersion: previous.currentVersion ?? null, previousBuildSha: previous.currentBuildSha ?? null }
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
    fs.writeFileSync(file + '.tmp', JSON.stringify(next), { mode: 0o600 })
    fs.renameSync(file + '.tmp', file)
  } catch { /* A diagnostic marker cannot prevent startup. */ }
  return next
}
module.exports = { readBuildSha, readTransition, recordTransition }
