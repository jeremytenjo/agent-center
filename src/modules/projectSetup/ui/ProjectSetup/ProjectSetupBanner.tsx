import { useState } from 'react'
import { WrenchIcon } from 'lucide-react'

import { AgentConversationPane } from '../../../conversations/ui/AgentConversationPane/AgentConversationPane'
import { Button } from '../../../../components/ui/button'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../../../components/ui/dialog'
import { useProjectSetup } from '../../lib/useProjectSetup/useProjectSetup'
import { useSetupProvider } from '../../lib/useSetupProvider/useSetupProvider'
import { startProjectSetupChat } from '../../lib/projectSetup/projectSetup'

export function ProjectSetupBanner() {
  const setup = useProjectSetup()
  const provider = useSetupProvider()
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState('')
  const [conversationId, setConversationId] = useState<string | null>(null)
  if (!setup.needsSetup) return null

  const start = async (): Promise<void> => {
    if (starting) return
    setStarting(true)
    setError('')
    try {
      const result = await startProjectSetupChat({ issues: setup.issues })
      setConversationId(result.conversationId)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setStarting(false)
    }
  }

  return (
    <>
      <div className='flex flex-col gap-3 rounded-xl border border-warning/30 bg-warning/10 p-4 sm:flex-row sm:items-start'>
        <WrenchIcon aria-hidden='true' className='mt-0.5 size-4 shrink-0 text-warning' />
        <div className='min-w-0 flex-1'>
          <p className='text-sm font-medium'>This project needs setup</p>
          <ul className='mt-1.5 list-disc pl-4 text-xs text-muted-foreground'>
            {setup.issues.map((issue) => (
              <li key={issue.id}>{issue.title}</li>
            ))}
          </ul>
          {error ? <ErrorMessage size='sm' message={error} className='mt-2' /> : null}
        </div>
        {provider.loading ? null : provider.ready ? (
          <Button
            type='button'
            size='sm'
            className='shrink-0'
            disabled={starting}
            onClick={() => void start()}
          >
            {starting ? 'Starting…' : 'Set up with agent'}
          </Button>
        ) : (
          <Button asChild size='sm' variant='outline' className='shrink-0'>
            <a href='#/agent-center/settings/general'>Add AI provider</a>
          </Button>
        )}
      </div>
      <Dialog
        open={conversationId !== null}
        onOpenChange={(open) => {
          if (!open) setConversationId(null)
        }}
      >
        <DialogContent className='flex h-[min(80vh,760px)] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl'>
          <DialogHeader className='border-b border-border px-4 py-3'>
            <DialogTitle>Project setup</DialogTitle>
            <DialogDescription>
              The setup agent has the detected issues and can fix them with you.
            </DialogDescription>
          </DialogHeader>
          {conversationId ? (
            <div className='flex min-h-0 flex-1 flex-col'>
              <AgentConversationPane
                conversationId={conversationId}
                onBack={() => setConversationId(null)}
              />
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  )
}
