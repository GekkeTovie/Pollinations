/**
 * What the shell reads and kills on Windows quit (windows-process-tree.cjs). Nothing here starts a
 * process: PowerShell and taskkill are injected, so the commands are checked as written and the
 * table parsing and tree walk run on fixed input.
 */

import { describe, expect, test } from 'bun:test'
import { createRequire } from 'node:module'

type Row = { pid: number; ppid: number; created: string }
type Proc = { pid: number; created: string }
type Callback = (error: Error | null, stdout?: string) => void
type Run = (file: string, args: string[], options: { windowsHide: boolean; timeout: number }, callback: Callback) => void

const require_ = createRequire(import.meta.url)
const tree = require_('./windows-process-tree.cjs') as {
  descendantsOf: (rows: Row[], rootPid: number) => Proc[]
  parseProcessTable: (text: string) => Row[]
  snapshotTree: (pid: number, options: { run: Run; env: Record<string, string> }) => Promise<Proc[]>
  killTree: (pid: number, options: { run: Run; env: Record<string, string> }) => Promise<boolean>
  killSurvivors: (processes: Proc[], options: { run: Run; env: Record<string, string> }) => Promise<boolean>
}

const env = { SystemRoot: 'C:\\Windows' }
const decode = (args: string[]) =>
  Buffer.from(args[args.indexOf('-EncodedCommand') + 1]!, 'base64').toString('utf16le')

function recorder(reply: { error?: Error; stdout?: string } = {}) {
  const calls: { file: string; args: string[]; options: { windowsHide: boolean; timeout: number } }[] = []
  const run: Run = (file, args, options, callback) => {
    calls.push({ file, args, options })
    callback(reply.error ?? null, reply.stdout ?? '')
  }
  return { calls, run }
}

describe('descendantsOf', () => {
  // 10 is the orchestrator; 11 a harness CLI under it, 12 its Git Bash, 13 a git under that.
  // 20 is unrelated. 30 claims parent 11 but predates it: a reused pid, not a child.
  const rows: Row[] = [
    { pid: 1, ppid: 0, created: '100' },
    { pid: 10, ppid: 1, created: '200' },
    { pid: 11, ppid: 10, created: '210' },
    { pid: 12, ppid: 11, created: '220' },
    { pid: 13, ppid: 12, created: '230' },
    { pid: 14, ppid: 10, created: '240' },
    { pid: 20, ppid: 1, created: '250' },
    { pid: 30, ppid: 11, created: '150' },
  ]

  test('walks every level under the root and nothing beside it', () => {
    expect(tree.descendantsOf(rows, 10).map((p) => p.pid).sort()).toEqual([11, 12, 13, 14])
  })

  test('keeps creation times, so a later kill can tell a reused pid apart', () => {
    expect(tree.descendantsOf(rows, 10)).toContainEqual({ pid: 12, created: '220' })
  })

  test('skips a child created before its parent', () => {
    expect(tree.descendantsOf(rows, 11).map((p) => p.pid)).not.toContain(30)
  })

  test('a root that is gone has no tree', () => {
    expect(tree.descendantsOf(rows, 99)).toEqual([])
  })

  test('terminates on a self-parented or cyclic table', () => {
    const cyclic: Row[] = [
      { pid: 0, ppid: 0, created: '1' },
      { pid: 5, ppid: 6, created: '10' },
      { pid: 6, ppid: 5, created: '10' },
    ]
    expect(tree.descendantsOf(cyclic, 5).map((p) => p.pid)).toEqual([6])
  })
})

test('parseProcessTable reads PowerShell lines and ignores anything else', () => {
  expect(tree.parseProcessTable('10 1 133700000000000000\r\n\r\nWARNING: x\n11 10 133700000000000001\n')).toEqual([
    { pid: 10, ppid: 1, created: '133700000000000000' },
    { pid: 11, ppid: 10, created: '133700000000000001' },
  ])
})

describe('snapshotTree', () => {
  test('reads the whole table once, through an encoded command, and returns the tree', async () => {
    const { calls, run } = recorder({ stdout: '10 1 200\n11 10 210\n20 1 250\n' })
    expect(await tree.snapshotTree(10, { run, env })).toEqual([{ pid: 11, created: '210' }])
    expect(calls).toHaveLength(1)
    expect(calls[0]!.file).toBe('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')
    expect(calls[0]!.args).toContain('-NonInteractive')
    expect(calls[0]!.options.windowsHide).toBe(true)
    expect(calls[0]!.options.timeout).toBeLessThanOrEqual(2_000)
    expect(decode(calls[0]!.args)).toContain('Get-CimInstance Win32_Process')
  })

  test('a failed read is an empty tree, never a throw', async () => {
    const { run } = recorder({ error: new Error('timed out') })
    expect(await tree.snapshotTree(10, { run, env })).toEqual([])
    const throwing: Run = () => {
      throw new Error('ENOENT')
    }
    expect(await tree.snapshotTree(10, { run: throwing, env })).toEqual([])
  })
})

test('killTree ends the whole tree with taskkill /T /F', async () => {
  const { calls, run } = recorder()
  expect(await tree.killTree(42, { run, env })).toBe(true)
  expect(calls[0]!.file).toBe('C:\\Windows\\System32\\taskkill.exe')
  expect(calls[0]!.args).toEqual(['/PID', '42', '/T', '/F'])
  const failed = recorder({ error: new Error('not found') })
  expect(await tree.killTree(42, { run: failed.run, env })).toBe(false)
})

describe('killSurvivors', () => {
  test('kills only processes whose pid and creation time both still match', async () => {
    const { calls, run } = recorder()
    await tree.killSurvivors(
      [
        { pid: 11, created: '210' },
        { pid: 12, created: '220' },
      ],
      { run, env },
    )
    const script = decode(calls[0]!.args)
    expect(script).toContain("@('11:210','12:220')")
    expect(script).toContain('$_.CreationDate.ToFileTimeUtc()')
    expect(script).toContain('Stop-Process -Id $_.ProcessId -Force')
  })

  test('starts nothing for an empty snapshot, and never embeds anything but digits', async () => {
    const { calls, run } = recorder()
    expect(await tree.killSurvivors([], { run, env })).toBe(false)
    expect(
      await tree.killSurvivors([{ pid: 1, created: "1'); Remove-Item C:\\ -Recurse; ('" }], { run, env }),
    ).toBe(false)
    expect(calls).toHaveLength(0)
  })
})
