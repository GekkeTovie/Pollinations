'use strict'

/** Composer microphone access belongs only to a registered top-level app page.
 * Browser/preview guests retain their own permission policy and partition. */
function installDictationPermissions(session, { isAppContents, isAppUrl }) {
  const trusted = (contents, details) => {
    try {
      return !!contents && isAppContents(contents) && !contents.isDestroyed?.() &&
        details?.isMainFrame === true && isAppUrl(contents.mainFrame.url) &&
        isAppUrl(details.requestingUrl)
    } catch { return false }
  }
  session.setPermissionCheckHandler((contents, permission, origin, details) =>
    trusted(contents, details) && isAppUrl(origin) &&
    (permission === 'clipboard-sanitized-write' ||
      (permission === 'media' && details?.mediaType === 'audio')))
  session.setPermissionRequestHandler((contents, permission, callback, details) => {
    callback(trusted(contents, details) && (permission === 'clipboard-sanitized-write' ||
      (permission === 'media' &&
      Array.isArray(details.mediaTypes) && details.mediaTypes.length === 1 &&
      details.mediaTypes[0] === 'audio')))
  })
}

module.exports = { installDictationPermissions }
