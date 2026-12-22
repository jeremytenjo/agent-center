import { afterEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'

import { SourceControlPanel } from '../../src/modules/sourceControl/ui/SourceControl/SourceControlPanel'

afterEach(() => vi.unstubAllGlobals())

test('Source control opens on the diff of the file it was opened for', async () => {
  const requests: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string) => {
      requests.push(path)
      if (path.startsWith('/api/source-control/status'))
        return Response.json({
          isRepo: true,
          branch: 'main',
          upstream: null,
          ahead: 0,
          behind: 0,
          files: [
            {
              path: 'README.md',
              status: 'M',
              untracked: false,
              staged: false,
              unstaged: true,
            },
          ],
          changedFiles: 1,
          commits: [],
          remoteLink: null,
        })
      if (path.startsWith('/api/source-control/diff'))
        return Response.json({
          path: 'README.md',
          diff: '--- a/README.md\n+++ b/README.md\n@@ -1 +1,2 @@\n # App\n+A logo\n',
          truncated: false,
          binary: false,
          media: null,
          workingAvailable: false,
          headAvailable: false,
        })
      return Response.json({})
    }),
  )

  const screen = await render(
    <SourceControlPanel open initialPath='README.md' onOpenChange={() => undefined} />,
  )

  await expect.element(screen.getByTitle('README.md').first()).toBeVisible()
  expect(requests).toContain('/api/source-control/diff?path=README.md')
})
