import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'

export const NEXT_CONFIG_FILES = [
  'next.config.js',
  'next.config.mjs',
  'next.config.ts',
] as const

export const NEXT_INSPECTOR_MARKER = 'agent-center-next-inspector'

export type NextConfigOverlayState = {
  root: string
  installedPath: string
  backup?: { originalPath: string; backupPath: string }
}

export function findNextConfig(root: string): string | null {
  for (const name of NEXT_CONFIG_FILES) {
    const candidate = join(root, name)
    if (existsSync(candidate)) return candidate
  }
  return null
}

function isManagedConfig(path: string): boolean {
  try {
    return readFileSync(path, 'utf8').includes(NEXT_INSPECTOR_MARKER)
  } catch {
    return false
  }
}

/** Put the generated wrapper in front of the project's Next config for the preview. */
export function installNextConfigOverlay(props: {
  root: string
  wrapperPath: string
}): NextConfigOverlayState {
  const cacheDirectory = join(
    props.root,
    'node_modules',
    '.cache',
    'agent-center',
    'next-inspector',
  )
  mkdirSync(cacheDirectory, { recursive: true })
  const installedPath = join(props.root, 'next.config.mjs')
  if (existsSync(installedPath) && isManagedConfig(installedPath))
    removeNextConfigOverlay({ root: props.root, installedPath })
  const userPath = findNextConfig(props.root)
  let backup: NextConfigOverlayState['backup']
  if (userPath) {
    const backupPath = join(
      cacheDirectory,
      `user-config${userPath.slice(userPath.lastIndexOf('.'))}`,
    )
    renameSync(userPath, backupPath)
    backup = { originalPath: userPath, backupPath }
  }
  const wrapperUrl = `file://${props.wrapperPath.replace(/\\/g, '/')}`
  writeFileSync(
    installedPath,
    `// ${NEXT_INSPECTOR_MARKER}\nexport { default } from ${JSON.stringify(wrapperUrl)};\n`,
  )
  return { root: props.root, installedPath, ...(backup ? { backup } : {}) }
}

/** Restore the project's Next config after the preview stops. */
export function removeNextConfigOverlay(props: NextConfigOverlayState): void {
  if (existsSync(props.installedPath) && isManagedConfig(props.installedPath))
    unlinkSync(props.installedPath)
  if (
    props.backup?.backupPath &&
    props.backup.originalPath &&
    existsSync(props.backup.backupPath) &&
    !existsSync(props.backup.originalPath)
  )
    renameSync(props.backup.backupPath, props.backup.originalPath)
}
