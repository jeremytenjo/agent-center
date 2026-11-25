import { useState } from 'react'
import { FolderOpenIcon } from 'lucide-react'

import { Button } from '../../../components/ui/button'

export function OpenProjectFolderButton() {
  const [error, setError] = useState('')
  if (!window.agentCenterDesktop) return null
  return (
    <div className='flex shrink-0 flex-col items-end gap-1'>
      <Button
        type='button'
        variant='outline'
        size='sm'
        onClick={() => {
          setError('')
          void window.agentCenterDesktop
            ?.revealProject()
            .catch((failure: unknown) =>
              setError(failure instanceof Error ? failure.message : String(failure)),
            )
        }}
      >
        <FolderOpenIcon data-icon='inline-start' />
        {window.agentCenterDesktop.isMac ? 'Open in Finder' : 'Open Folder'}
      </Button>
      {error ? (
        <p role='alert' className='text-xs text-destructive'>
          {error}
        </p>
      ) : null}
    </div>
  )
}
