import { stubApi as mockApi, expectEveryRequestMocked } from './utils/stubApi'
import { afterEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'

import { SourceControlPanel } from '../../src/modules/sourceControl/ui/SourceControl/SourceControlPanel'
import {
  onWorkspaceDiffRequest,
  requestWorkspaceDiff,
} from '../../src/modules/sourceControl/lib/workspaceDiffRequest/workspaceDiffRequest'

afterEach(() => vi.unstubAllGlobals())

test('a diff request falls back when no project workspace takes it', () => {
  expect(requestWorkspaceDiff('README.md')).toBe(false)
  const taken: string[] = []
  const stop = onWorkspaceDiffRequest((path) => taken.push(path))
  expect(requestWorkspaceDiff('README.md')).toBe(true)
  stop()
  expect(requestWorkspaceDiff('src/app.ts')).toBe(false)
  expect(taken).toEqual(['README.md'])
})

test('the Source Code tab opens the diff each request asks for', async () => {
  const diffs: string[] = []
  mockApi(async ({ url: path }) => {
    if (path.startsWith('/api/source-control/diff')) {
      const file = new URL(path, 'http://x').searchParams.get('path')!
      diffs.push(file)
      return Response.json({
        path: file,
        diff: `--- a/${file}\n+++ b/${file}\n@@ -1 +1,2 @@\n # App\n+A line\n`,
        truncated: false,
        binary: false,
        media: null,
        workingAvailable: false,
        headAvailable: false,
      })
    }
    return Response.json({
      isRepo: true,
      branch: 'main',
      upstream: null,
      ahead: 0,
      behind: 0,
      files: [],
      changedFiles: 0,
      commits: [],
      remoteLink: null,
    })
  })

  const screen = await render(
    <SourceControlPanel inline open onOpenChange={() => undefined} diffRequest={null} />,
  )
  await screen.rerender(
    <SourceControlPanel
      inline
      open
      onOpenChange={() => undefined}
      diffRequest={{ path: 'README.md', id: 1 }}
    />,
  )
  await expect.element(screen.getByTitle('README.md').first()).toBeVisible()
  await screen.rerender(
    <SourceControlPanel
      inline
      open
      onOpenChange={() => undefined}
      diffRequest={{ path: 'notes.md', id: 2 }}
    />,
  )
  await expect.element(screen.getByTitle('notes.md').first()).toBeVisible()
  expect(diffs).toEqual(['README.md', 'notes.md'])
})

afterEach(expectEveryRequestMocked)
