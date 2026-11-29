import { describe, expect, test } from 'bun:test'
import { createRequire } from 'node:module'

const { createWindowLoads } = createRequire(import.meta.url)('./window-loads.cjs')

function clock() {
  let time = 1_000
  return { now: () => time, advance: (ms: number) => { time += ms } }
}

describe('window loads', () => {
  test('a window that loaded once says so, and a second load nobody in main started is the page', () => {
    const c = clock()
    const loads = createWindowLoads({ now: c.now })
    const wc = {}
    loads.track(wc, 'main')
    loads.appNavigationStarted(wc)
    expect(loads.info(wc)).toEqual({ windowKind: 'main', windowAgeMs: 0, appLoads: 1, loadInitiator: 'first-load' })
    c.advance(60_000)
    loads.appNavigationStarted(wc)
    expect(loads.info(wc)).toMatchObject({ appLoads: 2, loadInitiator: 'page', previousLoadAgeMs: 60_000, windowAgeMs: 60_000 })
  })

  test('a load main announced is attributed to it, once', () => {
    const loads = createWindowLoads()
    const wc = {}
    loads.track(wc, 'thread')
    loads.appNavigationStarted(wc)
    loads.initiating(wc, 'menu-reload')
    loads.appNavigationStarted(wc)
    expect(loads.info(wc).loadInitiator).toBe('menu-reload')
    // the announcement covers the load it preceded, not every later one
    loads.appNavigationStarted(wc)
    expect(loads.info(wc).loadInitiator).toBe('page')
  })

  test('a reopened main window carries how the one before it closed', () => {
    const c = clock()
    const loads = createWindowLoads({ now: c.now })
    loads.mainClosed('native')
    c.advance(5_000)
    const reopened = {}
    loads.track(reopened, 'main-reopened')
    expect(loads.info(reopened)).toMatchObject({ windowKind: 'main-reopened', mainClosedAgoMs: 5_000, mainCloseSource: 'native' })
    // an ordinary main window does not, even if one closed earlier in the session
    const fresh = {}
    loads.track(fresh, 'main')
    expect(loads.info(fresh).mainCloseSource).toBeUndefined()
  })

  test('an untracked window has no record', () => {
    const loads = createWindowLoads()
    loads.appNavigationStarted({})
    expect(loads.info({})).toBeNull()
  })
})
