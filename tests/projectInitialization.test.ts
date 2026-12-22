import { strict as assert } from 'node:assert'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { createProjectInitTracker } from '../desktop/projectInit/projectInit'
import type { ProjectInitProgress } from '../src/utils/project/projectInitialization/projectInitialization'
import { setupProjectInspector } from '../src/server/inspector/projectInspectorSetup/projectInspectorSetup'

const agentCenterUrl = 'http://127.0.0.1:5199'

async function project(props: {
  packageJson: Record<string, unknown>
  files?: Record<string, string>
  nodeModules?: boolean
}): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'project-init-'))
  await writeFile(join(root, 'package.json'), JSON.stringify(props.packageJson))
  for (const [path, content] of Object.entries(props.files ?? {})) {
    await mkdir(join(root, path, '..'), { recursive: true })
    await writeFile(join(root, path), content)
  }
  if (props.nodeModules) await mkdir(join(root, 'node_modules'))
  return root
}

const summary = (steps: { id: string; status: string }[]) =>
  steps.map((step) => `${step.id}:${step.status}`).join(' ')

test('the init tracker reports every step change, then the result', () => {
  const sent: ProjectInitProgress[] = []
  const init = createProjectInitTracker({
    flow: 'add',
    projectName: 'shop',
    steps: [
      { id: 'git', label: 'Check Git repository' },
      { id: 'framework', label: 'Detect framework' },
      { id: 'open', label: 'Open project' },
    ],
    send: (progress) => sent.push(progress),
  })
  init.start('git')
  init.start('framework')
  init.update([
    { id: 'framework', label: 'Detect framework', status: 'done', detail: 'Vite' },
  ])
  init.start('open')
  init.finish()
  assert.deepEqual(
    sent.map((progress) => summary(progress.steps)),
    [
      'git:pending framework:pending open:pending',
      'git:running framework:pending open:pending',
      'git:done framework:running open:pending',
      'git:done framework:done open:pending',
      'git:done framework:done open:running',
      'git:done framework:done open:done',
    ],
  )
  assert.equal(sent.at(-1)?.finished, true)
  assert.equal(sent.at(-1)?.steps[1]?.detail, 'Vite')
})

test('a failure marks the running step and keeps the rest pending', () => {
  const sent: ProjectInitProgress[] = []
  const init = createProjectInitTracker({
    flow: 'create',
    projectName: 'shop',
    steps: [
      { id: 'folder', label: 'Create folder' },
      { id: 'git', label: 'Initialize Git' },
      { id: 'commit', label: 'Create first commit' },
    ],
    send: (progress) => sent.push(progress),
  })
  init.start('folder')
  init.start('git')
  init.fail(new Error('git is not installed'))
  const last = sent.at(-1)!
  assert.equal(summary(last.steps), 'folder:done git:failed commit:pending')
  assert.equal(last.steps[1]?.detail, 'git is not installed')
  assert.equal(last.error, 'git is not installed')
  assert.equal(last.finished, true)
})

test('inspector setup prepares each supported framework without project changes', async () => {
  const vite = await project({
    packageJson: { type: 'module', devDependencies: { vite: '8' } },
    files: { 'vite.config.ts': 'export default {}' },
  })
  const viteCommonJs = await project({
    packageJson: { devDependencies: { vite: '8' } },
    files: { 'vite.config.js': 'module.exports = {}' },
  })
  const next = await project({
    packageJson: { dependencies: { next: '16' } },
    nodeModules: true,
  })
  const expo = await project({
    packageJson: { dependencies: { expo: '58' } },
    files: { 'App.tsx': 'export default function App() {}' },
  })
  const empty = await project({ packageJson: {} })
  try {
    const run = async (root: string) =>
      summary((await setupProjectInspector({ root, agentCenterUrl })).steps)
    assert.equal(await run(vite), 'framework:done inspector:done')
    assert.equal(await run(viteCommonJs), 'framework:done inspector:warning')
    assert.equal(await run(next), 'framework:done inspector:done')
    assert.ok(
      existsSync(
        join(
          next,
          'node_modules/.cache/agent-center/code-inspector-plugin/dist/index.js',
        ),
      ),
    )
    assert.equal(await run(expo), 'framework:done inspector:done')
    assert.equal(await run(empty), 'framework:waiting inspector:waiting')
  } finally {
    for (const root of [vite, viteCommonJs, next, expo, empty])
      await rm(root, { recursive: true, force: true })
  }
})

test('inspector setup is skipped when the inspect shortcut is off', async () => {
  const root = await project({ packageJson: { devDependencies: { vite: '8' } } })
  try {
    await mkdir(join(root, '.agent-center'), { recursive: true })
    await writeFile(
      join(root, '.agent-center', 'keyboard-shortcuts.json'),
      JSON.stringify({ shortcuts: { 'code-inspector': '' } }),
    )
    const { steps } = await setupProjectInspector({ root, agentCenterUrl })
    assert.equal(summary(steps), 'framework:done inspector:skipped')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
