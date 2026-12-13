import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { expect, test, type Request } from '@playwright/test'

import { launchApp, type LaunchedApp } from '../fixtures/launchApp/launchApp'

test.describe('live change events', () => {
  let launched: LaunchedApp
  const requests: string[] = []

  test.beforeAll(async () => {
    launched = (await launchApp()).launched
    // Count streams inside each document: network events cannot tell the
    // reloaded document's stream from one the previous document opened late.
    await launched.window.addInitScript(() => {
      const opened: string[] = []
      Object.assign(window, { __agentCenterStreams: opened })
      const Native = window.EventSource
      window.EventSource = class extends Native {
        constructor(url: string | URL, init?: EventSourceInit) {
          super(url, init)
          opened.push(new URL(String(url), location.href).pathname)
        }
      }
    })
    launched.window.on('request', (request: Request) => {
      requests.push(new URL(request.url()).pathname)
    })
    await launched.window.goto(
      `${launched.serverUrl}/#/features/${launched.project.featureId}`,
    )
    await launched.window.reload()
    await expect(
      launched.window.getByRole('heading', { name: 'Sample Feature' }),
    ).toBeVisible()
  })

  test.afterAll(async () => {
    await launched?.close()
  })

  const featureFetches = (): number =>
    requests.filter((path) => path === `/api/features/${launched.project.featureId}`)
      .length

  test('the page shares one event stream', async () => {
    const streams = await launched.window.evaluate(
      () =>
        (window as unknown as { __agentCenterStreams: string[] }).__agentCenterStreams,
    )
    expect(streams).toEqual(['/api/events'])
  })

  test('a change to another feature does not refetch this one', async () => {
    const before = featureFetches()
    const other = join(launched.project.root, 'features', 'other-feature')
    await mkdir(other, { recursive: true })
    await writeFile(join(other, 'notes.md'), 'Unrelated.\n')
    await launched.window.waitForTimeout(2_000)
    expect(featureFetches()).toBe(before)
  })

  test('an edit on disk updates the open feature page without a reload', async () => {
    const file = join(
      launched.project.root,
      'features',
      launched.project.featureId,
      'feature.ts',
    )
    const before = featureFetches()
    const source = await readFile(file, 'utf8')
    await writeFile(file, source.replace('"Sample Feature"', '"Renamed Feature"'))
    await expect(
      launched.window.getByRole('heading', { name: 'Renamed Feature' }),
    ).toBeVisible()
    expect(featureFetches()).toBeGreaterThan(before)
  })

  test('a burst of writes to the feature causes one refetch', async () => {
    const directory = join(launched.project.root, 'features', launched.project.featureId)
    await launched.window.waitForTimeout(1_000)
    const before = featureFetches()
    await Promise.all(
      ['a', 'b', 'c', 'd', 'e'].map((name) =>
        writeFile(join(directory, `scratch-${name}.md`), `${name}\n`),
      ),
    )
    await expect.poll(featureFetches).toBeGreaterThan(before)
    await launched.window.waitForTimeout(1_500)
    expect(featureFetches() - before).toBe(1)
  })
})
