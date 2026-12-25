import { useState } from 'react'
import { FolderOpenIcon } from 'lucide-react'

import { Button } from '../../../components/ui/button'
import { ErrorMessage } from '../../../components/ui/ErrorMessage/ErrorMessage'
import { desktopBridge } from '../../../utils/host/host/host'

export function OpenProjectFolderButton() {
  const [error, setError] = useState('')
  const bridge = desktopBridge()
  if (!bridge) return null
  return (
    <div className='flex shrink-0 flex-col items-end gap-1'>
      <Button
        type='button'
        variant='outline'
        size='sm'
        onClick={() => {
          setError('')
          void bridge
            .revealProject()
            .catch((failure: unknown) =>
              setError(failure instanceof Error ? failure.message : String(failure)),
            )
        }}
      >
        <FolderOpenIcon data-icon='inline-start' />
        {bridge.isMac ? 'Open in Finder' : 'Open Folder'}
      </Button>
      {error ? <ErrorMessage size='sm' message={error} /> : null}
    </div>
  )
}
