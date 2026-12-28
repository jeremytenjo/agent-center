import { createHash } from 'node:crypto'
import {
  chmodSync,
  constants,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
} from 'node:fs'
import path from 'node:path'

import { migrateLocalProjectData } from '../../src/core/storage/migrateProjectData/migrateProjectData'
import {
  forgetProjectStorageState,
  projectDataDirectory,
  projectSettingsRoot,
} from '../../src/core/storage/projectDataDirectory/projectDataDirectory'
import { runningAgentReason } from '../hostUpdater/hostUpdater'
import { ensureProjectIds } from './projectRegistry'

/** Copies a file only when the destination is missing, never replacing newer settings. */
function copyMissing(props: { source: string; destination: string }): void {
  if (existsSync(props.destination) || !existsSync(props.source)) return
  mkdirSync(path.dirname(props.destination), { recursive: true, mode: 0o700 })
  try {
    copyFileSync(props.source, props.destination, constants.COPYFILE_EXCL)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  }
  chmodSync(props.destination, 0o600)
}

/**
 * Prepares a project's storage before its server starts. Every registered
 * project gets an id; its private settings and machine-local data live in the
 * app data folder named by that id. Settings from the old path-hash folder and
 * data from the project's old `.agent-center/` folder move there once.
 */
export async function prepareProjectSettings(props: {
  userData: string
  directory: string
  /**
   * Whether this build moves the project's old `.agent-center/` data. Only the
   * Agent Center build does, so a Preview running newer code never moves data
   * an older Agent Center still uses.
   */
  moveData?: boolean
}): Promise<{ root: string }> {
  const files = {
    file: path.join(props.userData, 'projects.json'),
    legacyFile: path.join(props.userData, 'project.json'),
  }
  ensureProjectIds(files)
  const scope = {
    root: props.directory,
    userDataDirectory: props.userData,
    projectsFile: files.file,
  }
  const root = projectSettingsRoot(scope)
  const dataDirectory = projectDataDirectory({ ...scope, legacy: false })
  // A root inside app data (the global settings root) already keeps its data there.
  if (dataDirectory === path.join(path.resolve(props.directory), '.agent-center'))
    return { root }
  const settings = path.join(root, '.agent-center')
  const hashed = path.join(
    props.userData,
    'project-settings',
    createHash('sha256').update(props.directory).digest('hex'),
    '.agent-center',
  )
  try {
    if (!existsSync(settings) && existsSync(hashed)) {
      mkdirSync(root, { recursive: true, mode: 0o700 })
      cpSync(hashed, settings, { recursive: true })
    }
    copyMissing({
      source: path.join(props.directory, '.agent-center', 'agent-models.json'),
      destination: path.join(settings, 'agent-models.json'),
    })
    // Agents running in the project (in either build) keep its data where it is
    // until a later start finds them idle.
    if (props.moveData !== false && !runningAgentReason({ roots: [props.directory] })) {
      await migrateLocalProjectData({ root: props.directory, dataDirectory })
      forgetProjectStorageState()
    }
  } catch (error) {
    // The project still opens; the next start tries again.
    console.warn('Could not move project data into app data', error)
  }
  return { root }
}
