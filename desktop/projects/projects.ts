import fs from 'node:fs'
import { realpath } from 'node:fs/promises'
import path from 'node:path'

import { readProjectAgentCounts } from '../../src/core/agents/projectAgentCounts/projectAgentCounts'
import { ping } from '../../src/server/agents/runtimeRecovery/utils/supervisorSocket/supervisorSocket'

import { runGitOrThrowSync, runGitSync } from '../../src/core/git/runGit/runGit'

import {
  readProjectConfig,
  updateProjectConfig,
} from '../../src/core/repositories/projectConfig/projectConfig'
import {
  readProjects,
  type Files,
} from '../../src/core/repositories/readProjects/readProjects'
type ProjectInput = Files & { directory: string }

/**
 * The project's logo comes only from `project.logoPath` in its
 * agent-center.config.ts, read through the real config loader (so a config
 * outside the project root, comments, and other keys are handled). Without one,
 * the first `favicon.*` in the project is used as a default.
 */
async function readConfiguredLogoPath(directory: string): Promise<string | undefined> {
  try {
    const result = await readProjectConfig({ root: directory })
    return result.config.project?.logoPath?.trim() || undefined
  } catch {
    return undefined
  }
}

async function findLogoCandidates(props: { directory: string }): Promise<string[]> {
  const paths: string[] = []
  let inspected = 0
  const visit = async (
    directory: string,
    prefix: string,
    depth: number,
  ): Promise<void> => {
    if (depth > 12 || inspected >= 20000) return
    const entries = await fs.promises
      .readdir(directory, { withFileTypes: true })
      .catch(() => [])
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      if (inspected++ >= 20000) break
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory()) {
        if (!['.git', '.agent-center', 'node_modules'].includes(entry.name))
          await visit(
            path.join(directory, entry.name),
            `${prefix}${entry.name}/`,
            depth + 1,
          )
      } else if (
        entry.isFile() &&
        /^favicon\.(png|ico|jpe?g|webp|svg)$/i.test(entry.name)
      ) {
        paths.push(`${prefix}${entry.name}`)
      }
    }
  }
  await visit(props.directory, '', 0)
  return paths
}

async function readFavicon(props: { directory: string; logoPath?: string }) {
  const candidates = props.logoPath
    ? [props.logoPath]
    : await findLogoCandidates({ directory: props.directory })
  const types: Record<string, string> = {
    '.png': 'image/png',
    '.ico': 'image/x-icon',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
  }
  const root = await fs.promises.realpath(props.directory).catch(() => null)
  if (!root) return {}
  for (const candidate of candidates) {
    try {
      const file = await fs.promises.realpath(path.resolve(root, candidate))
      const relative = path.relative(root, file)
      const type = types[path.extname(file).toLowerCase()]
      const info = await fs.promises.stat(file)
      if (
        !relative ||
        relative.startsWith('..' + path.sep) ||
        relative === '..' ||
        path.isAbsolute(relative) ||
        !type ||
        !info.isFile() ||
        info.size > 1024 * 1024
      )
        continue
      const content = await fs.promises.readFile(file)
      return { favicon: `data:${type};base64,${content.toString('base64')}` }
    } catch {
      // Try another candidate when the file disappeared or couldn't be read.
    }
  }
  return {}
}

async function readProjectLogo(props: { directory: string }) {
  const logoPath = await readConfiguredLogoPath(props.directory)
  const image = await readFavicon({ directory: props.directory, logoPath })
  return { ...image, ...(logoPath ? { logoPath } : {}) }
}

async function readProjectCounts(props: { directory: string }) {
  const root = await realpath(props.directory).catch(() => props.directory)
  const supervisorAlive = await ping({ root }).catch(() => false)
  return readProjectAgentCounts({ root, supervisorAlive }).catch(() => ({
    runningCount: 0,
    unreadCount: 0,
  }))
}

/** Decorates registry entries when the project picker needs their logos or agent counts. */
async function listProjects(
  props: Files,
  options: { logos?: boolean; counts?: boolean } = { logos: true },
) {
  const { projects } = readProjects(props)
  return {
    projects: await Promise.all(
      projects.map(async (item) => ({
        ...item,
        ...(item.available && options.logos
          ? await readProjectLogo({ directory: item.path })
          : {}),
        ...(item.available && options.counts
          ? await readProjectCounts({ directory: item.path })
          : {}),
      })),
    ),
  }
}
function registerProject(props: ProjectInput) {
  const directory = fs.realpathSync(props.directory)
  if (!fs.existsSync(path.join(directory, '.git')))
    throw new Error('Choose a Git repository.')
  const existing = readProjects({
    file: props.file,
    legacyFile: props.legacyFile,
  }).projects
  const pinned = existing.find((item) => item.path === directory)?.pinned
  const projects = existing
    .filter((item) => item.path !== directory)
    .map((item) => ({
      name: item.name,
      path: item.path,
      ...(item.pinned ? { pinned: true } : {}),
    }))
  projects.unshift({
    path: directory,
    name: path.basename(directory),
    ...(pinned ? { pinned: true } : {}),
  })
  fs.writeFileSync(props.file, JSON.stringify({ projects }, null, 2))
  return { project: projects[0] }
}
async function setProjectLogoPath(props: ProjectInput & { logoPath: string }) {
  const directory = fs.realpathSync(props.directory)
  const logoPath = props.logoPath
  if (
    !logoPath ||
    path.isAbsolute(logoPath) ||
    logoPath.includes('\\') ||
    logoPath.includes('\0') ||
    logoPath
      .split('/')
      .some(
        (part) =>
          !part ||
          part === '.' ||
          part === '..' ||
          part === '.git' ||
          part === '.agent-center' ||
          part === 'node_modules',
      )
  )
    throw new Error('Choose an image inside the project.')
  const projects = readProjects({
    file: props.file,
    legacyFile: props.legacyFile,
  }).projects
  if (!projects.some((item) => item.path === directory))
    throw new Error('The project is not registered.')
  if (!(await readFavicon({ directory, logoPath })).favicon)
    throw new Error('The selected project image could not be read.')
  await updateProjectConfig({ root: directory, patch: { project: { logoPath } } })
  return { logoPath }
}
function setProjectPinned(props: Files & { directory: string; pinned: boolean }) {
  const projects = readProjects({
    file: props.file,
    legacyFile: props.legacyFile,
  }).projects
  if (!projects.some((item) => item.path === props.directory))
    throw new Error('The project is not registered.')
  fs.writeFileSync(
    props.file,
    JSON.stringify(
      {
        projects: projects.map((item) => ({
          name: item.name,
          path: item.path,
          ...((item.path === props.directory ? props.pinned : item.pinned)
            ? { pinned: true }
            : {}),
        })),
      },
      null,
      2,
    ),
  )
  return { pinned: props.pinned }
}
function removeProject(props: Files & { directory: string }) {
  const projects = readProjects({
    file: props.file,
    legacyFile: props.legacyFile,
  }).projects
  if (!projects.some((item) => item.path === props.directory))
    throw new Error('The project is not registered.')
  fs.writeFileSync(
    props.file,
    JSON.stringify(
      {
        projects: projects
          .filter((item) => item.path !== props.directory)
          .map((item) => ({
            name: item.name,
            path: item.path,
            ...(item.pinned ? { pinned: true } : {}),
          })),
      },
      null,
      2,
    ),
  )
  return { removed: props.directory }
}
/** The create steps in order, so a caller can show them before they run. */
const CREATE_PROJECT_STEPS = [
  { id: 'folder', label: 'Create folder' },
  { id: 'git', label: 'Initialize Git' },
  { id: 'files', label: 'Write starter files' },
  { id: 'commit', label: 'Create first commit' },
  { id: 'register', label: 'Add to Agent Center' },
] as const

const starterFiles = ['README.md', '.gitignore', 'agent-center.config.ts']

function projectCreationGitEnv(): { env: Record<string, string>; isolateEnv: true } {
  const keys = [
    'GIT_CONFIG_GLOBAL',
    'GIT_CONFIG_SYSTEM',
    'GIT_CONFIG_NOSYSTEM',
    'GIT_AUTHOR_NAME',
    'GIT_AUTHOR_EMAIL',
    'GIT_COMMITTER_NAME',
    'GIT_COMMITTER_EMAIL',
  ]
  const env = Object.fromEntries(
    keys.flatMap((key) => {
      const value = process.env[key]
      return value === undefined ? [] : [[key, value]]
    }),
  )
  return { env, isolateEnv: true }
}

function hasProjectCreationCommit(props: { directory: string }): { committed: boolean } {
  return {
    committed: runGitSync({
      root: props.directory,
      args: ['rev-parse', '--verify', 'HEAD'],
      ...projectCreationGitEnv(),
    }).ok,
  }
}

function finishProjectCreation(
  props: ProjectInput & {
    onStep?: (id: 'commit' | 'register') => void
  },
) {
  const root = props.directory
  if (!hasProjectCreationCommit({ directory: root }).committed) {
    props.onStep?.('commit')
    const staged = runGitOrThrowSync({
      root,
      args: ['diff', '--cached', '--name-only', '-z'],
      ...projectCreationGitEnv(),
    })
      .split('\0')
      .filter(Boolean)
    if (
      staged.length !== starterFiles.length ||
      !starterFiles.every((file) => staged.includes(file))
    )
      throw new Error(
        'Stage only the three starter files before retrying the initial commit.',
      )
    runGitOrThrowSync({
      root,
      args: ['commit', '-m', 'Initial commit'],
      ...projectCreationGitEnv(),
    })
  }
  props.onStep?.('register')
  return registerProject(props)
}

function createProject(
  props: ProjectInput & {
    /** Called as each step starts, with the id of a CREATE_PROJECT_STEPS entry. */
    onStep?: (id: (typeof CREATE_PROJECT_STEPS)[number]['id']) => void
    onFolder?: (props: { directory: string }) => void
    onStaged?: (props: { directory: string }) => void
  },
) {
  const directory = path.resolve(props.directory)
  if (fs.existsSync(directory))
    throw new Error('That path already exists. Choose a new folder name.')
  if (
    !['GIT_AUTHOR_IDENT', 'GIT_COMMITTER_IDENT'].every(
      (identity) =>
        runGitSync({
          root: path.dirname(directory),
          args: ['--git-dir', path.join(directory, '.git'), 'var', identity],
          ...projectCreationGitEnv(),
        }).ok,
    )
  )
    throw new Error(
      'Set your Git name and email, then try again. Git uses user.name and user.email for the initial commit.',
    )
  props.onStep?.('folder')
  fs.mkdirSync(directory)
  props.onFolder?.({ directory })
  props.onStep?.('git')
  runGitOrThrowSync({ root: directory, args: ['init'], ...projectCreationGitEnv() })
  props.onStep?.('files')
  fs.writeFileSync(path.join(directory, 'README.md'), `# ${path.basename(directory)}\n`)
  fs.writeFileSync(
    path.join(directory, '.gitignore'),
    ['node_modules/', '.agent-center/', '.env*', ''].join('\n'),
  )
  fs.writeFileSync(
    path.join(directory, 'agent-center.config.ts'),
    [
      `import { defineAgentCenterConfig } from '@agent-center/schemas/define'`,
      '',
      'export default defineAgentCenterConfig({',
      `  features: { path: 'features' },`,
      '})',
      '',
    ].join('\n'),
  )
  runGitOrThrowSync({
    root: directory,
    args: ['add', '--', ...starterFiles],
    ...projectCreationGitEnv(),
  })
  props.onStaged?.({ directory })
  return finishProjectCreation({
    file: props.file,
    legacyFile: props.legacyFile,
    directory,
    onStep: props.onStep,
  })
}
export {
  CREATE_PROJECT_STEPS,
  listProjects,
  readProjects,
  readProjectCounts,
  readProjectLogo,
  registerProject,
  createProject,
  finishProjectCreation,
  hasProjectCreationCommit,
  setProjectLogoPath,
  setProjectPinned,
  removeProject,
}
