import { createHash } from 'node:crypto'
import {
  chmodSync,
  constants,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  unlinkSync,
} from 'node:fs'
import path from 'node:path'

const sameFile = (left: string, right: string): boolean => {
  try {
    return readFileSync(left).equals(readFileSync(right))
  } catch {
    return false
  }
}

/**
 * Keep project credentials in app data, isolated per project. Older builds
 * copied the app-wide settings into every project; remove those inherited
 * copies so a project only has the providers it configured itself.
 */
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
  const projectSource = path.join(
    props.directory,
    '.feature-manager',
    'agent-models.json',
  )
  const sharedSource = path.join(props.userData, '.feature-manager', 'agent-models.json')
  if (existsSync(destination)) {
    if (
      existsSync(sharedSource) &&
      !existsSync(projectSource) &&
      sameFile(destination, sharedSource)
    )
      unlinkSync(destination)
    else return { root }
  }
  if (!existsSync(projectSource)) return { root }
  mkdirSync(destinationDirectory, { recursive: true, mode: 0o700 })
  try {
    copyFileSync(projectSource, destination, constants.COPYFILE_EXCL)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  }
  chmodSync(destination, 0o600)
  return { root }
}
