import { spawn, execFileSync, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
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
  let child: ChildProcess | undefined
  let browser: Browser | undefined
  let page: Page
  const pageErrors: string[] = []
  const commit = snapshotCommit()

  test.beforeAll(async () => {
    test.setTimeout(600_000)
    project = (await createTestProject()).project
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
        env: project.env,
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
    if (snapshot) {
      execFileSync('git', ['worktree', 'remove', '--force', snapshot.path], {
        cwd: repositoryRoot,
      })
      execFileSync('git', ['worktree', 'prune'], { cwd: repositoryRoot })
    }
    await project?.cleanup()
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
})
