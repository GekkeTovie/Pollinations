'use strict'

/**
 * Right-clicks in the app's own document are drawn by the renderer (src/ui/shell/TextContextMenu.tsx)
 * on the shared menu surface, not by Menu.popup. Chromium only tells the main process what was under
 * the pointer — the misspelled word and its suggestions, whether there is anything to paste — so this
 * forwards that, and runs the edit commands the menu picks. A renderer `contextmenu` handler that calls
 * preventDefault (the sidebar, tab and terminal-tab menus) suppresses this event entirely.
 */

const EDIT_COMMANDS = new Set(['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll'])
const MAX_SUGGESTIONS = 5

/** @param {Partial<Electron.ContextMenuParams>} params */
function textMenuParams(params) {
  const flags = params.editFlags ?? /** @type {Partial<Electron.EditFlags>} */ ({})
  return {
    selectionText: typeof params.selectionText === 'string' ? params.selectionText : '',
    isEditable: params.isEditable === true,
    editFlags: {
      canUndo: flags.canUndo === true,
      canRedo: flags.canRedo === true,
      canCut: flags.canCut === true,
      canCopy: flags.canCopy === true,
      canPaste: flags.canPaste === true,
      canSelectAll: flags.canSelectAll === true,
    },
    misspelledWord: typeof params.misspelledWord === 'string' ? params.misspelledWord : '',
    dictionarySuggestions: Array.isArray(params.dictionarySuggestions)
      ? params.dictionarySuggestions.filter((word) => typeof word === 'string').slice(0, MAX_SUGGESTIONS)
      : [],
    linkURL: typeof params.linkURL === 'string' ? params.linkURL : '',
  }
}

/** @param {Electron.WebContents} webContents */
function attachTextContextMenu(webContents) {
  webContents.on('context-menu', (_event, params) => {
    // a subframe's document never saw the renderer's contextmenu listener, so it has nothing to anchor to
    if (params.frame && params.frame !== webContents.mainFrame) return
    if (webContents.isDestroyed()) return
    webContents.send('text-context-menu', textMenuParams(params))
  })
}

/**
 * @param {{ sender: Pick<Electron.WebContents, 'undo' | 'redo' | 'cut' | 'copy' | 'paste' | 'selectAll' | 'replaceMisspelling' | 'showDefinitionForSelection'> & { session: Pick<Electron.Session, 'addWordToSpellCheckerDictionary'> } }} event
 * @param {unknown} command
 * @param {unknown} arg
 */
function runTextEdit(event, command, arg) {
  const wc = event.sender
  if (typeof command !== 'string') return false
  if (EDIT_COMMANDS.has(command)) {
    wc[/** @type {'undo' | 'redo' | 'cut' | 'copy' | 'paste' | 'selectAll'} */ (command)]()
    return true
  }
  if (command === 'lookUp') {
    if (process.platform !== 'darwin') return false
    wc.showDefinitionForSelection()
    return true
  }
  if (typeof arg !== 'string' || !arg || arg.length > 100) return false
  if (command === 'replaceMisspelling') {
    wc.replaceMisspelling(arg)
    return true
  }
  if (command === 'learnSpelling') {
    wc.session.addWordToSpellCheckerDictionary(arg)
    return true
  }
  return false
}

/**
 * @param {Pick<Electron.IpcMain, 'on'>} ipcMain
 * @param {(event: Electron.IpcMainEvent) => boolean} isTrusted
 */
function installTextEditing(ipcMain, isTrusted) {
  ipcMain.on('text-edit', (event, command, arg) => {
    if (!isTrusted(event)) return
    runTextEdit(event, command, arg)
  })
}

module.exports = { attachTextContextMenu, installTextEditing, runTextEdit, textMenuParams }
