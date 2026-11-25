import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  createProject,
  readProjects,
  registerProject,
  removeProject,
  setProjectLogoPattern,
  setProjectLogoPath,
  setProjectPinned,
} from '../desktop/projects/projects'

test('pinned projects stay first and retain their pin when reopened or their logo changes', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'agent-center-pinned-projects-')))
  const file = join(root, 'projects.json')
  const legacyFile = join(root, 'legacy.json')
  const first = join(root, 'first')
  const second = join(root, 'second')
  try {
    mkdirSync(join(first, '.git'), { recursive: true })
    mkdirSync(join(second, '.git'), { recursive: true })
    writeFileSync(join(first, 'logo.png'), 'logo')
    registerProject({ file, legacyFile, directory: first })
    registerProject({ file, legacyFile, directory: second })
    setProjectPinned({ file, legacyFile, directory: first, pinned: true })
    assert.deepEqual(
      readProjects({ file, legacyFile }).projects.map((project) => project.name),
      ['first', 'second'],
    )
    registerProject({ file, legacyFile, directory: second })
    setProjectLogoPath({ file, legacyFile, directory: first, logoPath: 'logo.png' })
    registerProject({ file, legacyFile, directory: first })
    assert.equal(readProjects({ file, legacyFile }).projects[0]?.pinned, true)
    setProjectPinned({ file, legacyFile, directory: first, pinned: false })
    assert.notEqual(
      readProjects({ file, legacyFile }).projects.find(
        (project) => project.name === 'first',
      )?.pinned,
      true,
    )
    assert.throws(
      () =>
        setProjectPinned({
          file,
          legacyFile,
          directory: join(root, 'unknown'),
          pinned: true,
        }),
      /not registered/,
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('creates, registers and reloads a project without overwriting an existing folder', () => {
  const root = mkdtempSync(join(tmpdir(), 'agent-center-projects-'))
  const oldConfig = process.env.GIT_CONFIG_GLOBAL
  const config = join(root, 'gitconfig')
  writeFileSync(
    config,
    '[user]\n name = Agent Center Test\n email = test@example.invalid\n',
  )
  process.env.GIT_CONFIG_GLOBAL = config
  const file = join(root, 'projects.json')
  const legacyFile = join(root, 'project.json')
  const directory = join(root, 'new-project')
  try {
    const result = createProject({ file, legacyFile, directory })
    assert.equal(result.project.path, realpathSync(directory))
    assert.match(readFileSync(join(directory, 'README.md'), 'utf8'), /new-project/)
    assert.match(
      readFileSync(join(directory, 'agent-center.config.ts'), 'utf8'),
      /defineAgentCenterConfig/,
    )
    assert.match(
      readFileSync(join(directory, 'agent-center.config.ts'), 'utf8'),
      /features: \{ path: 'features' \}/,
    )
    assert.match(readFileSync(join(directory, '.gitignore'), 'utf8'), /node_modules\//)
    assert.match(readFileSync(join(directory, '.gitignore'), 'utf8'), /\.agent-center\//)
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
    assert.deepEqual(readProjects({ file, legacyFile }).projects, [
      { name: 'missing', path: join(root, 'missing'), available: false },
    ])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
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
    writeFileSync(
      join(project, 'app.json'),
      JSON.stringify({ expo: { web: { favicon: './assets/favicon.png' } } }),
    )
    registerProject({ file, legacyFile, directory: project })
    assert.equal(
      readProjects({ file, legacyFile }).projects[0]?.favicon,
      'data:image/png;base64,iVBORw==',
    )
    writeFileSync(
      join(project, 'app.json'),
      JSON.stringify({ expo: { web: { favicon: '../outside.png' } } }),
    )
    writeFileSync(join(root, 'outside.png'), 'private')
    assert.equal(
      readProjects({ file, legacyFile }).projects[0]?.favicon,
      'data:image/png;base64,iVBORw==',
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('project logo patterns support globs and regular expressions without leaving the project', () => {
  const root = mkdtempSync(join(tmpdir(), 'agent-center-logo-pattern-'))
  const project = join(root, 'project')
  const file = join(root, 'projects.json')
  const legacyFile = join(root, 'legacy.json')
  mkdirSync(join(project, '.git'), { recursive: true })
  mkdirSync(join(project, 'assets', 'brand'), { recursive: true })
  try {
    writeFileSync(join(project, 'assets', 'brand', 'favicon.png'), 'favicon')
    writeFileSync(join(project, 'assets', 'brand', 'logo.svg'), '<svg/>')
    registerProject({ file, legacyFile, directory: project })
    assert.equal(
      readProjects({ file, legacyFile }).projects[0]?.favicon,
      `data:image/png;base64,${Buffer.from('favicon').toString('base64')}`,
    )
    setProjectLogoPattern({
      file,
      legacyFile,
      directory: project,
      pattern: 'assets/**/logo.*',
    })
    assert.equal(
      readProjects({ file, legacyFile }).projects[0]?.favicon,
      `data:image/svg+xml;base64,${Buffer.from('<svg/>').toString('base64')}`,
    )
    registerProject({ file, legacyFile, directory: project })
    assert.equal(
      readProjects({ file, legacyFile }).projects[0]?.logoPattern,
      'assets/**/logo.*',
    )
    setProjectLogoPattern({
      file,
      legacyFile,
      directory: project,
      pattern: 'regex:^assets/.*/favicon\\.png$',
    })
    assert.equal(
      readProjects({ file, legacyFile }).projects[0]?.favicon,
      `data:image/png;base64,${Buffer.from('favicon').toString('base64')}`,
    )
    assert.throws(
      () =>
        setProjectLogoPattern({
          file,
          legacyFile,
          directory: project,
          pattern: '**/missing.png',
        }),
      /No readable project image matches/,
    )
    assert.equal(
      readProjects({ file, legacyFile }).projects[0]?.logoPattern,
      'regex:^assets/.*/favicon\\.png$',
    )
    writeFileSync(join(project, 'assets', 'brand', 'logo[1].png'), 'chosen')
    setProjectLogoPath({
      file,
      legacyFile,
      directory: project,
      logoPath: 'assets/brand/logo[1].png',
    })
    assert.equal(
      readProjects({ file, legacyFile }).projects[0]?.logoPath,
      'assets/brand/logo[1].png',
    )
    assert.equal(
      readProjects({ file, legacyFile }).projects[0]?.favicon,
      `data:image/png;base64,${Buffer.from('chosen').toString('base64')}`,
    )
    assert.throws(
      () =>
        setProjectLogoPath({
          file,
          legacyFile,
          directory: project,
          logoPath: '../outside.png',
        }),
      /inside the project/,
    )
    assert.throws(
      () =>
        setProjectLogoPath({
          file,
          legacyFile,
          directory: project,
          logoPath: 'assets/missing.png',
        }),
      /could not be read/,
    )
    assert.equal(
      readProjects({ file, legacyFile }).projects[0]?.logoPath,
      'assets/brand/logo[1].png',
    )
    assert.throws(
      () =>
        setProjectLogoPattern({
          file,
          legacyFile,
          directory: project,
          pattern: '../outside.png',
        }),
      /project-relative/,
    )
    assert.throws(
      () =>
        setProjectLogoPattern({
          file,
          legacyFile,
          directory: project,
          pattern: 'regex:[',
        }),
      /valid regular expression/,
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('removes a project from the list without touching its folder or reviving the legacy project', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'agent-center-remove-project-')))
  const file = join(root, 'projects.json')
  const legacyFile = join(root, 'legacy.json')
  const first = join(root, 'first')
  const second = join(root, 'second')
  try {
    mkdirSync(join(first, '.git'), { recursive: true })
    mkdirSync(join(second, '.git'), { recursive: true })
    writeFileSync(legacyFile, JSON.stringify({ directory: first }))
    registerProject({ file, legacyFile, directory: first })
    registerProject({ file, legacyFile, directory: second })
    setProjectPinned({ file, legacyFile, directory: second, pinned: true })
    assert.deepEqual(removeProject({ file, legacyFile, directory: first }), {
      removed: first,
    })
    assert.deepEqual(
      readProjects({ file, legacyFile }).projects.map((project) => ({
        name: project.name,
        pinned: project.pinned,
      })),
      [{ name: 'second', pinned: true }],
    )
    assert.equal(existsSync(join(first, '.git')), true)
    removeProject({ file, legacyFile, directory: second })
    assert.deepEqual(readProjects({ file, legacyFile }).projects, [])
    assert.throws(
      () => removeProject({ file, legacyFile, directory: second }),
      /not registered/,
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
