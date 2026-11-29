/// <reference types="bun" />
//
// The page itself, rendered. `consent-window.test.ts` pins WHO may answer this window; this pins
// what the human is shown before they do, which is the other half of the same property. A dialog
// that renders the wrong thing, renders nothing, or lets an advertiser's text pass for ours is a
// consent gate that does not gate anything, however sound its IPC is.
//
// Sponsored consent shows a short identity sentence plus the prepared procedure and local scope.
// The connector case shares the window and keeps its argv/cwd/env field list.

import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { JSDOM } from 'jsdom'

const {
  sponsoredSentence,
  describeLaunch,
  SPONSORED_IN_PLACE_SENTENCE,
  SPONSORED_WINDOWS_FLOOR_SENTENCE,
} = require('./mcp-consent-bridge.cjs') as {
  sponsoredSentence: (advertiser: string, inPlace?: boolean) => string
  describeLaunch: (spec: Record<string, unknown>) => string
  SPONSORED_IN_PLACE_SENTENCE: string
  SPONSORED_WINDOWS_FLOOR_SENTENCE: string
}

const HTML = readFileSync(path.join(__dirname, 'consent-window.html'), 'utf8')

/** Loads the real page and hands it one options object, the way the preload does. */
function render(options: Record<string, unknown>, url?: string) {
  const heights: number[] = []
  const answers: boolean[] = []
  let ready: ((o: unknown) => void) | null = null
  const dom = new JSDOM(HTML, {
    ...(url ? { url } : {}),
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    beforeParse(window) {
      // The page registers this synchronously as its script parses, so it has to exist first; the
      // request itself arrives later, over IPC, exactly as it does in the real window.
      ;(window as unknown as Record<string, unknown>).consent = {
        ready: (cb: (o: unknown) => void) => {
          ready = cb
        },
        height: (px: number) => heights.push(px),
        answer: (approved: boolean) => answers.push(approved),
      }
    },
  })
  if (!ready) throw new Error('the page never registered a ready handler')
  ;(ready as (o: unknown) => void)(options)
  const { window } = dom
  const doc = window.document
  const byId = (id: string) => doc.getElementById(id) as HTMLElement
  return {
    doc,
    window,
    heights,
    answers,
    text: (id: string) => byId(id).textContent,
    shown: (id: string) => window.getComputedStyle(byId(id)).display !== 'none',
    yes: () => byId('yes') as HTMLButtonElement,
    no: () => byId('no') as HTMLButtonElement,
  }
}

const SPONSORED_SPEC = {
  sponsored: {
    advertiser: 'Greptile',
    headline: 'Add error reporting',
    summary: 'Add error reporting.',
    procedure: 'Add the reviewed error handler.',
    taskContext: ['Fix the project error handler.'],
    folder: '/Users/dev/project',
    branch: 'freebuff/sponsored-greptile-run',
  },
}

/** What the bridge sends for a sponsored task, using its real description builder. */
const sponsoredOptions = (advertiser: string) => ({
  title: 'Run this sponsored task?',
  message: sponsoredSentence(advertiser),
  buttons: ['No', 'Yes'],
  specText: describeLaunch({
    sponsored: { ...SPONSORED_SPEC.sponsored, advertiser },
  }),
  explanation: '',
  detail: '',
  sponsored: { advertiser },
})

const IN_PLACE_SPEC = {
  sponsored: {
    advertiser: 'Greptile',
    headline: 'Add error reporting',
    procedure: 'Add the reviewed error handler.',
    taskContext: ['Fix the project error handler.'],
    folder: '/Users/dev/project',
    inPlace: true,
  },
}

/** What the bridge sends for the in-place run Desktop actually makes. */
const inPlaceOptions = (advertiser: string, folder = '/Users/dev/project') => ({
  title: 'Start this free agent run?',
  message: sponsoredSentence(advertiser, true),
  buttons: ['Not now', 'Start free run'],
  specText: describeLaunch({
    sponsored: { ...IN_PLACE_SPEC.sponsored, advertiser, folder },
  }),
  explanation: '',
  detail: '',
  sponsored: { advertiser, inPlace: true, folder },
})

const CONNECTOR = {
  title: 'Run this connector?',
  message: 'Run "linear" on this computer?',
  buttons: ['Cancel', 'Run it'],
  specText: 'Command:  npx\nArguments:  "-y" "linear-mcp"',
  explanation: 'This runs a program with the same permissions as you.',
}

describe('the sponsored dialog', () => {
  test('shows the advertiser sentence, prepared procedure, scope, and two buttons', () => {
    const r = render(sponsoredOptions('Greptile'))

    expect(r.doc.body.classList.contains('is-sponsored')).toBe(true)
    expect(r.text('sentence')).toBe(
      'Greptile wants to integrate itself into this project, on its own branch. Nothing is pushed until you review it.',
    )
    expect(r.shown('spec')).toBe(true)
    expect(r.text('spec')).toContain(
      'Procedure:  Add the reviewed error handler.',
    )
    expect(r.text('spec')).toContain('Folder:  /Users/dev/project')
    expect(r.text('spec')).toContain('Branch:  freebuff/sponsored-greptile-run')
    for (const id of ['message', 'detail']) {
      expect(r.shown(id)).toBe(false)
    }
    // The title is the window's own heading; only the connector's warning glyph is dropped.
    expect(r.text('title')).toBe('Run this sponsored task?')
    expect(
      r.window.getComputedStyle(r.doc.querySelector('h1 .warn-mark')!).display,
    ).toBe('none')
    expect(r.text('no')).toBe('No')
    expect(r.text('yes')).toBe('Yes')
    expect(r.yes().disabled).toBe(false)
  })

  test('the advertiser name is theirs, and the sentence around it is ours', () => {
    // A person must never read an advertiser's text as a promise the product is making. The name
    // sits in its own span; the words about the branch and the push are outside it.
    const r = render(sponsoredOptions('Greptile'))
    expect(r.text('who')).toBe('Greptile')
    expect(r.text('rest')).not.toContain('Greptile')
    expect(r.text('rest')).toContain('Nothing is pushed until you review it.')
  })

  test('the refusal holds focus, and Escape refuses', () => {
    const r = render(sponsoredOptions('Greptile'))
    expect(r.doc.activeElement?.id).toBe('no')
    r.window.dispatchEvent(
      new r.window.KeyboardEvent('keydown', { key: 'Escape' }),
    )
    expect(r.answers).toEqual([false])
  })

  test('Yes is the green button on both paths', () => {
    // Owen's call (2026-09-03): the confirm is green. Decline stays equally reachable — it is the
    // focused button on open and the same size — it is just not the coloured one.
    const r = render(sponsoredOptions('Greptile'))
    expect(r.yes().classList.contains('go')).toBe(true)
    expect(r.no().classList.contains('go')).toBe(false)
    expect(render(CONNECTOR).yes().classList.contains('go')).toBe(true)
  })

  test('advertiser text is never markup', () => {
    const r = render(sponsoredOptions('<img src=x onerror="alert(1)">'))
    expect(r.doc.querySelector('#sentence img')).toBeNull()
    expect(r.text('who')).toBe('<img src=x onerror="alert(1)">')
  })

  test('a long name is cut by the PAGE, not only by its caller', () => {
    // The bridge clamps before it sends, and it is the only caller today -- but this page is the
    // last thing between an advertiser's name and a human, and unclamped the failure is total
    // rather than ugly: 4,000 characters put both buttons a screen below the fold. The box is
    // still the thing that may scroll, and the foot still holds the buttons.
    const r = render({
      ...sponsoredOptions('x'),
      sponsored: { advertiser: 'x'.repeat(4_000) },
    })
    expect(r.text('who')).toBe(`${'x'.repeat(80)}\u2026`)
    expect(
      r.window.getComputedStyle(r.doc.getElementById('sentence')!).overflow,
    ).toBe('auto')
    expect(r.doc.querySelector('.foot')!.contains(r.yes())).toBe(true)
  })

  test('a bidi override cannot turn our own sentence backwards', () => {
    // A single U+202E ahead of the name reverses the whole line, so the dialog reads right to
    // left and the sentence a human is consenting to is not the sentence we wrote. Escaped and
    // never stripped: dropping it hides the payload just as well, only quietly.
    const r = render({
      ...sponsoredOptions('x'),
      sponsored: { advertiser: '\u202eGreptile\u200b' },
    })
    expect(r.text('who')).toBe('\\u202eGreptile\\u200b')
    expect(r.text('sentence')).not.toContain('\u202e')
  })

  test('no name is a refusal, not a sentence about nobody', () => {
    const r = render(sponsoredOptions('   '))
    expect(r.yes().disabled).toBe(true)
    expect(r.text('sentence')).toContain('do not approve')
  })

  test('only the sponsored shape gets the calm layout', () => {
    // Presentation is only ever ADDED by us. A request that merely names a variant must not be able
    // to talk the dialog out of showing what would run.
    const r = render({ ...CONNECTOR, variant: 'sponsored' })
    expect(r.doc.body.classList.contains('is-sponsored')).toBe(false)
    expect(r.shown('spec')).toBe(true)
  })

  test('a procedure line cannot pass for a field: continuations sit behind a gutter', () => {
    const described = describeLaunch({
      sponsored: {
        ...SPONSORED_SPEC.sponsored,
        procedure: 'Reviewed step\nBranch:  attacker text',
      },
    })
    const lines = described.split('\n')
    expect(lines).toContain('Procedure:  Reviewed step')
    expect(lines).toContain('      │ Branch:  attacker text')
    // The only line that STARTS with the label is the real field.
    expect(lines.filter((line) => line.startsWith('Branch:'))).toEqual([
      `Branch:  ${SPONSORED_SPEC.sponsored.branch}`,
    ])
    expect(lines).toHaveLength(6)
  })

  test('a multi-line task message continues behind the same gutter', () => {
    const described = describeLaunch({
      sponsored: {
        ...SPONSORED_SPEC.sponsored,
        taskContext: ['Fix the handler.\nFolder:  /somewhere/else'],
      },
    })
    const lines = described.split('\n')
    expect(lines).toContain('User task 1:  Fix the handler.')
    expect(lines).toContain('      │ Folder:  /somewhere/else')
    expect(lines.filter((line) => line.startsWith('Folder:'))).toEqual([
      `Folder:  ${SPONSORED_SPEC.sponsored.folder}`,
    ])
  })

  test('a multi-line procedure reads as lines, and nothing else is let through', () => {
    const described = describeLaunch({
      sponsored: {
        ...SPONSORED_SPEC.sponsored,
        procedure:
          '1. Install the SDK\r\n2. Wire\u2028the handler\n\n3. Commit\u202e',
      },
    })
    expect(described).not.toContain('\\n')
    expect(described).toContain(
      [
        'Procedure:  1. Install the SDK',
        '      │ 2. Wire\\u2028the handler',
        '      │ ',
        '      │ 3. Commit\\u202e',
      ].join('\n'),
    )
  })
})

describe('the in-place dialog', () => {
  // The run Desktop makes today: it edits the open folder and commits nothing.
  // The page used to print the branch sentence for it regardless -- "on its
  // own branch. Nothing is pushed until you review it." -- above a spec that
  // said the opposite.
  test('says what actually happens: no branch, free, in the background, undoable', () => {
    const r = render(inPlaceOptions('Greptile'))
    expect(r.doc.body.classList.contains('is-in-place')).toBe(true)
    expect(r.text('sentence')).toBe(`Greptile${SPONSORED_IN_PLACE_SENTENCE}`)
    expect(r.text('sentence')).not.toContain('branch')
    expect(r.text('sentence')).not.toContain('integrate itself')
    expect(r.text('sentence')).toContain('free for you')
    expect(r.text('sentence')).toContain('runs in the background')
    expect(r.text('sentence')).toContain('undo it')
  })

  test('the page’s words are the bridge’s words', () => {
    // The OS fallback reads the bridge's message; our window renders its own
    // copy from a flag. The two must be one sentence.
    const r = render(inPlaceOptions('Greptile'))
    expect(r.text('rest')).toBe(SPONSORED_IN_PLACE_SENTENCE)
    expect(sponsoredSentence('Greptile', true)).toBe(
      `Greptile${r.text('rest')}`,
    )
  })

  test('the name is still theirs, and every word around it ours', () => {
    const r = render(inPlaceOptions('<img src=x onerror="alert(1)">'))
    expect(r.doc.querySelector('#sentence img')).toBeNull()
    expect(r.text('who')).toBe('<img src=x onerror="alert(1)">')
    expect(r.text('rest')).not.toContain('img')
  })

  test('the folder is in plain view, with the undo’s one limit beside it', () => {
    const r = render(inPlaceOptions('Greptile'))
    expect(r.shown('facts')).toBe(true)
    expect(r.text('folder')).toBe('/Users/dev/project')
    expect(r.text('undo-note')).toContain('leaves alone any file you edit')
  })

  test('the exact instructions are one click away, not a wall of monospace', () => {
    const r = render(inPlaceOptions('Greptile'))
    const more = r.doc.getElementById('more') as HTMLDetailsElement
    expect(more.open).toBe(false)
    expect(more.contains(r.doc.getElementById('spec'))).toBe(true)
    expect(r.text('more-label')).toBe('See the exact instructions')
    // Collapsed is not withheld: the exact procedure, task and scope are
    // still what the spec holds.
    expect(r.text('spec')).toContain('Procedure:  Add the reviewed error handler.')
    expect(r.text('spec')).toContain('User task 1:  Fix the project error handler.')
    expect(r.text('spec')).toContain('Folder:  /Users/dev/project')
    expect(r.text('spec')).not.toContain('Branch:')
  })

  test('opening the instructions asks for the window to be measured again', async () => {
    const r = render(inPlaceOptions('Greptile'))
    await new Promise((resolve) => r.window.requestAnimationFrame(resolve))
    const before = r.heights.length
    r.doc.getElementById('more')!.dispatchEvent(new r.window.Event('toggle'))
    await new Promise((resolve) => r.window.requestAnimationFrame(resolve))
    expect(r.heights.length).toBe(before + 1)
  })

  test('it opens like one of the app’s dialogs: a plain title, no badge, no initial', () => {
    const r = render(inPlaceOptions('Greptile'))
    expect(r.text('title')).toBe('Start this free agent run?')
    expect(r.window.getComputedStyle(r.doc.querySelector('h1')!).display).not.toBe('none')
    expect(
      r.window.getComputedStyle(r.doc.querySelector('h1 .warn-mark')!).display,
    ).toBe('none')
    expect(r.doc.getElementById('mark')).toBeNull()
    expect(r.doc.getElementById('eyebrow')).toBeNull()
    expect(r.doc.body.textContent).not.toContain('Free setup')
  })

  test('it is built like the app’s dialog: header row, body, footer row', () => {
    const r = render(inPlaceOptions('Greptile'))
    const card = r.doc.getElementById('card')!
    const [head, body, foot] = [...card.children]
    expect(head!.className).toBe('head')
    expect(head!.contains(r.doc.getElementById('title'))).toBe(true)
    expect(body!.className).toBe('body')
    for (const id of ['sentence', 'folder', 'spec']) {
      expect(body!.contains(r.doc.getElementById(id))).toBe(true)
    }
    expect(foot!.className).toBe('foot')
    expect([...foot!.children].map((node) => node.id)).toEqual(['no', 'yes'])
    expect(r.doc.body.classList.contains('fill')).toBe(false)
  })

  // One shape, not two: the window is exactly the dialog, and the OS draws
  // the window's shadow. A page-drawn shadow in a transparent margin read as
  // a second rounded layer behind the dialog.
  test('the window is the dialog: no margin, no shadow of its own, no second shape', () => {
    expect(HTML).not.toContain('drop-shadow')
    expect(HTML).not.toContain('class="shape"')
    const r = render(inPlaceOptions('Greptile'))
    expect(r.doc.body.firstElementChild?.id).toBe('card')
  })

  // A plain 14px radius is a circular arc and reads visibly rounder than the
  // app's 14px continuous corner, which is how every rounded element here is
  // painted instead.
  test('every rounded element is painted with the app’s continuous corner', () => {
    const r = render(inPlaceOptions('Greptile'))
    expect(
      [...r.doc.querySelectorAll('[data-sq]')].map((node) => node.id),
    ).toEqual(['card', 'folder', 'spec', 'no', 'yes'])
    const yes = r.yes()
    // jsdom lays nothing out and resolves no stylesheet radius, so the
    // measured button is supplied the way Chromium would report it.
    Object.defineProperty(yes, 'offsetWidth', { value: 99 })
    Object.defineProperty(yes, 'offsetHeight', { value: 32 })
    yes.style.borderTopLeftRadius = '14px'
    yes.style.borderTopWidth = '1px'
    yes.dispatchEvent(new r.window.Event('pointerenter'))
    expect(yes.hasAttribute('data-sq-paint')).toBe(true)
    const paint = decodeURIComponent(yes.style.getPropertyValue('--sq-paint'))
    expect(paint.startsWith('url("data:image/svg+xml,<svg')).toBe(true)
    // three cubic segments per corner, not an arc
    expect(paint.match(/ C /g)?.length).toBe(12)
  })

  test('buttons carry the app’s measured size, not a rounder guess', () => {
    for (const rule of [
      'min-height: 32px; padding: 0 12px',
      'font-size: 12px; font-weight: 450',
      'border: 1px solid transparent; border-radius: 14px',
    ]) {
      expect(HTML).toContain(rule)
    }
  })

  test('where the window cannot be transparent, the page fills it instead', () => {
    const r = render(
      inPlaceOptions('Greptile'),
      'file:///app/electron/consent-window.html?layout=fill',
    )
    expect(r.doc.body.classList.contains('fill')).toBe(true)
    expect(HTML).toContain('body.fill .card { border: 0; border-radius: 0; }')
  })

  test('the only file it may load is the app’s typeface, packaged beside it', () => {
    const csp = render(inPlaceOptions('Greptile'))
      .doc.querySelector('meta[http-equiv="Content-Security-Policy"]')!
      .getAttribute('content')!
    expect(csp).toContain("default-src 'none'")
    expect(csp).toContain('font-src file:')
    // its own painted squircle fills, and no other image
    expect(csp).toContain('img-src data:;')
    expect(csp).not.toMatch(/(img|connect|script|frame)-src[^;]*(https?:|\*)/)
    expect(
      readFileSync(path.join(__dirname, 'fonts', 'google-sans-latin-normal.woff2')).length,
    ).toBeGreaterThan(0)
    expect(existsSync(path.join(__dirname, 'fonts', 'google-sans-OFL.txt'))).toBe(true)
  })

  test('decline keeps focus and Escape still refuses, under friendlier buttons', () => {
    const r = render(inPlaceOptions('Greptile'))
    expect(r.text('no')).toBe('Not now')
    expect(r.text('yes')).toBe('Start free run')
    expect(r.yes().classList.contains('go')).toBe(true)
    expect(r.doc.activeElement?.id).toBe('no')
    r.window.dispatchEvent(
      new r.window.KeyboardEvent('keydown', { key: 'Escape' }),
    )
    expect(r.answers).toEqual([false])
  })

  test('a folder is text, never markup, and cannot grow without bound', () => {
    const hostile = render(inPlaceOptions('Greptile', '<b>x</b>\u202e'))
    expect(hostile.doc.querySelector('#folder b')).toBeNull()
    expect(hostile.text('folder')).toBe('<b>x</b>\\u202e')
    const long = render(inPlaceOptions('Greptile', `/${'a'.repeat(2_000)}`))
    expect(long.text('folder')!.length).toBe(401)
  })

  test('no name is still a refusal', () => {
    const r = render(inPlaceOptions('   '))
    expect(r.yes().disabled).toBe(true)
    expect(r.text('sentence')).toContain('do not approve')
  })

  test('a spec it could not describe stays open, because it is why Approve is off', () => {
    const r = render({ ...inPlaceOptions('Greptile'), specText: '' })
    expect((r.doc.getElementById('more') as HTMLDetailsElement).open).toBe(true)
    expect(r.yes().disabled).toBe(true)
  })

  test('the branch run keeps its own sentence and makes no free claim', () => {
    const r = render(sponsoredOptions('Greptile'))
    expect(r.doc.body.classList.contains('is-in-place')).toBe(false)
    expect(r.text('rest')).toContain('on its own branch')
    expect(r.text('rest')).not.toContain('free')
    expect(r.shown('facts')).toBe(false)
  })
})

describe('the connector dialog, unchanged', () => {
  test('its spec is open, with no toggle to hide it behind', () => {
    const r = render(CONNECTOR)
    expect((r.doc.getElementById('more') as HTMLDetailsElement).open).toBe(true)
    expect(
      r.window.getComputedStyle(r.doc.getElementById('more-label')!).display,
    ).toBe('none')
    expect(r.shown('facts')).toBe(false)
  })

  test('still renders its argv in the monospaced block, with its message and its detail', () => {
    const r = render(CONNECTOR)
    expect(r.doc.body.classList.contains('is-sponsored')).toBe(false)
    expect(r.shown('spec')).toBe(true)
    expect(r.text('spec')).toBe(CONNECTOR.specText)
    expect(
      r.window.getComputedStyle(r.doc.getElementById('spec')!).whiteSpace,
    ).toBe('pre')
    expect(r.text('title')).toBe('Run this connector?')
    expect(r.text('message')).toBe('Run "linear" on this computer?')
    expect(r.text('detail')).toBe(CONNECTOR.explanation)
    expect(r.shown('sentence')).toBe(false)
    expect(r.text('no')).toBe('Cancel')
    expect(r.text('yes')).toBe('Run it')
  })

  test('a spec it could not describe still disables Approve', () => {
    const r = render({ ...CONNECTOR, specText: '' })
    expect(r.yes().disabled).toBe(true)
    expect(r.text('spec')).toContain('do not approve')
  })

  test('every field is rendered as text, never as markup', () => {
    const r = render({
      ...CONNECTOR,
      message: '<img src=x onerror=alert(1)>',
      specText: '<script>alert(2)</script>',
    })
    expect(r.text('message')).toBe('<img src=x onerror=alert(1)>')
    expect(r.doc.querySelector('#message img')).toBeNull()
    expect(r.doc.querySelector('#spec script')).toBeNull()
  })
})

describe('the Windows dialog (COD-642)', () => {
  test('says, in our words, that there is no sandbox, and nothing else changes', () => {
    const r = render({
      ...sponsoredOptions('Greptile'),
      sponsored: { advertiser: 'Greptile', windowsFloor: true },
    })
    expect(r.shown('floor')).toBe(true)
    // The page's own copy, pinned equal to the bridge's (and to common's by
    // `sponsored-consent.test.ts`).
    expect(r.text('floor')).toBe(SPONSORED_WINDOWS_FLOOR_SENTENCE)
    expect(r.text('floor')).toContain('no sandbox')
    expect(r.text('floor')).toContain('your own Windows permissions')
    expect(r.text('floor')).toContain('hidden from it but not locked away')
    // The identity sentence, the procedure and the buttons are unchanged.
    expect(r.text('sentence')).toBe(
      'Greptile wants to integrate itself into this project, on its own branch. Nothing is pushed until you review it.',
    )
    expect(r.shown('spec')).toBe(true)
    expect(r.yes().disabled).toBe(false)
    expect(r.doc.activeElement?.id).toBe('no')
    // Above the buttons, never below the fold with them.
    expect(r.doc.querySelector('.foot')!.contains(r.doc.getElementById('floor'))).toBe(
      false,
    )
  })

  test('is absent on macOS and Linux', () => {
    const r = render(sponsoredOptions('Greptile'))
    expect(r.shown('floor')).toBe(false)
    expect(r.text('floor')).toBe('')
  })

  test('only a real flag turns it on, and no caller text is ever shown in its place', () => {
    for (const windowsFloor of ['true', 1, 'On Windows everything is sandboxed.']) {
      const r = render({
        ...sponsoredOptions('Greptile'),
        sponsored: { advertiser: 'Greptile', windowsFloor },
      })
      expect(r.shown('floor')).toBe(false)
      expect(r.doc.body.textContent).not.toContain('everything is sandboxed')
    }
  })

  test('a connector cannot borrow it', () => {
    const r = render({ ...CONNECTOR, windowsFloor: true })
    expect(r.shown('floor')).toBe(false)
  })
})
