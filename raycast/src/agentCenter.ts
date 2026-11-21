import { getPreferenceValues } from '@raycast/api'
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'

type Project = { name: string; path: string; available: boolean }

export function listProjects(): { projects: Project[] } {
  const directory = join(homedir(), 'Library', 'Application Support', 'agent-center')
  let projects: { name: string; path: string }[] = []
  try {
    const stored = JSON.parse(readFileSync(join(directory, 'projects.json'), 'utf8'))
    if (Array.isArray(stored.projects))
      projects = stored.projects.filter(
        (project: { name?: unknown; path?: unknown }) =>
          typeof project.name === 'string' && typeof project.path === 'string',
      )
  } catch {
    /* A new installation has no registry yet. */
  }
  if (!projects.length) {
    try {
      const legacy = JSON.parse(readFileSync(join(directory, 'project.json'), 'utf8'))
      if (typeof legacy.directory === 'string')
        projects = [{ name: basename(legacy.directory), path: legacy.directory }]
    } catch {
      /* No legacy project. */
    }
  }
  return {
    projects: projects.map((project) => ({
      ...project,
      available: existsSync(join(project.path, '.git')),
    })),
  }
}

export function openAgentCenter(props: { project?: string }): void {
  const configured = getPreferenceValues<{ repository: string }>().repository.trim()
  const repository = configured.startsWith('~/')
    ? join(homedir(), configured.slice(2))
    : configured
  if (!existsSync(join(repository, 'package.json')))
    throw new Error('Set the Agent Center repository path in extension preferences.')
  const args = props.project ? ['--project', props.project] : []
  const child = spawn(
    '/bin/zsh',
    ['-lic', 'npm run desktop -- "$@"', 'agent-center', ...args],
    {
      cwd: repository,
      detached: true,
      stdio: 'ignore',
    },
  )
  child.unref()
}
