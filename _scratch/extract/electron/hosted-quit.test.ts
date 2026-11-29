import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'

// Exercise the actual main-process routing with Electron's window/process effects replaced.
test.each([false, true])(
  'hosted quit uses current activity (busy=%s), not the hidden legacy renderer',
  async (busy) => {
    const source = readFileSync(join(import.meta.dir, 'main.cjs'), 'utf8')
    const start = source.indexOf('let checkingHostedQuit = false')
    const end = source.indexOf('// Menu commands go to the renderer', start)
    const window = {}
    let quit = 0,
      nativePrompts = 0
    const requests: unknown[] = []
    const context = {
      hostedWorkspace: {
        isOpen: () => true,
        checkQuit: async () => ({ window, busy }),
      },
      BrowserWindow: { getFocusedWindow: () => window },
      mainWindow: window,
      quitApp: () => {
        quit++
      },
      // Simulate a stale busy legacy renderer: invoking this would show its native prompt.
      confirmQuit: () => {
        nativePrompts++
        return false
      },
      closeGuard: {
        request: (parent: unknown, kind: string, proceed: () => void) => {
          requests.push({ parent, kind })
          proceed()
        },
      },
    }
    runInNewContext(
      source.slice(start, end) + '\nrequestQuit(); requestQuit();',
      context,
    )
    await new Promise((resolve) => setImmediate(resolve))
    expect(quit).toBe(1)
    expect(nativePrompts).toBe(0)
    expect(requests).toEqual(busy ? [{ parent: window, kind: 'quit' }] : [])
  },
)
