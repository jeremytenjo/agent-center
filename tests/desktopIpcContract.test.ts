import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import test from 'node:test'

/**
 * The preload and the main process name IPC channels by string, so nothing
 * else notices a renamed or missing handler. These checks read the source.
 */

const read = (file: string): string => readFileSync(file, 'utf8')

const desktopFiles = execFileSync(
  'git',
  ['ls-files', '--cached', '--others', '--exclude-standard', 'desktop'],
  { encoding: 'utf8' },
)
  .split('\n')
  .filter((file) => file.endsWith('.ts') && file !== 'desktop/preload.ts')

/** Channels the main process serves, by how the renderer must call them. */
function servedChannels(): { invoke: Set<string>; send: Set<string> } {
  const served = { invoke: new Set<string>(), send: new Set<string>() }
  for (const file of desktopFiles) {
    const source = read(file)
    for (const match of source.matchAll(/ipcMain\.(handle|on)\(\s*'([^']+)'/g))
      served[match[1] === 'handle' ? 'invoke' : 'send'].add(match[2]!)
    for (const match of source.matchAll(
      /channel:\s*'([^']+)',\s*mode:\s*'(invoke|send)'/g,
    ))
      served[match[2] as 'invoke' | 'send'].add(match[1]!)
  }
  return served
}

test('every channel the preload calls has a handler of the matching kind', () => {
  const served = servedChannels()
  const preload = read('desktop/preload.ts')
  const missing: string[] = []
  for (const match of preload.matchAll(/ipcRenderer\.(invoke|send)\(\s*'([^']+)'/g)) {
    const kind = match[1] as 'invoke' | 'send'
    if (!served[kind].has(match[2]!)) missing.push(`${kind} ${match[2]}`)
  }
  assert.deepEqual(missing, [])
})

test('main.ts serves no IPC itself; handlers live in their modules', () => {
  assert.doesNotMatch(
    read('desktop/main.ts'),
    /ipcMain\.(handle|on|once)\(/,
    'Add the handler to its module route table and list it in registerIpcRoutes.',
  )
})
