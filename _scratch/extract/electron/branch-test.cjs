// Entry point only for the downloadable branch test app. Keep its data out of the release profile.
const { app } = require('electron')
const { mkdirSync } = require('node:fs')
const { homedir } = require('node:os')
const { join } = require('node:path')

const profileDir = join(homedir(), '.config', 'freebuff-desktop-git-bash-test')
mkdirSync(profileDir, { recursive: true })
process.env.FREEBUFF_DESKTOP_STATE_PATH = join(profileDir, 'state.json')
process.env.FREEBUFF_DISABLE_UPDATE_CHECK = '1'
const userData = join(profileDir, 'electron')
mkdirSync(userData, { recursive: true })
app.setPath('userData', userData)
require('./main.cjs')
