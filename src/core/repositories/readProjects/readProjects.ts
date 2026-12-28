import fs from 'node:fs'
import path from 'node:path'

type Project = {
  /** Stable id the desktop host assigns at registration; names the project's app data folder. */
  id?: string
  name: string
  path: string
  /** Legacy: logos now live only in agent-center.config.ts; ignored on read. */
  logoPattern?: string
  /** Legacy: logos now live only in agent-center.config.ts; ignored on read. */
  logoPath?: string
  pinned?: boolean
}
export type Files = { file: string; legacyFile: string }

export function readProjects(props: Files & { forAuthorization?: boolean }) {
  const read = (file: string) => {
    if (props.forAuthorization) {
      const info = fs.lstatSync(file)
      if (!info.isFile() || info.nlink !== 1 || info.size > 4 * 1024 * 1024)
        throw new Error('Invalid project list.')
    }
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  }
  let projects: Project[] = []
  let useLegacy = !props.forAuthorization
  try {
    const value = read(props.file)
    if (Array.isArray(value?.projects)) {
      useLegacy = false
      projects = value.projects.filter(
        (item: Project) =>
          item && typeof item.path === 'string' && typeof item.name === 'string',
      )
    }
  } catch (error) {
    useLegacy ||= (error as NodeJS.ErrnoException).code === 'ENOENT'
  }
  // The legacy single-project file only seeds a missing list, so removing the last project sticks.
  if (useLegacy && props.legacyFile) {
    try {
      const legacy = read(props.legacyFile)
      if (typeof legacy.directory === 'string')
        projects = [{ path: legacy.directory, name: path.basename(legacy.directory) }]
    } catch {}
  }
  return {
    projects: projects
      .map(({ logoPath: _legacyLogoPath, logoPattern: _legacyLogoPattern, ...item }) => ({
        ...item,
        available:
          path.isAbsolute(item.path) && fs.existsSync(path.join(item.path, '.git')),
      }))
      .sort((a, b) => Number(b.pinned === true) - Number(a.pinned === true)),
  }
}
