import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
type Project = { name: string; path: string }
type Files = { file: string; legacyFile: string }
type ProjectInput = Files & { directory: string }

function readFavicon(props: { directory: string }) {
  let configured
  try {
    configured = JSON.parse(
      fs.readFileSync(path.join(props.directory, 'app.json'), 'utf8'),
    ).expo?.web?.favicon
  } catch {}
  const candidates = [
    configured,
    'public/favicon.ico',
    'public/favicon.png',
    'public/favicon.svg',
    'app/favicon.ico',
    'app/favicon.png',
    'src/app/favicon.ico',
    'favicon.ico',
    'favicon.png',
    'favicon.svg',
    'assets/images/favicon.png',
  ].filter((value) => typeof value === 'string')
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
  try {
    const value = JSON.parse(fs.readFileSync(props.file, 'utf8'))
    if (Array.isArray(value.projects))
      projects = value.projects.filter(
        (item: Project) => typeof item.path === 'string' && typeof item.name === 'string',
      )
  } catch {}
  if (!projects.length && props.legacyFile) {
    try {
      const legacy = JSON.parse(fs.readFileSync(props.legacyFile, 'utf8'))
      if (typeof legacy.directory === 'string')
        projects = [{ path: legacy.directory, name: path.basename(legacy.directory) }]
    } catch {}
  }
  return {
    projects: projects.map((item) => ({
      ...item,
      available: fs.existsSync(path.join(item.path, '.git')),
      ...readFavicon({ directory: item.path }),
    })),
  }
}
function registerProject(props: ProjectInput) {
  const directory = fs.realpathSync(props.directory)
  if (!fs.existsSync(path.join(directory, '.git')))
    throw new Error('Choose a Git repository.')
  const projects = readProjects({ file: props.file, legacyFile: props.legacyFile })
    .projects.filter((item) => item.path !== directory)
    .map((item) => ({ name: item.name, path: item.path }))
  projects.unshift({ path: directory, name: path.basename(directory) })
  fs.writeFileSync(props.file, JSON.stringify({ projects }, null, 2))
  return { project: projects[0] }
}
function createProject(props: ProjectInput) {
  const directory = path.resolve(props.directory)
  if (fs.existsSync(directory))
    throw new Error('That path already exists. Choose a new folder name.')
  try {
    execFileSync('git', ['var', 'GIT_AUTHOR_IDENT'], { stdio: 'pipe' })
  } catch {
    throw new Error('Configure your Git name and email before creating a project.')
  }
  fs.mkdirSync(directory)
  execFileSync('git', ['init', directory], { stdio: 'pipe' })
  fs.writeFileSync(path.join(directory, 'README.md'), `# ${path.basename(directory)}\n`)
  execFileSync('git', ['-C', directory, 'add', 'README.md'], { stdio: 'pipe' })
  execFileSync('git', ['-C', directory, 'commit', '-m', 'Initial commit'], {
    stdio: 'pipe',
  })
  return registerProject({ ...props, directory })
}
export { readProjects, registerProject, createProject }
