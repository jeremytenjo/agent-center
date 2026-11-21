import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { test } from 'node:test'

const require = createRequire(import.meta.url)
const { createProject, readProjects, registerProject } = require('../desktop/projects/projects.cjs') as {
  createProject: (props: { file: string; legacyFile: string; directory: string }) => { project: { path: string } }
  readProjects: (props: { file: string; legacyFile: string }) => { projects: { name: string; path: string; available: boolean; favicon?: string }[] }
  registerProject: (props: { file: string; legacyFile: string; directory: string }) => { project: { path: string } }
}

test('creates, registers and reloads a project without overwriting an existing folder', () => {
  const root = mkdtempSync(join(tmpdir(), 'agent-center-projects-'))
  const oldConfig = process.env.GIT_CONFIG_GLOBAL
  const config = join(root, 'gitconfig')
  writeFileSync(config, '[user]\n name = Agent Center Test\n email = test@example.invalid\n')
  process.env.GIT_CONFIG_GLOBAL = config
  const file = join(root, 'projects.json')
  const legacyFile = join(root, 'project.json')
  const directory = join(root, 'new-project')
  try {
    const result = createProject({ file, legacyFile, directory })
    assert.equal(result.project.path, realpathSync(directory))
    assert.match(readFileSync(join(directory, 'README.md'), 'utf8'), /new-project/)
    assert.equal(readProjects({ file, legacyFile }).projects[0]?.available, true)
    registerProject({ file, legacyFile, directory })
    assert.equal(readProjects({ file, legacyFile }).projects.length, 1)
    assert.throws(() => createProject({ file, legacyFile, directory }), /already exists/)
  } finally {
    if (oldConfig === undefined) delete process.env.GIT_CONFIG_GLOBAL
    else process.env.GIT_CONFIG_GLOBAL = oldConfig
    rmSync(root, { recursive: true, force: true })
  }
})

test('imports the previously opened project and marks a missing folder unavailable', () => {
  const root = mkdtempSync(join(tmpdir(), 'agent-center-projects-'))
  try {
    const file = join(root, 'projects.json')
    const legacyFile = join(root, 'project.json')
    writeFileSync(legacyFile, JSON.stringify({ directory: join(root, 'missing') }))
    assert.deepEqual(readProjects({ file, legacyFile }).projects, [{ name: 'missing', path: join(root, 'missing'), available: false }])
  } finally { rmSync(root, { recursive: true, force: true }) }
})


test('reads the configured project favicon and ignores paths outside the project', () => {
  const root = mkdtempSync(join(tmpdir(), 'agent-center-icons-'))
  const file = join(root, 'projects.json')
  const legacyFile = join(root, 'project.json')
  const project = join(root, 'project')
  mkdirSync(join(project, 'assets'), { recursive: true })
  mkdirSync(join(project, '.git'))
  try {
    writeFileSync(join(project, 'assets', 'favicon.png'), Buffer.from([137, 80, 78, 71]))
    writeFileSync(join(project, 'app.json'), JSON.stringify({ expo: { web: { favicon: './assets/favicon.png' } } }))
    registerProject({ file, legacyFile, directory: project })
    assert.equal(readProjects({ file, legacyFile }).projects[0]?.favicon, 'data:image/png;base64,iVBORw==')
    writeFileSync(join(project, 'app.json'), JSON.stringify({ expo: { web: { favicon: '../outside.png' } } }))
    writeFileSync(join(root, 'outside.png'), 'private')
    assert.equal(readProjects({ file, legacyFile }).projects[0]?.favicon, undefined)
  } finally { rmSync(root, { recursive: true, force: true }) }
})
