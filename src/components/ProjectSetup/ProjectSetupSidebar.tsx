import { useEffect, useRef, useState } from 'react'
import { SettingsIcon, WrenchIcon } from 'lucide-react'

import { AgentConversationPane } from '../AgentConversationPane/AgentConversationPane'
import { SetupProviderPicker } from './SetupProviderPicker/SetupProviderPicker'
import { Button } from '../ui/button'
import { useProjectSetup } from '../../hooks/useProjectSetup/useProjectSetup'
import { useSetupProvider } from '../../hooks/useSetupProvider/useSetupProvider'
import { startProjectSetupChat } from '../../lib/projectSetup/projectSetup'

/** Full-height rail that talks to the project setup agent. */
export function ProjectSetupSidebar() {
  const setup = useProjectSetup()
  const provider = useSetupProvider()
  const [conversationId, setConversationId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const request = useRef<Promise<string> | null>(null)

  useEffect(() => {
    if (!setup.needsSetup || !provider.ready || conversationId !== null) return
    let cancelled = false
    request.current ??= startProjectSetupChat({ issues: setup.issues })
      .then((result) => result.conversationId)
      .catch((failure: unknown) => {
        request.current = null
        throw failure
      })
    void request.current.then(
      (id) => {
        if (!cancelled) setConversationId(id)
      },
      (failure: unknown) => {
        if (!cancelled)
          setError(failure instanceof Error ? failure.message : String(failure))
      },
    )
    return () => {
      cancelled = true
    }
  }, [conversationId, provider.ready, setup.needsSetup])

  if (!setup.needsSetup) return null

  return (
    <aside
      aria-label='Project setup'
      className='flex w-80 shrink-0 flex-col gap-3 self-stretch overflow-hidden border-r border-border bg-muted/20 p-4'
    >
      <div className='flex shrink-0 items-center gap-2'>
        <WrenchIcon aria-hidden='true' className='size-4 text-warning' />
        <h2 className='text-sm font-medium'>Setup assistant</h2>
        <Button asChild variant='ghost' size='icon-sm' className='ml-auto'>
          <a
            href='#/agent-center/settings/defaults'
            aria-label='Project settings'
            title='Project settings'
          >
            <SettingsIcon />
          </a>
        </Button>
      </div>
      {error ? (
        <p role='alert' className='shrink-0 text-xs text-pretty text-destructive'>
          {error}
        </p>
      ) : provider.loading ? (
        <p role='status' className='text-xs text-muted-foreground'>
          Checking the AI provider…
        </p>
      ) : !provider.ready ? (
        <SetupProviderPicker onChanged={provider.refresh} />
      ) : conversationId ? (
        <div className='flex min-h-0 flex-1 flex-col'>
          <AgentConversationPane
            conversationId={conversationId}
            autoFocus={false}
            onSettled={setup.refresh}
          />
        </div>
      ) : (
        <p role='status' className='text-xs text-muted-foreground'>
          Starting the setup conversation…
        </p>
      )}
    </aside>
  )
}
