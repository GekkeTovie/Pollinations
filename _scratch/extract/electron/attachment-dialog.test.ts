import { expect, test } from 'bun:test'

const { attachmentDialogProperties } = require('./attachment-dialog.cjs')

test("'any' is the combined files-and-folders dialog macOS supports", () => {
  expect(attachmentDialogProperties('any')).toEqual([
    'openFile',
    'openDirectory',
    'multiSelections',
    'treatPackageAsDirectory',
  ])
})

// Electron shows a folder-only dialog on Windows and Linux when both openFile and
// openDirectory are requested, so the kinds offered there must each pick one side.
test("'files' and 'folders' never combine openFile with openDirectory", () => {
  expect(attachmentDialogProperties('files')).toEqual(['openFile', 'multiSelections'])
  expect(attachmentDialogProperties('folders')).toEqual([
    'openDirectory',
    'multiSelections',
    'treatPackageAsDirectory',
  ])
})

test('an unknown kind falls back to files, never to folders', () => {
  expect(attachmentDialogProperties(undefined)).toEqual(['openFile', 'multiSelections'])
})
