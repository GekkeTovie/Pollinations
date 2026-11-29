'use strict'

// Hosted documents never inherit the local renderer's API token, filesystem,
// or generic IPC surface. Browser guests are main-owned; only scoped controls
// and sanitized tab state cross this boundary.
const { contextBridge, ipcRenderer } = require('electron')
const versionArg = process.argv.find((arg) => arg.startsWith('--freebuff-host-version='))
contextBridge.exposeInMainWorld('freebuffHost', Object.freeze({
  protocolVersion: 1,
  nativeAgents: (input) => ipcRenderer.invoke('hosted-workspace:native-agents', input),
  launchId: process.argv.find(arg => arg.startsWith('--freebuff-launch-id='))?.slice('--freebuff-launch-id='.length),
  platform: process.platform,
  appVersion: versionArg?.slice('--freebuff-host-version='.length) ?? '',
  buildSha: process.argv.find(arg => arg.startsWith('--freebuff-build-sha='))?.slice('--freebuff-build-sha='.length),
  nativeProtocolVersion: 3,
  customTitleBar: process.argv.includes('--custom-title-bar=1'),
  ready: () => ipcRenderer.invoke('hosted-workspace:ready'),
  openExternal: (url) => ipcRenderer.invoke('hosted-workspace:open-external', url),
  onTextContextMenu: (callback) => {
    const listener = (_event, params) => callback(params)
    ipcRenderer.on('text-context-menu', listener)
    return () => ipcRenderer.removeListener('text-context-menu', listener)
  },
  textEdit: (command, word) => ipcRenderer.invoke('hosted-workspace:text-edit', command, word),
  runtime: (scope) => ipcRenderer.invoke('hosted-workspace:runtime', scope),
  sitesContext: (scope) => ipcRenderer.invoke('hosted-workspace:sites-context', scope),
  sitesPublish: async (input, onEvent) => {
    const publishId = crypto.randomUUID()
    const listener = (_event, value) => {
      if (value?.publishId === publishId && typeof onEvent === 'function') onEvent(value.event)
    }
    ipcRenderer.on('hosted-workspace:sites-publish-event', listener)
    try {
      return await ipcRenderer.invoke('hosted-workspace:sites-publish', { ...input, publishId })
    } finally {
      ipcRenderer.removeListener('hosted-workspace:sites-publish-event', listener)
    }
  },
  projectBranches: (input) => ipcRenderer.invoke('hosted-workspace:project-branches', input),
  prepareLocalChat: (scope) => ipcRenderer.invoke('hosted-workspace:prepare-chat', scope),
  releaseLocalChat: (scope) => ipcRenderer.invoke('hosted-workspace:release-chat', scope),
  setTheme: (theme, colors) => ipcRenderer.invoke('hosted-workspace:theme', theme, colors),
  appearance: Object.freeze({
    snapshot: () => ipcRenderer.invoke('hosted-workspace:appearance', {}),
    wallpaper: (source) => ipcRenderer.invoke('hosted-workspace:appearance', { source }),
  }),
  elevations: Object.freeze({
    review: () => ipcRenderer.invoke('hosted-workspace:elevations'),
  }),
  // Settings > General > Diagnose. Repairs take only a handle the scan minted, never a path.
  diagnostics: Object.freeze({
    run: (options) => ipcRenderer.invoke('hosted-workspace:diagnose', { operation: 'scan', ...(options ? { options } : {}) }),
    repair: (input) => ipcRenderer.invoke('hosted-workspace:diagnose', {
      operation: 'repair', kind: input?.kind, ...(input?.ref !== undefined ? { ref: input.ref } : {}),
    }),
    undo: (undoRef) => ipcRenderer.invoke('hosted-workspace:diagnose', { operation: 'undo', undoRef }),
  }),
  quit: Object.freeze({
    onRequest: (callback) => {
      const listener = (_event, request) => {
        if (request.kind === 'quit') callback(request.id)
      }
      ipcRenderer.on('close:request', listener)
      ipcRenderer.send('close:ready', true)
      return () => {
        ipcRenderer.removeListener('close:request', listener)
        ipcRenderer.send('close:ready', false)
      }
    },
    answer: (id, accepted) => ipcRenderer.send('close:answer', id, accepted),
  }),
  activity: Object.freeze({
    report: (busy) => ipcRenderer.invoke('hosted-workspace:activity', busy),
  }),
  // The native updater's cards (updater.cjs). Subscribing is what tells native this page shows
  // them; with no subscriber a menu check answers in native dialogs instead.
  updates: Object.freeze({
    pending: () => ipcRenderer.invoke('hosted-workspace:update-pending'),
    action: (action) => ipcRenderer.invoke('hosted-workspace:update-action', action),
    check: () => ipcRenderer.invoke('hosted-workspace:update-check'),
    onCard: (callback) => {
      const listener = (_event, card) => callback(card)
      ipcRenderer.on('hosted-workspace:update-card', listener)
      void ipcRenderer.invoke('hosted-workspace:update-listening', true).catch(() => {})
      let subscribed = true
      return () => {
        if (!subscribed) return
        subscribed = false
        ipcRenderer.removeListener('hosted-workspace:update-card', listener)
        void ipcRenderer.invoke('hosted-workspace:update-listening', false).catch(() => {})
      }
    },
  }),
  // Settings > General > Discord: the Rich Presence switch (discord-presence.cjs); null without presence.
  discordPresence: Object.freeze({
    enabled: () => ipcRenderer.invoke('discord:enabled'),
    setEnabled: (enabled) => ipcRenderer.invoke('discord:setEnabled', enabled === true),
  }),
  // Integrations > Custom: MCP servers on this computer, offered to every chat on the account.
  localMcp: Object.freeze({
    list: () => ipcRenderer.invoke('hosted-workspace:local-mcp', { operation: 'list' }),
    add: (server) => ipcRenderer.invoke('hosted-workspace:local-mcp', { operation: 'add', server }),
    remove: (id) => ipcRenderer.invoke('hosted-workspace:local-mcp', { operation: 'remove', id }),
    setEnabled: (id, enabled) => ipcRenderer.invoke('hosted-workspace:local-mcp', { operation: 'set-enabled', id, enabled }),
  }),
  localConversations: Object.freeze({
    authorize: () => ipcRenderer.invoke('hosted-workspace:local-history-authorize'),
    request: (input) => ipcRenderer.invoke('hosted-workspace:local-history', input),
  }),
  localHistoryPanels: true,
  // Its harnesses branch a forked chat's Claude Code or Codex session (forkSession on harness_start).
  chatFork: true,
  // Its runtime request forks a chat in its own worktree into a new worktree (`fork`, hosted-runtime.ts).
  worktreeFork: true,
  // Its harnesses run a side chat's turns read-only (readOnly on harness_start, read-only.ts).
  sideChat: true,
  // Its Claude harness resumes a rolled-back chat at its kept turn (resumeSessionAt on harness_start).
  claudeRollback: true,
  // Its Codex harness forks a rolled-back chat's thread through its kept turn (resumeSessionAt).
  codexRollback: true,
  // Its Codex harness forks a thread before a running turn (forkBeforeTurnId on harness_start).
  codexForkBeforeTurn: true,
  terminal: Object.freeze({
    request: (input) => ipcRenderer.invoke('hosted-workspace:terminal', input),
  }),
  files: Object.freeze({
    request: (input) => ipcRenderer.invoke('hosted-workspace:files', input),
    reveal: (input) => ipcRenderer.invoke('hosted-workspace:reveal-file', input),
    mediaUrl: (input) => ipcRenderer.invoke('hosted-workspace:media-url', input),
  }),
  git: Object.freeze({
    request: (input) => ipcRenderer.invoke('hosted-workspace:git', input),
    pullRequest: true,
  }),
  // A local Claude Code chat's background tasks and subagents, for the Overview tab.
  tasks: Object.freeze({
    request: (input) => ipcRenderer.invoke('hosted-workspace:tasks', input),
  }),
  // Opens a project or chat folder in a detected app. Paths stay native.
  openIn: Object.freeze({
    targets: () => ipcRenderer.invoke('hosted-workspace:open-targets'),
    open: (input) => ipcRenderer.invoke('hosted-workspace:open-in', input),
  }),
  window: Object.freeze({
    state: () => ipcRenderer.invoke('hosted-workspace:window-state'),
    action: (action) => ipcRenderer.invoke('hosted-workspace:window-action', action),
    onState: (callback) => {
      const listener = (_event, state) => callback(state)
      ipcRenderer.on('hosted-workspace:window-state', listener)
      return () => ipcRenderer.removeListener('hosted-workspace:window-state', listener)
    },
  }),
  shortcuts: Object.freeze({
    setBindings: (bindings) => ipcRenderer.invoke('hosted-workspace:menu-shortcuts', bindings),
    setRecording: (recording) => ipcRenderer.invoke('hosted-workspace:shortcut-recording', recording),
    onCommand: (callback) => {
      const listener = (_event, command) => callback(command)
      ipcRenderer.on('hosted-workspace:menu-command', listener)
      return () => ipcRenderer.removeListener('hosted-workspace:menu-command', listener)
    },
  }),
  browser: Object.freeze({
    snapshot: (scope) => ipcRenderer.invoke('hosted-workspace:browser-snapshot', scope),
    action: (input) => ipcRenderer.invoke('hosted-workspace:browser-action', input),
    data: (input) => ipcRenderer.invoke('hosted-workspace:browser-data', input),
    layout: (input) => ipcRenderer.invoke('hosted-workspace:browser-layout', input),
    onChanged: (callback) => {
      const listener = (_event, value) => callback(value.scope, value.snapshot)
      ipcRenderer.on('hosted-workspace:browser-state', listener)
      return () => ipcRenderer.removeListener('hosted-workspace:browser-state', listener)
    },
    onFocusAddress: (callback) => {
      const listener = (_event, value) => callback(value.scope, value.tabId)
      ipcRenderer.on('hosted-workspace:browser-focus-address', listener)
      return () => ipcRenderer.removeListener('hosted-workspace:browser-focus-address', listener)
    },
  }),
  completeProjectSetup: () => ipcRenderer.invoke('hosted-workspace:project-setup'),
  status: (projectId, trigger) => ipcRenderer.invoke('hosted-workspace:status', projectId, trigger),
  localProjects: Object.freeze({
    pickFolder: () => ipcRenderer.invoke('hosted-workspace:pick-project-folder'),
    create: (input) => ipcRenderer.invoke('hosted-workspace:create-local-project', input),
    forget: (input) => ipcRenderer.invoke('hosted-workspace:forget-local-project', input),
    recentFolders: () => ipcRenderer.invoke('hosted-workspace:recent-project-folders'),
    openRecentFolder: (id) => ipcRenderer.invoke('hosted-workspace:open-recent-project-folder', id),
  }),
  openLocalProject: () => ipcRenderer.invoke('hosted-workspace:enroll'),
  disconnect: (sessionId) => ipcRenderer.invoke('hosted-workspace:disconnect', sessionId),
  signOut: () => ipcRenderer.invoke('hosted-workspace:sign-out'),
  returnToDesktop: () => ipcRenderer.invoke('hosted-workspace:return'),
}))
