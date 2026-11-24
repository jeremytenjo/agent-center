import { useEffect, useRef, useState } from 'react'
import {
  CheckCircle2Icon,
  CircleIcon,
  RefreshCwIcon,
  SettingsIcon,
  WrenchIcon,
} from 'lucide-react'

import { AgentConversationPane } from '../AgentConversationPane/AgentConversationPane'
import { SetupProviderPicker } from './SetupProviderPicker/SetupProviderPicker'
import { Button } from '../ui/button'
import { Progress } from '../ui/progress'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog'
import { useProjectSetup } from '../../hooks/useProjectSetup/useProjectSetup'
import { useSetupProvider } from '../../hooks/useSetupProvider/useSetupProvider'
import { startProjectSetupChat } from '../../lib/projectSetup/projectSetup'
import { apiPost } from '../../utils/api'

/** Full-height rail that talks to the project setup agent. */
export function ProjectSetupSidebar() {
  const setup = useProjectSetup()
  const provider = useSetupProvider()
  const [conversationId, setConversationId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [restartOpen, setRestartOpen] = useState(false)
  const [restarting, setRestarting] = useState(false)
  const request = useRef<Promise<string> | null>(null)
  const checks = [
    { id: 'git', label: 'Git repository' },
    { id: 'config', label: 'Project configuration' },
    { id: 'dev', label: 'Dev or preview command' },
  ] as const
  const completed = checks.filter(
    (check) => !setup.issues.some((issue) => issue.id === check.id),
  ).length

  const restart = async (): Promise<void> => {
    if (restarting) return
    setRestartOpen(false)
    setRestarting(true)
    setError('')
    try {
      // A supervisor left over from an older build keeps stale settings and
      // runtime errors alive. Recycle it first so the fresh chat starts clean.
      await apiPost({ path: '/api/agent-runtime/restart', body: {} })
      setup.refresh()
      provider.refresh()
      if (conversationId)
        await apiPost({
          path: `/api/agent-conversations/${encodeURIComponent(conversationId)}/title`,
          body: { title: 'Project setup (previous)' },
        }).catch(() => undefined)
      const result = await startProjectSetupChat({ issues: setup.issues, fresh: true })
      setConversationId(result.conversationId)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setRestarting(false)
    }
  }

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
        <div className='ml-auto flex items-center gap-0.5'>
          <Button
            type='button'
            variant='ghost'
            size='icon-sm'
            aria-label='Restart setup assistant'
            title='Restart setup assistant'
            disabled={restarting || !provider.ready || !conversationId}
            onClick={() => setRestartOpen(true)}
          >
            <RefreshCwIcon className={restarting ? 'animate-spin' : undefined} />
          </Button>
          <Button asChild variant='ghost' size='icon-sm'>
            <a
              href='#/agent-center/settings/defaults'
              aria-label='Project settings'
              title='Project settings'
            >
              <SettingsIcon />
            </a>
          </Button>
        </div>
      </div>
      {!setup.loading && (
        <section
          aria-label='Setup progress'
          className='flex shrink-0 flex-col gap-3 border-b border-border pb-3'
        >
          <div className='flex items-center justify-between gap-2 text-xs'>
            <h3 className='font-medium'>Setup progress</h3>
            <span className='text-muted-foreground'>
              {completed} of {checks.length} complete
            </span>
          </div>
          <Progress
            value={(completed / checks.length) * 100}
            aria-label='Setup progress'
            aria-valuetext={`${completed} of ${checks.length} complete`}
          />
          <ul className='flex flex-col gap-2'>
            {checks.map((check) => {
              const done = !setup.issues.some((issue) => issue.id === check.id)
              return (
                <li key={check.id} className='flex items-center gap-2 text-xs'>
                  {done ? (
                    <CheckCircle2Icon
                      aria-hidden='true'
                      className='size-4 shrink-0 text-success'
                    />
                  ) : (
                    <CircleIcon
                      aria-hidden='true'
                      className='size-4 shrink-0 text-muted-foreground'
                    />
                  )}
                  <span>{check.label}</span>
                  <span className='sr-only'>{done ? 'Complete' : 'Incomplete'}</span>
                </li>
              )
            })}
          </ul>
        </section>
      )}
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
            key={conversationId}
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
      <AlertDialog open={restartOpen} onOpenChange={setRestartOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Restart setup assistant?</AlertDialogTitle>
            <AlertDialogDescription>
              This restarts the agent runtime and starts a fresh setup conversation, which
              clears stale runtime errors. The current thread stays in Agents as “Project
              setup (previous)”, including any unfinished work.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void restart()}>Restart</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </aside>
  )
}
