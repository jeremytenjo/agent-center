import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

/**
 * How Agent Center starts a project's Electron app for the Electron Preview
 * panel: an npm script that runs Electron, or the Electron binary against the
 * package `main` when no such script exists.
 */
export type ElectronLaunch =
  | { kind: 'npm-script'; script: string; command: string }
  | { kind: 'electron-binary'; main: string }
export type ElectronAppView =
  | { electron: false }
  | {
      electron: true
      name: string
      launch: ElectronLaunch | null
      message: string | null
    }

type Manifest = {
  name?: unknown
  main?: unknown
  scripts?: Record<string, unknown>
  dependencies?: Record<string, unknown>
  devDependencies?: Record<string, unknown>
}

/** Script names tried first, in order, before any other script that runs Electron. */
const preferredScripts = [
  'electron:dev',
  'dev:electron',
  'electron',
  'desktop',
  'start:electron',
  'electron:start',
  'start',
]
const runsElectron = (command: string): boolean =>
  /\belectron(-forge|-vite)?\b/.test(command)

export async function detectElectronApp(props: {
  root: string
}): Promise<ElectronAppView> {
  let manifest: Manifest
  try {
    manifest = JSON.parse(
      await readFile(join(props.root, 'package.json'), 'utf8'),
    ) as Manifest
  } catch {
    return { electron: false }
  }
  const depends = Boolean(
    manifest.dependencies?.electron ?? manifest.devDependencies?.electron,
  )
  if (!depends) return { electron: false }
  const name = typeof manifest.name === 'string' ? manifest.name : 'Electron app'
  const scripts = Object.entries(manifest.scripts ?? {}).filter(
    (entry): entry is [string, string] => typeof entry[1] === 'string',
  )
  const byName = new Map(scripts)
  const preferred = preferredScripts.find((script) => {
    const command = byName.get(script)
    if (command === undefined) return false
    // `desktop` and `electron*` scripts may start Electron through a launcher.
    return runsElectron(command) || script === 'desktop' || script.includes('electron')
  })
  const fallback = scripts.find(([, command]) => runsElectron(command))?.[0]
  const script = preferred ?? fallback
  if (script)
    return {
      electron: true,
      name,
      launch: { kind: 'npm-script', script, command: byName.get(script) ?? '' },
      message: null,
    }
  if (typeof manifest.main === 'string' && manifest.main.trim())
    return {
      electron: true,
      name,
      launch: { kind: 'electron-binary', main: manifest.main },
      message: null,
    }
  return {
    electron: true,
    name,
    launch: null,
    message:
      'Add an npm script that starts Electron (for example "electron:dev": "electron .") or set "main" in package.json.',
  }
}
