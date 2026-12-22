import { expect, test } from 'vitest'
import { render } from 'vitest-browser-react'

import { dispatchWorkspaceProjectFilesChanged } from '../../src/modules/workspace/lib/workspaceProjectFile/workspaceProjectFile'
import { useFileRevision } from '../../src/pages/WorkspacePage/FilePanel/utils/useFileRevision/useFileRevision'

function Revision(props: { path: string }) {
  const { revision } = useFileRevision({ path: props.path })
  return <p>revision {revision}</p>
}

test('a media tab gets a new revision only when its own file changes', async () => {
  const screen = await render(<Revision path='Resources/logo.svg' />)
  await expect.element(screen.getByText('revision 0')).toBeVisible()

  dispatchWorkspaceProjectFilesChanged({ paths: ['README.md'], structural: false })
  await expect.element(screen.getByText('revision 0')).toBeVisible()

  dispatchWorkspaceProjectFilesChanged({
    paths: ['README.md', 'Resources/logo.svg'],
    structural: false,
  })
  await expect.element(screen.getByText('revision 1')).toBeVisible()
})
