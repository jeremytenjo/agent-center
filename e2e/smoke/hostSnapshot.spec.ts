import { spawn, execFileSync, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { chmod, readFile, writeFile } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { performance } from 'node:perf_hooks'
import { join, resolve } from 'node:path'

import { chromium, expect, test, type Browser, type Page } from '@playwright/test'

import { prepareAppBundle } from '../../desktop/appBundle/prepareAppBundle'
import {
  updateHostSnapshot,
  type HostSnapshot,
} from '../../desktop/hostSnapshot/hostSnapshot'
import {
  createTestProject,
  type TestProject,
} from '../fixtures/createTestProject/createTestProject'
import { waitForProjectPage } from '../fixtures/waitForProjectPage/waitForProjectPage'
import { registerProject } from '../../desktop/projects/projects'
import { createAgentType } from '../../src/core/agents/agentTypes/agentTypes'
import { createAgentConversation } from '../../src/core/agents/agentConversations/agentConversations'
import { workingTreeCommit } from '../fixtures/workingTreeCommit/workingTreeCommit'

const repositoryRoot = resolve(import.meta.dirname, '..', '..')
const require = createRequire(import.meta.url)

/**
 * The commit the snapshot is built from. By default it is the working folder,
 * uncommitted changes included, for quick local iteration. `SMOKE_REF=HEAD`
 * (or any ref) checks only what is committed, which is what a release ships
 * and also catches files that were never committed.
 */
const smokeRef = process.env.SMOKE_REF ?? 'working'
const snapshotCommit = (): string =>
  smokeRef === 'working'
    ? workingTreeCommit({ repo: repositoryRoot }).commit
    : execFileSync('git', ['rev-parse', '--verify', `${smokeRef}^{commit}`], {
        cwd: repositoryRoot,
        encoding: 'utf8',
      }).trim()

/** Resolves with the browser DevTools endpoint the app prints when it starts. */
function waitForDevTools(props: {
  child: ChildProcess
  timeoutMs: number
}): Promise<string> {
  return new Promise((resolve, reject) => {
    let output = ''
    const timer = setTimeout(() => {
      reject(new Error(`DevTools did not open within ${props.timeoutMs} ms.\n${output}`))
    }, props.timeoutMs)
    props.child.stderr?.on('data', (chunk: Buffer) => {
      output += String(chunk)
      const match = /DevTools listening on (ws:\/\/\S+)/.exec(output)
      if (!match?.[1]) return
      clearTimeout(timer)
      resolve(match[1])
    })
    props.child.once('exit', (code, signal) => {
      clearTimeout(timer)
      reject(
        new Error(
          `The app exited (${code ?? signal}) before DevTools opened.\n${output}`,
        ),
      )
    })
  })
}

/**
 * What `npm run desktop` runs: a host snapshot of a commit (a detached
 * worktree with its own node_modules and desktop bundle) started from the
 * re-signed Agent Center app bundle. The test builds a real snapshot of
 * `snapshotCommit()`, launches it exactly as `desktop/start.ts` does, and
 * connects over the Chrome DevTools Protocol, so nothing test-only is added to
 * the launch.
 */
test.describe('the shipped desktop app', () => {
  let project: TestProject
  let snapshot: HostSnapshot | null = null
  let other: TestProject
  let conversationId: string
  let child: ChildProcess | undefined
  let browser: Browser | undefined
  let page: Page
  const pageErrors: string[] = []
  const commit = snapshotCommit()
  /** Posts open in the rich editor; the raw Markdown is on its own tab. */
  const markdownBody = async () => {
    await page.getByRole('tab', { name: 'Markdown', exact: true }).click()
    return page.getByRole('textbox', { name: 'Markdown body' })
  }

  test.beforeAll(async () => {
    test.setTimeout(600_000)
    project = (await createTestProject()).project
    other = (await createTestProject({ register: false })).project
    registerProject({
      directory: other.root,
      file: join(project.userData, 'projects.json'),
      legacyFile: join(project.userData, 'project.json'),
    })
    const { type } = await createAgentType({
      root: project.root,
      input: {
        name: 'Editorial fixture',
        systemPrompt: 'Review release notes.',
        defaultModelId: 'deepseek-flash',
        defaultEffort: 'medium',
      },
    })
    const previousDatabase = process.env.AGENT_CENTER_DATABASE_PATH
    const previousProfile = process.env.AGENT_CENTER_USER_DATA
    process.env.AGENT_CENTER_DATABASE_PATH = join(project.userData, 'agent-center.sqlite')
    process.env.AGENT_CENTER_USER_DATA = project.userData
    try {
      conversationId = (
        await createAgentConversation({
          root: project.root,
          input: { typeId: type.id, title: 'Release notes conversation' },
        })
      ).id
    } finally {
      if (previousDatabase === undefined) delete process.env.AGENT_CENTER_DATABASE_PATH
      else process.env.AGENT_CENTER_DATABASE_PATH = previousDatabase
      if (previousProfile === undefined) delete process.env.AGENT_CENTER_USER_DATA
      else process.env.AGENT_CENTER_USER_DATA = previousProfile
    }
    const state = await updateHostSnapshot({
      repo: repositoryRoot,
      userData: project.userData,
      ref: commit,
    })
    snapshot = state.current
    if (!snapshot) throw new Error('No host snapshot was created.')
    const { executable } = prepareAppBundle({
      home: repositoryRoot,
      electron: require('electron') as string,
    })
    child = spawn(
      executable,
      ['.', `--project=${project.root}`, '--remote-debugging-port=0'],
      {
        cwd: snapshot.path,
        env: {
          ...project.env,
          AC_CLAUDE_COMMAND: join(project.userData, 'fixture-claude'),
        },
        stdio: ['ignore', 'ignore', 'pipe'],
      },
    )
    const endpoint = await waitForDevTools({ child, timeoutMs: 60_000 })
    browser = await chromium.connectOverCDP(endpoint)
    const context = browser.contexts()[0]
    if (!context) throw new Error('The app has no browser context.')
    page = (
      await waitForProjectPage({
        pages: () => browser?.contexts().flatMap((item) => item.pages()) ?? [],
      })
    ).page
    page.on('pageerror', (error) => pageErrors.push(error.message))
  })

  test.afterAll(async () => {
    await browser?.close().catch(() => undefined)
    if (child && child.exitCode === null) {
      const exited = new Promise((resolve) => child?.once('exit', resolve))
      child.kill('SIGTERM')
      await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 10_000))])
      if (child.exitCode === null) child.kill('SIGKILL')
    }
    try {
      if (snapshot)
        execFileSync('git', ['worktree', 'remove', '--force', snapshot.path], {
          cwd: repositoryRoot,
        })
    } finally {
      await Promise.all([project?.cleanup(), other?.cleanup()])
    }
  })

  test('the snapshot carries everything the app and its agents start from', () => {
    ;['main.cjs', 'preload.cjs', 'notificationWorker.cjs', 'browserMcp.cjs'].forEach(
      (file) => {
        expect(existsSync(join(snapshot!.path, 'desktop', '.build', file)), file).toBe(
          true,
        )
      },
    )
  })

  test('opens the project from the snapshot with the desktop bridge', async () => {
    const projectName = project.root.split('/').at(-1) ?? ''
    await expect(
      page.getByRole('navigation', { name: 'Breadcrumb' }).getByText(projectName),
    ).toBeVisible()
    // The preload script from the snapshot's bundle exposed the desktop API,
    // and the app knows it runs from the snapshot of the tested commit.
    const host = (await page.evaluate(() =>
      window.agentCenterDesktop?.hostStatus?.(),
    )) as {
      runningFromSnapshot?: boolean
      current?: { commit: string } | null
    }
    expect(host.runningFromSnapshot).toBe(true)
    expect(host.current?.commit).toBe(commit)
    const health = await page.evaluate(async () => (await fetch('/api/health')).ok)
    expect(health).toBe(true)
  })

  test('the project page runs without uncaught errors', async () => {
    await page.waitForTimeout(2_000)
    expect(pageErrors).toEqual([])
    await page.screenshot({ path: test.info().outputPath('project.png') })
  })
  test('generates and saves a source-linked draft in packaged Content Studio', async () => {
    await page.setViewportSize({ width: 1440, height: 900 })
    const post = async <T>(path: string, body: unknown): Promise<T> => {
      const response = await fetch(new URL(path, page.url()), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      expect(response.ok, !response.ok ? await response.text() : undefined).toBe(true)
      return response.json() as Promise<T>
    }
    const command = join(project.userData, 'fixture-claude')
    await writeFile(
      command,
      `#!/usr/bin/env node
if (process.argv[2] === 'auth') {
  console.log(JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty', subscriptionType: 'pro' }))
} else {
  if (!process.argv.includes('--strict-mcp-config') || !process.argv.includes('--no-session-persistence')) process.exit(1)
  process.stdin.resume()
  process.stdin.on('end', () => console.log(JSON.stringify({
    result: JSON.stringify({
      title: 'A smaller cache scan', titleCitations: [], media: ['Capture a comparison from the benchmark runner.'],
      editorialNotes: [],
      blocks: [{ markdown: 'The fixture scan took 20 ms.', kind: 'factual',
        citations: [{ source: 'knowledge:' + 'c'.repeat(64), quote: '20 ms' }] }],
    }),
    usage: { input_tokens: 420, output_tokens: 80 },
  })))
}
`,
    )
    await chmod(command, 0o755)
    await post('/api/agent-models', {
      id: 'fixture-content',
      label: 'Fixture editorial model',
      provider: 'anthropic',
      providerName: 'Claude',
      runtime: 'claude',
      model: 'fixture',
      command,
      auth: { type: 'cli' },
    })
    await post('/api/writing', {
      operation: 'profile.create',
      scope: 'personal',
      input: { name: 'Fixture editorial voice' },
    })
    await post('/api/writing', {
      operation: 'strategy.create',
      input: { name: 'Fixture article', format: 'article', audience: ['Maintainers'] },
    })
    const { currentProjectId } = await post<{ currentProjectId: string }>(
      '/api/content',
      { operation: 'projects' },
    )
    const { context } = await post<{ context: { id: string } }>('/api/knowledge', {
      operation: 'create',
      title: 'Cache evidence',
    })
    const databaseHealth = await (
      await fetch(new URL('/api/database/health', page.url()))
    ).json()
    const setup = page.getByRole('button', { name: 'Back to agent conversations' })
    if (await setup.isVisible()) await setup.click()
    const studio = page.getByRole('tab', { name: 'Content Studio', exact: true })
    await studio.click()
    await page.getByRole('tab', { name: 'Opportunities', exact: true }).click()
    await expect(page.getByText('No opportunities yet', { exact: true })).toBeVisible()
    await page.screenshot({ path: test.info().outputPath('opportunities-empty.png') })
    const database = new DatabaseSync(
      databaseHealth.path ?? join(project.userData, 'database', 'agent-center.sqlite'),
    )
    try {
      const now = new Date().toISOString()
      const id = 'c'.repeat(64)
      const result = database
        .prepare(`
        INSERT INTO knowledge_records
        (project_id, context_id, id, type, title, description, confidence, provenance, status, processing_json, created_at, updated_at)
        VALUES (?, ?, ?, 'discovery', 'Cache scans fewer rows', 'The fixture scan took 20 ms.', 'high', 'verified', 'active', ?, ?, ?)
      `)
        .run(
          currentProjectId,
          context.id,
          id,
          JSON.stringify({ operation: 'projection', version: 1 }),
          now,
          now,
        )
      const source = {
        kind: 'verification',
        reference: 'review#cache-fixture',
        completeness: 'recorded',
      }
      database
        .prepare('INSERT INTO knowledge_sources VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(
          result.lastInsertRowid,
          'fixture',
          source.kind,
          source.reference,
          null,
          null,
          null,
          source.completeness,
          JSON.stringify(source),
        )
    } finally {
      database.close()
    }
    await page.getByRole('button', { name: 'Refresh discovery', exact: true }).click()
    await page.getByRole('button', { name: /Cache scans fewer rows/ }).click()
    await page.getByText('Supporting evidence', { exact: true }).click()
    await expect(
      page.getByText('The fixture scan took 20 ms.', { exact: false }).last(),
    ).toBeVisible()
    await page.screenshot({ path: test.info().outputPath('opportunities.png') })
    await page.getByRole('button', { name: 'Generate draft', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Generate content' })
    await dialog.getByRole('combobox', { name: 'Writing profile' }).click()
    await page.getByRole('option', { name: /Fixture editorial voice/ }).click()
    await dialog.getByRole('combobox', { name: 'Model', exact: true }).click()
    await page.getByRole('option', { name: 'fixture · Claude Code sign-in' }).click()
    const strategy = dialog.getByRole('combobox', { name: 'Content strategy' })
    await strategy.click()
    await page.getByRole('option', { name: 'Fixture article' }).click()
    await dialog.getByRole('button', { name: 'Inspect evidence' }).click()
    const generate = dialog.getByRole('button', { name: 'Generate draft', exact: true })
    await expect(generate).toBeDisabled()
    await dialog
      .getByRole('checkbox', { name: /Authorize sending this evidence/ })
      .check()
    await dialog.getByText('Evidence for this generation', { exact: true }).click()
    await expect(
      dialog.getByText('Cache scans fewer rows', { exact: false }),
    ).toBeVisible()
    await page.screenshot({
      path: test.info().outputPath('evidence-and-authorization.png'),
    })
    await generate.click()
    const review = page.getByRole('dialog', { name: 'Review generated draft' })
    await expect(review.getByRole('textbox', { name: 'Draft Markdown' })).toHaveValue(
      'The fixture scan took 20 ms.',
    )
    await review.getByText('Claim review', { exact: true }).click()
    await expect(
      review.getByText('Matches a recorded approved or verified statement.'),
    ).toBeVisible()
    await page.screenshot({ path: test.info().outputPath('draft-and-claims.png') })
    await review.getByRole('checkbox', { name: /I reviewed the original claims/ }).check()
    await review.getByRole('button', { name: 'Save new draft' }).click()
    await expect(await markdownBody()).toHaveValue('The fixture scan took 20 ms.')
    await page.getByRole('button', { name: 'Back to posts', exact: true }).click()
  })

  test('Publishing opens and prepares a manual preview in the packaged app', async () => {
    await page.setViewportSize({ width: 1440, height: 900 })
    const created = await page.evaluate(async () => {
      const response = await fetch('/api/content', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'mutate',
          mutation: {
            action: 'create',
            category: 'posts',
            fields: {
              title: 'Fixture launch notes',
              type: 'short-post',
              status: 'approved',
            },
            body: 'The publication preview preserves the approved wording.',
          },
        }),
      })
      return { ok: response.ok, data: await response.json() }
    })
    expect(created.ok, JSON.stringify(created.data)).toBe(true)
    const studio = page.getByRole('tab', { name: 'Content Studio', exact: true })
    const setup = page.getByRole('button', { name: 'Back to agent conversations' })
    if (await setup.isVisible()) await setup.click()
    await studio.click()
    // Publishing lives inside each post; the posts homepage shows its status.
    const content = page.getByRole('button', {
      name: 'Fixture launch notes',
      exact: true,
    })
    await expect(content).toBeVisible()
    await page.screenshot({ path: test.info().outputPath('posts-home.png') })
    await content.click()
    await expect(await markdownBody()).toHaveValue(
      'The publication preview preserves the approved wording.',
    )
    const section = page.locator('summary').filter({ hasText: /^Publishing$/ })
    await expect(section).toBeVisible()
    await section.click()
    // Publishing everywhere is the default; this flow posts to one destination.
    await page.getByRole('tab', { name: 'One Destination', exact: true }).click()
    await page.getByRole('button', { name: 'Prepare preview', exact: true }).click()
    await expect(
      page
        .locator('pre')
        .filter({ hasText: 'The publication preview preserves the approved wording.' }),
    ).toBeVisible()
    await expect(page.getByRole('link', { name: 'Open X' })).toHaveAttribute(
      'href',
      'https://x.com/compose/post',
    )
    await expect(
      page.getByRole('button', { name: 'Confirm manual publication' }),
    ).toBeDisabled()
    await page.screenshot({ path: test.info().outputPath('publishing-preview.png') })
    await page
      .getByRole('button', { name: 'Confirm manual publication' })
      .scrollIntoViewIfNeeded()
    await page.screenshot({
      path: test.info().outputPath('publishing-manual-actions.png'),
    })
    expect(
      await page.evaluate(() => typeof window.agentCenterDesktop?.confirmPublishing),
    ).toBe('function')
    const unauthorized = await page.evaluate(async (id) => {
      const response = await fetch('/api/content/publishing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'authorize',
          selection: { contentId: id, destination: 'x' },
          fingerprint: '0'.repeat(64),
        }),
      })
      return { ok: response.ok, body: await response.json() }
    }, created.data.entry.id)
    expect(unauthorized.ok).toBe(false)
    expect(unauthorized.body.error.message).toMatch(/desktop/)
  })

  test('Content Studio opens, edits, inspects and restores against the packaged host', async () => {
    test.setTimeout(120_000)
    await page.setViewportSize({ width: 1520, height: 960 })
    const health = await fetch(new URL('/api/database/health', page.url()))
    expect(health.ok).toBe(true)
    const timings: Record<string, number> = {}
    const measure = async (label: string, operation: () => Promise<void>) => {
      const start = performance.now()
      await operation()
      timings[label] = Math.round(performance.now() - start)
    }
    const shot = (name: string) =>
      page.screenshot({ path: test.info().outputPath(name + '.png') })
    const post = async <T>(path: string, data: unknown): Promise<T> => {
      const response = await fetch(new URL(path, page.url()), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      })
      expect(response.ok, !response.ok ? await response.text() : undefined).toBe(true)
      return response.json() as Promise<T>
    }
    const type = 'article'
    const contextId = (
      await post<{ context: { id: string } }>('/api/knowledge', {
        operation: 'create',
        featureId: project.featureId,
        title: 'Keyboard navigation evidence',
      })
    ).context.id
    await post('/api/knowledge', { operation: 'refresh', contextId })
    await post('/api/content', {
      operation: 'mutate',
      mutation: {
        action: 'create',
        featureId: project.featureId,
        category: 'posts',
        fields: { title: 'Feature implementation notes', type, contexts: [contextId] },
      },
    })
    await post('/api/content', {
      operation: 'mutate',
      mutation: {
        action: 'create',
        category: 'posts',
        fields: {
          title: 'Conversation editorial draft',
          type,
          conversations: [{ id: conversationId }],
        },
      },
    })
    const profile = (
      await post<{ profile: { id: string } }>('/api/writing', {
        operation: 'profile.create',
        scope: 'personal',
        input: {
          name: 'Technical editor',
          instructions: { voice: { tone: 'Direct and precise' } },
        },
      })
    ).profile
    await post('/api/writing', {
      operation: 'example.create',
      profileId: profile.id,
      input: {
        title: 'Release opening',
        text: 'Keyboard navigation now follows the order of the workspace tabs.',
        classification: 'user-authored',
        format: type,
      },
    })
    const strategy = (
      await post<{ strategy: { id: string } }>('/api/writing', {
        operation: 'strategy.create',
        input: {
          name: 'Technical article',
          format: type,
          audience: ['Developers'],
          objective: 'Explain the change with reproducible examples.',
        },
      })
    ).strategy
    const studio = page.getByRole('tab', { name: 'Content Studio', exact: true })
    const setupConversation = page.getByRole('button', {
      name: 'Back to agent conversations',
    })
    if (await setupConversation.isVisible()) await setupConversation.click()
    await measure('workspace tab and initial list', async () => {
      await studio.click()
      // An earlier test can leave a post open.
      const backToList = page.getByRole('button', { name: 'Back to posts', exact: true })
      if (await backToList.isVisible()) await backToList.click()
      await expect(
        page.getByRole('button', { name: 'Feature implementation notes' }),
      ).toBeVisible()
    })
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toBeVisible()
    await expect(
      page.getByRole('complementary', { name: 'Agent conversations' }),
    ).toBeVisible()
    await shot('01-project-posts')
    await measure('indexed filtering', async () => {
      await page
        .getByRole('textbox', { name: 'Search', exact: true })
        .fill('Conversation')
      await expect(
        page.getByRole('button', { name: 'Feature implementation notes' }),
      ).toHaveCount(0)
      await expect(
        page.getByRole('button', { name: 'Conversation editorial draft' }),
      ).toBeVisible()
    })
    await page.getByRole('textbox', { name: 'Search', exact: true }).fill('')
    await measure('feature filtering', async () => {
      await page.getByRole('button', { name: 'Filters', exact: true }).click()
      await page
        .getByRole('textbox', { name: 'Feature ID', exact: true })
        .fill(project.featureId)
      await expect(
        page.getByRole('button', { name: 'Conversation editorial draft' }),
      ).toHaveCount(0)
      await expect(
        page.getByRole('button', { name: 'Feature implementation notes' }),
      ).toBeVisible()
    })
    await shot('02-feature-posts')
    await page.getByRole('button', { name: 'Clear filters', exact: true }).click()
    await measure('editor open', async () => {
      await page.getByRole('button', { name: 'Feature implementation notes' }).click()
      await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue(
        'Feature implementation notes',
      )
    })
    await (
      await markdownBody()
    ).fill('# Keyboard navigation\n\nThe tab sequence follows the workspace order.')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByText('Saved', { exact: true })).toBeVisible()
    await measure('rich editor rendering', async () => {
      await page.getByRole('tab', { name: 'Write', exact: true }).click()
      await expect(
        page.getByRole('heading', { name: 'Keyboard navigation' }),
      ).toBeVisible()
    })
    await expect(
      page.getByRole('complementary', { name: 'Content Agent chat' }),
    ).toBeVisible()
    await expect(page.getByRole('button', { name: 'Start chat' })).toBeVisible()
    await page.getByText('Evidence', { exact: true }).click()
    await expect(
      page.getByText('Keyboard navigation evidence', { exact: false }).first(),
    ).toBeVisible()
    await shot('03-editor-evidence')
    await page.getByText('Media', { exact: true }).click()
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jfX8AAAAASUVORK5CYII=',
      'base64',
    )
    await measure('attachment and preview', async () => {
      await page
        .getByLabel('Attach local file')
        .setInputFiles({ name: 'keyboard.png', mimeType: 'image/png', buffer: png })
      await page.getByRole('img', { name: 'keyboard.png' }).scrollIntoViewIfNeeded()
      await expect(page.getByRole('img', { name: 'keyboard.png' })).toBeVisible()
      await expect
        .poll(() =>
          page
            .getByRole('img', { name: 'keyboard.png' })
            .evaluate((image) => (image as HTMLImageElement).naturalWidth),
        )
        .toBe(1)
    })
    await page.getByRole('button', { name: 'Insert reference' }).click()
    await expect(page.getByText('Unsaved changes')).toBeVisible()
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByText('Saved', { exact: true })).toBeVisible()
    await measure('video metadata preview', async () => {
      const video = Buffer.from(
        'GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAIVEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHWTbuMU6uEElTDZ1OsggEyTbuMU6uEHFO7a1OsggH/7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsCrXsYMPQkBNgIxMYXZmNjMuMS4xMDFXQYxMYXZmNjMuMS4xMDFEiYhAf0AAAAAAABZUrmvXrgEAAAAAAABO14EBc8WIhZruU8dOCeGcgQAitZyDdW5kiIEAhoVWX1ZQOYOBASPjg4QO5rKA4JCwgRi6gRiagQJVsIRVuYEBVe6BAOwBAAAAAAAAAgAAElTDZ/5zc59jwIBnyJlFo4dFTkNPREVSRIeMTGF2ZjYzLjEuMTAxc3PZY8CLY8WIhZruU8dOCeFnyKRFo4dFTkNPREVSRIeXTGF2YzYzLjEuMTAxIGxpYnZweC12cDlnyKFFo4hEVVJBVElPTkSHkzAwOjAwOjAwLjUwMDAwMDAwMAAfQ7Z1xeeBAKOrgQAAgIJJg0IAAXABdgA4JBwYSgAAMGAAABDf//v9O/////9R2H////V8AKOTgQD6AIYAQJKcAFAAAAMgAABDQBxTu2uRu4+zgQC3iveBAfGCAbXwgQM=',
        'base64',
      )
      await page.getByLabel('Attach local file').setInputFiles({
        name: 'motion.webm',
        mimeType: 'video/webm',
        buffer: video,
      })
      const player = page.locator('video[aria-label="motion.webm"]')
      await player.scrollIntoViewIfNeeded()
      await player.evaluate((element) => {
        ;(element as HTMLVideoElement).preload = 'metadata'
        ;(element as HTMLVideoElement).load()
      })
      await expect
        .poll(() =>
          player.evaluate((element) => (element as HTMLVideoElement).videoWidth),
        )
        .toBe(24)
    })
    await page.getByRole('button', { name: 'Back to posts' }).click()
    await page.getByRole('button', { name: 'Create post' }).click()
    await page
      .getByRole('dialog')
      .getByRole('textbox', { name: 'Title', exact: true })
      .fill('Improved keyboard navigation')
    await page.getByRole('dialog').getByRole('button', { name: 'Create post' }).click()
    await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue(
      'Improved keyboard navigation',
    )
    await page.getByRole('button', { name: 'Back to posts' }).click()
    await expect(
      page.getByRole('button', { name: 'Improved keyboard navigation' }),
    ).toBeVisible()
    await page.getByRole('tab', { name: 'Board', exact: true }).click()
    await expect(page.getByRole('region', { name: 'Published' })).toBeVisible()
    await shot('05-posts-board')
    await page.getByRole('tab', { name: 'Table', exact: true }).click()
    await page.getByRole('button', { name: 'Content Studio Settings' }).click()
    await page.getByRole('tab', { name: 'Development Context', exact: true }).click()
    await page.getByRole('button', { name: /Keyboard navigation evidence/ }).click()
    await expect(page.getByText(/Knowledge records/)).toBeVisible()
    await shot('06-development-context')
    await page.getByRole('button', { name: 'Preview snapshot' }).click()
    await expect(
      page.getByRole('textbox', { name: 'Exact snapshot Markdown' }),
    ).toBeVisible()
    await page.getByRole('button', { name: 'Persist reviewed snapshot' }).click()
    await expect(page.getByText('Reviewed snapshot persisted.')).toBeVisible()
    await page.getByRole('tab', { name: 'Writing Settings', exact: true }).click()

    await measure('writing profile retrieval', async () => {
      await page.getByRole('tab', { name: 'Writing Profiles', exact: true }).click()
      await page.getByRole('button', { name: /Technical editor/ }).click()
      await expect(page.getByRole('heading', { name: 'Technical editor' })).toBeVisible()
    })
    await shot('07-writing-profiles')
    await page.getByRole('tab', { name: 'Writing Examples', exact: true }).click()
    await page.getByRole('combobox', { name: 'Writing profile', exact: true }).click()
    await page.getByRole('option', { name: 'Technical editor · Personal' }).click()
    await expect(page.getByRole('button', { name: 'Release opening' })).toBeVisible()
    await shot('08-writing-examples')
    await page.getByRole('tab', { name: 'Content Strategies', exact: true }).click()
    await page.getByRole('button', { name: /Technical article/ }).click()
    await expect(page.getByRole('heading', { name: 'Technical article' })).toBeVisible()
    await shot('09-content-strategies')
    await measure('writing context resolution', async () => {
      const result = await post<{
        context: { profile: { id: string }; examples: unknown[] }
      }>('/api/writing', {
        operation: 'context.resolve',
        input: { profileId: profile.id, strategyId: strategy.id, format: type },
      })
      expect(result.context.profile.id).toBe(profile.id)
      expect(result.context.examples).toHaveLength(1)
    })
    await page.getByRole('button', { name: 'Back to posts' }).click()
    await expect(page.getByRole('heading', { name: 'Posts', exact: true })).toBeVisible()
    const rows = await post<{ entries: { path: string; title: string }[] }>(
      '/api/content',
      { operation: 'list' },
    )
    const entry = rows.entries.find(
      (row) => row.title === 'Conversation editorial draft',
    )!
    const path = join(project.root, entry.path, 'index.md')
    await page.getByRole('button', { name: entry.title }).click()
    await (await markdownBody()).fill('An unsaved local edit.')
    // Leaving the project page and coming back keeps the unsaved edit.
    await page.evaluate(() => {
      window.location.hash = '#/projects'
    })
    await page.evaluate(() => {
      window.location.hash = '#/workspace'
    })
    await studio.click()
    await expect(await markdownBody()).toHaveValue('An unsaved local edit.')
    await measure('external file change detection', async () => {
      await writeFile(
        path,
        (await readFile(path, 'utf8')).replace(entry.title, 'Renamed externally') +
          '\nExternal update.\n',
      )
      await expect(
        page.getByRole('button', { name: 'Keep my edits for review' }),
      ).toBeVisible()
    })
    await expect(await markdownBody()).toHaveValue('An unsaved local edit.')
    await page.getByRole('button', { name: 'Reload from disk' }).click()
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: 'Discard changes' })
      .click()
    await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue(
      'Renamed externally',
    )
    await page.getByRole('button', { name: 'Back to posts' }).click()
    await page.evaluate(() => {
      window.location.hash = '#/workspace'
    })
    await page.reload()
    await studio.click()
    await expect(page.getByRole('heading', { name: 'Posts', exact: true })).toBeVisible()
    await page.evaluate(
      (root) => window.agentCenterDesktop?.openProject(root, { keepCaller: true }),
      other.root,
    )
    await expect
      .poll(async () => {
        const pages = browser?.contexts().flatMap((item) => item.pages()) ?? []
        const roots = await Promise.all(
          pages
            .filter(
              (candidate) =>
                candidate !== page &&
                /^http:\/\/127\.0\.0\.1:\d+\/#\/(?!projects)/.test(candidate.url()),
            )
            .map(async (candidate) => {
              const response = await fetch(new URL('/api/health', candidate.url())).catch(
                () => undefined,
              )
              return response?.ok ? (await response.json()).root : undefined
            }),
        )
        return roots.includes(other.root)
      })
      .toBe(true)
    const databasePath = join(project.userData, 'agent-center.sqlite')
    expect(existsSync(databasePath)).toBe(true)
    await writeFile(
      test.info().outputPath('timings.json'),
      JSON.stringify(timings, null, 2),
    )
  })

  test('Agent Center offers Update now and the agent when Agent Center Preview migrated the database', async () => {
    const host = (await page.evaluate(() =>
      window.agentCenterDesktop?.hostStatus?.(),
    )) as {
      build?: string
    }
    expect(host.build).toBe('everyday')
    await expect(page.getByTitle(/runs live from this checkout/)).toHaveCount(0)
    // Agent Center Preview applies a migration this snapshot does not know.
    const databasePath = join(project.userData, 'agent-center.sqlite')
    const database = new DatabaseSync(databasePath)
    try {
      database
        .prepare(
          `INSERT INTO agent_center_migrations (owner, version, name, checksum, applied_at)
           VALUES ('writing-profiles', 999, 'from Agent Center Preview', 'dev', ?)`,
        )
        .run(new Date().toISOString())
    } finally {
      database.close()
    }
    try {
      await page.reload()
      const notice = page.getByRole('alert').filter({
        hasText: 'Your database was updated by Agent Center Preview',
      })
      await expect(notice).toBeVisible()
      await expect(notice.getByRole('button', { name: 'Update now' })).toBeVisible()
      // Clicking it would open this checkout and start a real conversation, so
      // the launcher itself is covered by tests/databaseUpdateAgent.test.ts.
      await expect(
        notice.getByRole('button', { name: 'Update with agent' }),
      ).toBeEnabled()
      await page.screenshot({ path: test.info().outputPath('database-newer.png') })
    } finally {
      const cleanup = new DatabaseSync(databasePath)
      try {
        cleanup
          .prepare(
            "DELETE FROM agent_center_migrations WHERE owner = 'writing-profiles' AND version = 999",
          )
          .run()
      } finally {
        cleanup.close()
      }
    }
  })

  test('the packaged app exits cleanly and its SQLite database remains valid', async () => {
    const send = async (path: string, body: unknown) => {
      const response = await fetch(new URL(path, page.url()), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      expect(response.ok, !response.ok ? await response.text() : undefined).toBe(true)
    }
    await send('/api/content', {
      operation: 'mutate',
      mutation: {
        action: 'create',
        category: 'posts',
        fields: { title: 'Shutdown fixture', type: 'article' },
      },
    })
    await send('/api/writing', {
      operation: 'profile.create',
      scope: 'personal',
      input: { name: 'Shutdown fixture' },
    })
    expect(child).toBeDefined()
    const app = child!
    await browser?.close()
    browser = undefined
    const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>(
      (resolve) => app.once('exit', (code, signal) => resolve({ code, signal })),
    )
    app.kill('SIGTERM')
    const result = await exited
    expect(result).toEqual({ code: 0, signal: null })
    const database = new DatabaseSync(join(project.userData, 'agent-center.sqlite'), {
      readOnly: true,
    })
    try {
      expect(database.prepare('PRAGMA integrity_check').get()?.integrity_check).toBe('ok')
      expect(
        database.prepare('SELECT count(*) AS n FROM content_entries').get()?.n,
      ).toBeGreaterThan(0)
      expect(
        database.prepare('SELECT count(*) AS n FROM writing_profiles').get()?.n,
      ).toBeGreaterThan(0)
    } finally {
      database.close()
    }
  })
})
