import { describe, expect, mock, test } from 'bun:test'
import { createRequire } from 'node:module'

const require_ = createRequire(import.meta.url)
const { runTextEdit, textMenuParams } = require_('./text-context-menu.cjs') as {
  runTextEdit: (event: unknown, command: unknown, arg?: unknown) => boolean
  textMenuParams: (params: Record<string, unknown>) => Record<string, unknown>
}

function sender() {
  const calls: string[] = []
  const record = (name: string) => mock((arg?: string) => void calls.push(arg === undefined ? name : `${name}:${arg}`))
  return {
    calls,
    event: {
      sender: {
        undo: record('undo'),
        redo: record('redo'),
        cut: record('cut'),
        copy: record('copy'),
        paste: record('paste'),
        selectAll: record('selectAll'),
        replaceMisspelling: record('replaceMisspelling'),
        showDefinitionForSelection: record('lookUp'),
        session: { addWordToSpellCheckerDictionary: record('learn') },
      },
    },
  }
}

describe('runTextEdit', () => {
  test('runs the edit commands the menu offers', () => {
    const { event, calls } = sender()
    for (const command of ['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll']) {
      expect(runTextEdit(event, command)).toBe(true)
    }
    expect(calls).toEqual(['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll'])
  })

  test('spelling fixes need a word', () => {
    const { event, calls } = sender()
    expect(runTextEdit(event, 'replaceMisspelling', 'the')).toBe(true)
    expect(runTextEdit(event, 'learnSpelling', 'freebuff')).toBe(true)
    expect(runTextEdit(event, 'replaceMisspelling', '')).toBe(false)
    expect(runTextEdit(event, 'learnSpelling', 42)).toBe(false)
    expect(runTextEdit(event, 'learnSpelling', 'x'.repeat(101))).toBe(false)
    expect(calls).toEqual(['replaceMisspelling:the', 'learn:freebuff'])
  })

  test('refuses anything else the renderer names', () => {
    const { event, calls } = sender()
    for (const command of ['delete', 'reload', 'openDevTools', 'session', 'constructor', '__proto__', 7, null]) {
      expect(runTextEdit(event, command, 'x')).toBe(false)
    }
    expect(calls).toEqual([])
  })
})

describe('textMenuParams', () => {
  test('keeps only what the renderer draws from, with safe defaults', () => {
    expect(
      textMenuParams({
        selectionText: 'hi',
        isEditable: true,
        editFlags: { canCopy: true, canPaste: true, canEditRichly: true },
        misspelledWord: 'teh',
        dictionarySuggestions: ['the', 'ten', 'tea', 'tee', 'toe', 'tie'],
        linkURL: 'https://example.com',
        srcURL: 'https://example.com/a.png',
        frame: {},
      }),
    ).toEqual({
      selectionText: 'hi',
      isEditable: true,
      editFlags: { canUndo: false, canRedo: false, canCut: false, canCopy: true, canPaste: true, canSelectAll: false },
      misspelledWord: 'teh',
      dictionarySuggestions: ['the', 'ten', 'tea', 'tee', 'toe'],
      linkURL: 'https://example.com',
    })
    expect(textMenuParams({})).toEqual({
      selectionText: '',
      isEditable: false,
      editFlags: { canUndo: false, canRedo: false, canCut: false, canCopy: false, canPaste: false, canSelectAll: false },
      misspelledWord: '',
      dictionarySuggestions: [],
      linkURL: '',
    })
  })
})
