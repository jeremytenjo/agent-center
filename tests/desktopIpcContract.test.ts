import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import test from 'node:test'

/**
 * The preloads and the main process name IPC channels by string, so nothing
 * else notices a renamed or missing handler. These checks read the source.
 */

const read = (file: string): string => readFileSync(file, 'utf8')

const desktopFiles = execFileSync(
  'git',
  ['ls-files', '--cached', '--others', '--exclude-standard', 'desktop'],
  { encoding: 'utf8' },
)
  .split('\n')
  .filter((file) => file.endsWith('.ts'))

const preloads = ['desktop/preload.ts', 'desktop/projectWheel/projectWheelPreload.ts']

/** How the renderer calls a channel, and the route mode that answers it. */
const modeOf = { invoke: 'invoke', send: 'send', sendSync: 'sync' } as const

/** Channels the route tables serve, by mode. */
function routeChannels(): Map<string, string> {
  const served = new Map<string, string>()
  for (const file of desktopFiles)
    for (const match of read(file).matchAll(
      /channel:\s*'([^']+)',\s*mode:\s*'(invoke|send|sync)'/g,
    ))
      served.set(match[1]!, match[2]!)
  return served
}

test('every channel a preload calls has a route of the matching mode', () => {
  const served = routeChannels()
  const problems: string[] = []
  for (const preload of preloads)
    for (const match of read(preload).matchAll(
      /ipcRenderer\.(invoke|sendSync|send)\(\s*'([^']+)'/g,
    )) {
      const mode = modeOf[match[1] as keyof typeof modeOf]
      const channel = match[2]!
      if (served.get(channel) !== mode)
        problems.push(`${preload}: ${match[1]} ${channel} has no ${mode} route`)
    }
  assert.deepEqual(problems, [])
})

test('only desktop/ipcRoutes touches ipcMain; handlers live in route tables', () => {
  const offenders = desktopFiles
    .filter((file) => !file.startsWith('desktop/ipcRoutes/'))
    .filter((file) => /\bipcMain\b|\bIpcMain\b/.test(read(file)))
  assert.deepEqual(
    offenders,
    [],
    'Add the handler to its module route table and list the table in registerIpcRoutes.',
  )
})
