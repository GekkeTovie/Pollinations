// Properties for the paperclip's native open dialog. macOS can select files and
// folders in one dialog. Windows and Linux cannot: Electron documents that asking
// for both there shows a FOLDER-only picker, which is how "Attach files or folder"
// came to attach only folders on Windows. So the renderer asks for 'any' (the
// combined dialog) only on macOS, and offers files and folders as separate menu
// items everywhere else.
const PROPERTIES = {
  any: ['openFile', 'openDirectory', 'multiSelections', 'treatPackageAsDirectory'],
  files: ['openFile', 'multiSelections'],
  folders: ['openDirectory', 'multiSelections', 'treatPackageAsDirectory'],
}

function attachmentDialogProperties(kind) {
  return PROPERTIES[kind] ?? PROPERTIES.files
}

module.exports = { attachmentDialogProperties }
