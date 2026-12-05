import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { _electron as electron, type Page } from '@playwright/test'

import { createAgentConversation } from '../../src/core/agents/agentConversations/agentConversations'
import { setProviderApiKey } from '../../src/core/agents/agentModelSettings/agentModelSettings'
import { createTestProject } from '../fixtures/createTestProject/createTestProject'
import { waitForProjectPage } from '../fixtures/waitForProjectPage/waitForProjectPage'
import buildHost from '../globalSetup/globalSetup'
import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'

const output = resolve(process.argv[2] ?? 'test-results/project-startup')
const repetitions = Number(process.argv[3] ?? 3)
const conversationTitle = 'Startup benchmark conversation'
await mkdir(output, { recursive: true })
await buildHost()
const { scripts } = JSON.parse(await readFile('package.json', 'utf8'))
if (scripts?.['build:desktop-renderer'])
  execFileSync('npm', ['run', 'build:desktop-renderer'], { stdio: 'inherit' })

const runs: {
  trial: number
  mode: string
  navigationMs: number
  tabsMs: number
  conversationsMs: number
}[] = []

async function record(props: {
  page: Page
  started: number
  trial: number
  mode: string
}) {
  const elapsed = () => Math.round(performance.now() - props.started)
  const navigation = props.page
    .getByRole('navigation', { name: 'Breadcrumb' })
    .getByRole('button', { name: 'Main', exact: true })
    .waitFor({ timeout: 30_000 })
    .then(elapsed)
  const tabs = props.page
    .getByRole('tab', { name: 'Browser', exact: true })
    .first()
    .waitFor({ timeout: 30_000 })
    .then(elapsed)
  const conversations = props.page
    .getByText(conversationTitle, { exact: true })
    .first()
    .waitFor({ timeout: 30_000 })
    .then(elapsed)
  const [navigationMs, tabsMs, conversationsMs] = await Promise.all([
    navigation,
    tabs,
    conversations,
  ])
  const run = {
    trial: props.trial,
    mode: props.mode,
    navigationMs,
    tabsMs,
    conversationsMs,
  }
  runs.push(run)
  console.log(JSON.stringify(run))
  await writeFile(resolve(output, 'timings.json'), JSON.stringify(runs, null, 2) + '\n')
  if (props.trial === 1)
    await props.page.screenshot({ path: resolve(output, `${props.mode}.png`) })
}

for (let trial = 1; trial <= repetitions; trial += 1) {
  const { project } = await createTestProject()
  try {
    await setProviderApiKey({
      root: resolve(project.userData, 'global-settings', 'Agent Center'),
      providerName: 'DeepSeek',
      apiKey: 'fixture-only',
    })
    await createAgentConversation({
      root: project.root,
      input: { typeId: 'task', title: conversationTitle },
    })
    for (const mode of ['cold-open', 'full-reopen']) {
      const started = performance.now()
      const app = await electron.launch({
        args: ['.', `--project=${project.root}`],
        env: { ...project.env, AC_DSH_COMMAND: process.execPath },
      })
      try {
        if (trial === 1)
          await app.context().tracing.start({ screenshots: true, snapshots: true })
        const { page } = await waitForProjectPage({ pages: () => app.windows() })
        await record({ page, started, trial, mode })
        if (mode === 'cold-open') {
          const reloadStarted = performance.now()
          await page.reload({ waitUntil: 'domcontentloaded' })
          await record({
            page,
            started: reloadStarted,
            trial,
            mode: 'same-server-reload',
          })
        }
      } finally {
        if (trial === 1)
          await app.context().tracing.stop({ path: resolve(output, `${mode}.zip`) })
        await app.close()
      }
    }
  } finally {
    await project.cleanup()
  }
}
