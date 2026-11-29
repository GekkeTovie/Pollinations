const fs = require('node:fs')
const path = require('node:path')

const MAX_PREVIEW_BYTES = 10 * 1024 * 1024
const MEDIA_TYPES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
}

// Staged previews cross IPC as data URLs. The payload cap limits previews, not
// attachments: distinguish it from a missing file so the UI can say so.
function readImage(filePath) {
  try {
    const target = String(filePath || '')
    const mediaType = MEDIA_TYPES[path.extname(target).toLowerCase()]
    if (!path.isAbsolute(target) || !mediaType) return null
    const stat = fs.statSync(target)
    if (!stat.isFile()) return null
    if (stat.size > MAX_PREVIEW_BYTES) return { error: 'too-large', maxBytes: MAX_PREVIEW_BYTES }
    return `data:${mediaType};base64,${fs.readFileSync(target).toString('base64')}`
  } catch {
    return null
  }
}

module.exports = { readImage }
