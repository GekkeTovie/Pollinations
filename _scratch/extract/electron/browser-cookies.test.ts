import { expect, test } from 'bun:test'
const { parseCookies } = require('./browser-cookies.cjs')
test('imports Netscape HttpOnly cookies and rejects malformed domains', () => {
  expect(
    parseCookies(
      '# Netscape\n#HttpOnly_.example.com\tTRUE\t/\tTRUE\t2000000000\tsession\tvalue',
    )[0],
  ).toEqual({
    url: 'https://example.com/',
    domain: '.example.com',
    path: '/',
    name: 'session',
    value: 'value',
    httpOnly: true,
    secure: true,
    expirationDate: 2000000000,
  })
  expect(() =>
    parseCookies('[{"domain":"evil.com/@x","name":"s","value":"v"}]'),
  ).toThrow()
})
test('skips partitioned cookies and preserves supported sameSite', () => {
  expect(
    parseCookies(
      JSON.stringify([
        { domain: '.example.com', name: 'a', value: '1', partitionKey: 'x' },
        { domain: 'example.com', name: 'b', value: '2', sameSite: 'lax' },
      ]),
    ),
  ).toHaveLength(1)
})

test('host-only cookies remain host-only, including __Host sessions', () => {
  const [cookie] = parseCookies(
    JSON.stringify([
      {
        domain: 'example.com',
        name: '__Host-session',
        value: 'fixture',
        secure: true,
        path: '/',
        hostOnly: true,
      },
    ]),
  )
  expect(cookie.domain).toBeUndefined()
  expect(cookie.url).toBe('https://example.com/')
})

test('exported session cookies never become persistent from a stale expiry', () => {
  const [cookie] = parseCookies(
    JSON.stringify([
      {
        domain: 'example.com',
        name: 'session',
        value: 'fixture',
        session: true,
        expirationDate: 2000000000,
      },
    ]),
  )
  expect(cookie.expirationDate).toBeUndefined()
})
