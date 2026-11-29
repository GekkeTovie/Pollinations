import { describe, expect, test } from 'bun:test'

const { installDictationPermissions } = require('./dictation-permissions.cjs')

describe('composer microphone boundary', () => {
  test('grants only registered app main-frame audio, and revokes on navigation or close', () => {
    for (const origin of ['http://127.0.0.1:4242', 'https://staging-2-auth.freebuffweb.site']) {
      let check: any, request: any
      let active = true
      const contents = { mainFrame: { url: `${origin}/` }, isDestroyed: () => false }
      installDictationPermissions({
        setPermissionCheckHandler: (handler: any) => { check = handler },
        setPermissionRequestHandler: (handler: any) => { request = handler },
      }, {
        isAppContents: (value: any) => active && value === contents,
        isAppUrl: (url: string) => new URL(url).origin === origin,
      })
      const details = { isMainFrame: true, requestingUrl: `${origin}/workspace`, mediaType: 'audio', mediaTypes: ['audio'] }
      const permission = (value = contents, patch = {}, name = 'media') => {
        let allowed: unknown
        request(value, name, (result: boolean) => { allowed = result }, { ...details, ...patch })
        return allowed
      }
      expect(check(contents, 'media', origin, details)).toBe(true)
      expect(permission()).toBe(true)
      expect(permission(contents, {}, 'clipboard-sanitized-write')).toBe(true)
      expect(check(contents, 'clipboard-sanitized-write', origin, details)).toBe(true)
      expect(permission(contents, { isMainFrame: false }, 'clipboard-sanitized-write')).toBe(false)
      expect(permission(contents, {}, 'clipboard-read')).toBe(false)
      for (const patch of [{ isMainFrame: false }, { requestingUrl: 'https://evil.test' },
        { mediaTypes: ['video'] }, { mediaTypes: ['audio', 'video'] }, { mediaTypes: [] }, { mediaTypes: undefined }])
        expect(permission(contents, patch)).toBe(false)
      expect(permission({ ...contents })).toBe(false)
      expect(permission(contents, {}, 'display-capture')).toBe(false)
      expect(permission(contents, {}, 'geolocation')).toBe(false)
      expect(check(contents, 'media', origin, { ...details, mediaType: 'video' })).toBe(false)
      expect(check(contents, 'media', 'https://evil.test', details)).toBe(false)
      contents.mainFrame.url = 'https://evil.test'
      expect(permission()).toBe(false)
      contents.mainFrame.url = origin
      active = false
      expect(permission()).toBe(false)
      expect(check()).toBe(false)
    }
  })
})
