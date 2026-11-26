import fs from 'node:fs'
import path from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'

import { updateProjectConfig } from '../../src/core/repositories/projectConfig/projectConfig'
type Project = {
  name: string
  path: string
  logoPattern?: string
  logoPath?: string
  pinned?: boolean
}
type Files = { file: string; legacyFile: string }
type ProjectInput = Files & { directory: string }

const defaultLogoPattern = '**/**/favicon.*'

function readLogoPathFromConfig(directory: string): string | undefined {
  try {
    const configPath = path.join(directory, 'agent-center.config.ts')
    if (!fs.existsSync(configPath)) return undefined
    const source = fs.readFileSync(configPath, 'utf8')
    const match = source.match(/logoPath:\s*(['"])([^'"]+)\1/)
    return match?.[2]
  } catch {
    return undefined
  }
}

function validateLogoPattern(props: { pattern: string }): { pattern: string } {
  const pattern = props.pattern.trim() || defaultLogoPattern
  if (pattern.length > 256 || pattern.includes('\0'))
    throw new Error('Use a pattern of at most 256 characters.')
  if (pattern.startsWith('regex:')) {
    try {
      new RegExp(pattern.slice(6), 'i')
    } catch {
      throw new Error('Enter a valid regular expression after regex:.')
    }
  } else if (
    path.isAbsolute(pattern) ||
    pattern.includes('\\') ||
    pattern
      .split('/')
      .some((part) => part === '..' || part === '.git' || part === '.agent-center')
  ) {
    throw new Error('Use a project-relative pattern without parent folders.')
  }
  return { pattern }
}

function findLogoCandidates(props: { directory: string; pattern: string }): {
  paths: string[]
} {
  const paths: string[] = []
  let inspected = 0
  const visit = (directory: string, prefix: string, depth: number): void => {
    if (depth > 12 || inspected >= 20000) return
    let entries: fs.Dirent[]
    try {
      entries = fs
        .readdirSync(directory, { withFileTypes: true })
        .sort((a, b) => a.name.localeCompare(b.name))
    } catch {
      return
    }
    entries.forEach((entry) => {
      if (inspected++ >= 20000 || entry.isSymbolicLink()) return
      if (entry.isDirectory()) {
        if (!['.git', '.agent-center', 'node_modules'].includes(entry.name))
          visit(path.join(directory, entry.name), `${prefix}${entry.name}/`, depth + 1)
      } else if (entry.isFile() && /\.(png|ico|jpe?g|webp|svg)$/i.test(entry.name))
        paths.push(`${prefix}${entry.name}`)
    })
  }
  visit(props.directory, '', 0)
  if (props.pattern.startsWith('regex:')) {
    const result = spawnSync(
      process.execPath,
      [
        '-e',
        `const fs=require('node:fs');const x=JSON.parse(fs.readFileSync(0,'utf8'));const r=new RegExp(x.pattern,'i');process.stdout.write(JSON.stringify(x.paths.filter(p=>r.test(p))));`,
      ],
      {
        input: JSON.stringify({ pattern: props.pattern.slice(6), paths }),
        encoding: 'utf8',
        timeout: 1500,
        maxBuffer: 8 * 1024 * 1024,
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      },
    )
    try {
      return { paths: result.status === 0 ? JSON.parse(result.stdout) : [] }
    } catch {
      return { paths: [] }
    }
  }
  let expression = '^'
  const parts = props.pattern.split('/')
  parts.forEach((part, index) => {
    if (part === '**') expression += index < parts.length - 1 ? '(?:[^/]+/)*' : '.*'
    else {
      expression += part
        .split('')
        .map((character) =>
          character === '*'
            ? '[^/]*'
            : character === '?'
              ? '[^/]'
              : character.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
        )
        .join('')
      if (index < parts.length - 1) expression += '/'
    }
  })
  const matcher = new RegExp(`${expression}$`, 'i')
  return { paths: paths.filter((candidate) => matcher.test(candidate)) }
}

function readFavicon(props: {
  directory: string
  logoPattern?: string
  logoPath?: string
}) {
  let pattern = defaultLogoPattern
  try {
    pattern = validateLogoPattern({
      pattern:
        typeof props.logoPattern === 'string' ? props.logoPattern : defaultLogoPattern,
    }).pattern
  } catch {
    /* Invalid saved settings use the default. */
  }
  const candidates = props.logoPath
    ? [props.logoPath]
    : findLogoCandidates({ directory: props.directory, pattern }).paths
  const types: Record<string, string> = {
    '.png': 'image/png',
    '.ico': 'image/x-icon',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
  }
  const favicon = candidates
    .map((candidate) => {
      try {
        const root = fs.realpathSync(props.directory)
        const file = fs.realpathSync(path.resolve(root, candidate))
        const relative = path.relative(root, file)
        const type = types[path.extname(file).toLowerCase()]
        if (
          !relative ||
          relative.startsWith('..' + path.sep) ||
          relative === '..' ||
          path.isAbsolute(relative) ||
          !type ||
          fs.statSync(file).size > 1024 * 1024
        )
          return undefined
        return `data:${type};base64,${fs.readFileSync(file).toString('base64')}`
      } catch {
        return undefined
      }
    })
    .find(Boolean)
  return favicon ? { favicon } : {}
}

function readProjects(props: Files) {
  let projects: Project[] = []
  let saved = false
  try {
    const value = JSON.parse(fs.readFileSync(props.file, 'utf8'))
    if (Array.isArray(value.projects)) {
      saved = true
      projects = value.projects.filter(
        (item: Project) => typeof item.path === 'string' && typeof item.name === 'string',
      )
    }
  } catch {}
  // The legacy single-project file only seeds a missing list, so removing the last project sticks.
  if (!saved && props.legacyFile) {
    try {
      const legacy = JSON.parse(fs.readFileSync(props.legacyFile, 'utf8'))
      if (typeof legacy.directory === 'string')
        projects = [{ path: legacy.directory, name: path.basename(legacy.directory) }]
    } catch {}
  }
  return {
    projects: projects
      .map((item) => {
        const logoPath = readLogoPathFromConfig(item.path) ?? item.logoPath
        return {
          ...item,
          ...(logoPath ? { logoPath } : {}),
          available: fs.existsSync(path.join(item.path, '.git')),
          ...readFavicon({
            directory: item.path,
            logoPattern: item.logoPattern,
            logoPath,
          }),
        }
      })
      .sort((a, b) => Number(b.pinned === true) - Number(a.pinned === true)),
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
  const logoPattern = existing.find((item) => item.path === directory)?.logoPattern
  const logoPath = existing.find((item) => item.path === directory)?.logoPath
  const pinned = existing.find((item) => item.path === directory)?.pinned
  const projects = existing
    .filter((item) => item.path !== directory)
    .map((item) => ({
      name: item.name,
      path: item.path,
      ...(item.logoPattern ? { logoPattern: item.logoPattern } : {}),
      ...(item.logoPath ? { logoPath: item.logoPath } : {}),
      ...(item.pinned ? { pinned: true } : {}),
    }))
  projects.unshift({
    path: directory,
    name: path.basename(directory),
    ...(logoPattern ? { logoPattern } : {}),
    ...(logoPath ? { logoPath } : {}),
    ...(pinned ? { pinned: true } : {}),
  })
  fs.writeFileSync(props.file, JSON.stringify({ projects }, null, 2))
  return { project: projects[0] }
}
function setProjectLogoPattern(props: ProjectInput & { pattern: string }) {
  const pattern = validateLogoPattern({ pattern: props.pattern }).pattern
  const directory = fs.realpathSync(props.directory)
  const projects = readProjects({
    file: props.file,
    legacyFile: props.legacyFile,
  }).projects
  if (!projects.some((item) => item.path === directory))
    throw new Error('The project is not registered.')
  if (!readFavicon({ directory, logoPattern: pattern }).favicon)
    throw new Error('No readable project image matches this pattern.')
  fs.writeFileSync(
    props.file,
    JSON.stringify(
      {
        projects: projects.map((item) => ({
          name: item.name,
          path: item.path,
          ...(item.pinned ? { pinned: true } : {}),
          ...(item.path === directory
            ? { logoPattern: pattern }
            : item.logoPattern
              ? { logoPattern: item.logoPattern }
              : {}),
          ...(item.path !== directory && item.logoPath
            ? { logoPath: item.logoPath }
            : {}),
        })),
      },
      null,
      2,
    ),
  )
  return { pattern }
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
  if (!readFavicon({ directory, logoPath }).favicon)
    throw new Error('The selected project image could not be read.')
  await updateProjectConfig({ root: directory, patch: { project: { logoPath } } })
  fs.writeFileSync(
    props.file,
    JSON.stringify(
      {
        projects: projects.map((item) => ({
          name: item.name,
          path: item.path,
          ...(item.pinned ? { pinned: true } : {}),
          ...(item.path === directory
            ? {}
            : {
                ...(item.logoPath ? { logoPath: item.logoPath } : {}),
                ...(item.logoPattern ? { logoPattern: item.logoPattern } : {}),
              }),
        })),
      },
      null,
      2,
    ),
  )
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
          ...(item.logoPath ? { logoPath: item.logoPath } : {}),
          ...(item.logoPattern ? { logoPattern: item.logoPattern } : {}),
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
            ...(item.logoPath ? { logoPath: item.logoPath } : {}),
            ...(item.logoPattern ? { logoPattern: item.logoPattern } : {}),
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
] as const

function createProject(
  props: ProjectInput & {
    /** Called as each step starts, with the id of a CREATE_PROJECT_STEPS entry. */
    onStep?: (id: (typeof CREATE_PROJECT_STEPS)[number]['id']) => void
  },
) {
  const directory = path.resolve(props.directory)
  if (fs.existsSync(directory))
    throw new Error('That path already exists. Choose a new folder name.')
  try {
    execFileSync('git', ['var', 'GIT_AUTHOR_IDENT'], { stdio: 'pipe' })
  } catch {
    throw new Error('Configure your Git name and email before creating a project.')
  }
  props.onStep?.('folder')
  fs.mkdirSync(directory)
  props.onStep?.('git')
  execFileSync('git', ['init', directory], { stdio: 'pipe' })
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
  execFileSync(
    'git',
    ['-C', directory, 'add', 'README.md', '.gitignore', 'agent-center.config.ts'],
    { stdio: 'pipe' },
  )
  props.onStep?.('commit')
  execFileSync('git', ['-C', directory, 'commit', '-m', 'Initial commit'], {
    stdio: 'pipe',
  })
  return registerProject({ file: props.file, legacyFile: props.legacyFile, directory })
}
export {
  CREATE_PROJECT_STEPS,
  readProjects,
  registerProject,
  createProject,
  setProjectLogoPattern,
  setProjectLogoPath,
  setProjectPinned,
  removeProject,
}
