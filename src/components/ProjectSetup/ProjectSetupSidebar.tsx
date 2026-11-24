import { useState } from 'react'
import { SettingsIcon, WrenchIcon } from 'lucide-react'

import { AgentConversationPane } from '../AgentConversationPane/AgentConversationPane'
import { Button } from '../ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog'
import { useProjectSetup } from '../../hooks/useProjectSetup/useProjectSetup'
import { useSetupProvider } from '../../hooks/useSetupProvider/useSetupProvider'
import { startProjectSetupChat } from '../../lib/projectSetup/projectSetup'
import { agentCenterSettingsLink } from '../../lib/agentFeatureUrl'

/** Left rail shown on the project home while the project still needs setup. */
export function ProjectSetupSidebar() {
  const setup = useProjectSetup()
  const provider = useSetupProvider()
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState('')
  const [conversationId, setConversationId] = useState<string | null>(null)
  if (!setup.needsSetup) return null
  const settings = agentCenterSettingsLink()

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
    <aside
      aria-label='Project setup'
      className='flex w-80 shrink-0 flex-col gap-4 self-stretch border-r border-border bg-muted/20 p-4'
    >
      <div className='flex items-center gap-2'>
        <WrenchIcon aria-hidden='true' className='size-4 text-warning' />
        <h2 className='text-sm font-medium'>This project needs setup</h2>
      </div>
      <p className='text-xs text-pretty text-muted-foreground'>
        Agent Center cannot plan or preview work yet. Chat with the setup agent to fix
        these, or open settings to do it yourself.
      </p>
      <ul className='flex flex-col gap-2'>
        {setup.issues.map((issue) => (
          <li
            key={issue.id}
            className='rounded-lg border border-border/70 bg-background/40 p-2.5'
          >
            <p className='text-xs font-medium'>{issue.title}</p>
            <p className='mt-0.5 text-[11px] text-pretty text-muted-foreground'>
              {issue.detail}
            </p>
          </li>
        ))}
      </ul>
      {error ? (
        <p role='alert' className='text-xs text-destructive'>
          {error}
        </p>
      ) : null}
      <div className='mt-auto flex flex-col gap-2'>
        {provider.loading ? null : provider.ready ? (
          <Button type='button' disabled={starting} onClick={() => void start()}>
            {starting ? 'Starting…' : 'Chat with setup agent'}
          </Button>
        ) : (
          <div className='flex flex-col gap-2 rounded-lg border border-border/70 bg-background/40 p-2.5'>
            <p className='text-xs text-pretty text-muted-foreground'>
              Add an AI provider in project settings to chat with the setup agent.
            </p>
            <Button asChild variant='outline' size='sm'>
              <a
                href={settings.href}
                target={settings.target}
                rel={settings.target ? 'noreferrer' : undefined}
              >
                Add AI provider
              </a>
            </Button>
          </div>
        )}
        <Button asChild variant='outline'>
          <a href='#/agent-center/settings/defaults'>
            <SettingsIcon aria-hidden='true' className='size-3.5' />
            Open project settings
          </a>
        </Button>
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
    </aside>
  )
}
