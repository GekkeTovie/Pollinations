'use strict'
/** Normalize explicitly selected cookie imports without widening their scope. */
function parseCookies(text) {
  const values = text.trim().startsWith('[')
    ? JSON.parse(text)
    : text
        .split(/\r?\n/)
        .filter(
          (line) =>
            line && (!line.startsWith('#') || line.startsWith('#HttpOnly_')),
        )
        .map((line) => {
          const [
            domain,
            includeSubdomains,
            path,
            secure,
            expirationDate,
            name,
            value,
          ] = line.replace(/^#HttpOnly_/, '').split('\t')
          return {
            domain,
            hostOnly: includeSubdomains !== 'TRUE',
            path,
            secure: secure === 'TRUE',
            expirationDate: Number(expirationDate) || undefined,
            name,
            value,
            httpOnly: line.startsWith('#HttpOnly_'),
          }
        })
  if (!Array.isArray(values) || values.length > 10000)
    throw new Error('Invalid cookie export.')
  return values
    .filter(
      (c) =>
        c &&
        typeof c.domain === 'string' &&
        typeof c.name === 'string' &&
        typeof c.value === 'string' &&
        !c.partitionKey,
    )
    .map((c) => {
      const domain = c.domain.replace(/^\./, '')
      if (!/^[a-z0-9.-]+$/i.test(domain))
        throw new Error('Invalid cookie domain.')
      return {
        url: `${c.secure ? 'https' : 'http'}://${domain}${c.path?.startsWith('/') ? c.path : '/'}`,
        ...(c.hostOnly === false ||
        (c.hostOnly !== true && c.domain.startsWith('.'))
          ? { domain: c.domain }
          : {}),
        path: c.path?.startsWith('/') ? c.path : '/',
        name: c.name,
        value: c.value,
        secure: !!c.secure,
        httpOnly: !!c.httpOnly,
        ...(c.session !== true &&
        typeof c.expirationDate === 'number' &&
        Number.isFinite(c.expirationDate) &&
        c.expirationDate > 0
          ? { expirationDate: c.expirationDate }
          : {}),
        ...(['unspecified', 'no_restriction', 'lax', 'strict'].includes(
          c.sameSite,
        )
          ? { sameSite: c.sameSite }
          : {}),
      }
    })
}
module.exports = { parseCookies }
