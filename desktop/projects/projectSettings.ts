import { createHash } from 'node:crypto'
import { chmodSync, constants, copyFileSync, existsSync, mkdirSync } from 'node:fs'
import path from 'node:path'

/** Keep project credentials in app data, and seed them once without replacing existing settings. */
export function prepareProjectSettings(props: { userData: string; directory: string }): {
  root: string
} {
  const root = path.join(
    props.userData,
    'project-settings',
    createHash('sha256').update(props.directory).digest('hex'),
  )
  const destinationDirectory = path.join(root, '.feature-manager')
  const destination = path.join(destinationDirectory, 'agent-models.json')
  if (existsSync(destination)) return { root }
  const source = [
    path.join(props.directory, '.feature-manager', 'agent-models.json'),
    path.join(props.userData, '.feature-manager', 'agent-models.json'),
  ].find((candidate) => existsSync(candidate))
  if (!source) return { root }
  mkdirSync(destinationDirectory, { recursive: true, mode: 0o700 })
  try {
    copyFileSync(source, destination, constants.COPYFILE_EXCL)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  }
  chmodSync(destination, 0o600)
  return { root }
}
