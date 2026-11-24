import { useEffect, useRef, useState } from 'react'
import { RefreshCwIcon, SettingsIcon, WrenchIcon, XIcon } from 'lucide-react'

import {
  AgentConversationPane,
  type AgentConversationPaneHandle,
} from '../AgentConversationPane/AgentConversationPane'
import { SetupProgress } from './SetupProgress/SetupProgress'
import { SetupProviderDialog } from './SetupProviderDialog/SetupProviderDialog'
import type { SetupProviderChoice } from './SetupProviderConnect/SetupProviderConnect'
import { Button } from '../ui/button'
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
import { useSetupAssistantVisibility } from '../../hooks/useSetupAssistantVisibility/useSetupAssistantVisibility'
import {
  appendSetupMessages,
  recordSetupCompletion,
  startProjectSetupChat,
} from '../../lib/projectSetup/projectSetup'
import { apiPost } from '../../utils/api'

/** Full-height rail that talks to the project setup agent. */
export function ProjectSetupSidebar() {
  const setup = useProjectSetup()
  const visibility = useSetupAssistantVisibility()
  const provider = useSetupProvider()
  const [conversationId, setConversationId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [restartOpen, setRestartOpen] = useState(false)
  const [restarting, setRestarting] = useState(false)
  const [closing, setClosing] = useState(false)
  const [closeError, setCloseError] = useState('')
  const request = useRef<Promise<string> | null>(null)
  const conversationPane = useRef<AgentConversationPaneHandle>(null)
  const [canSend, setCanSend] = useState(false)
  const completionRecorded = useRef<string | null>(null)
  const completionPending = useRef<string | null>(null)
  const [providerChoice, setProviderChoice] = useState<SetupProviderChoice | null>(null)
  const expectProviderConfirmation = useRef(false)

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
      const result = await startProjectSetupChat({
        issues: setup.issues,
        fresh: true,
        needsProvider: !provider.ready,
      })
      setConversationId(result.conversationId)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setRestarting(false)
    }
  }

  useEffect(() => {
    if (
      !visibility.visible ||
      visibility.loading ||
      setup.loading ||
      provider.loading ||
      conversationId !== null
    )
      return
    let cancelled = false
    request.current ??= startProjectSetupChat({
      issues: setup.issues,
      needsProvider: !provider.ready,
    })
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
  }, [
    conversationId,
    provider.loading,
    provider.ready,
    setup.loading,
    visibility.visible,
    visibility.loading,
  ])

  useEffect(() => {
    if (!conversationId || !provider.ready || !expectProviderConfirmation.current) return
    expectProviderConfirmation.current = false
    void (async () => {
      if (provider.modelId)
        await apiPost({
          path: `/api/agent-conversations/${encodeURIComponent(conversationId)}/model`,
          body: {
            modelId: provider.modelId,
            ...(provider.effort ? { effort: provider.effort } : {}),
          },
        }).catch(() => undefined)
      await appendSetupMessages({
        conversationId,
        messages: [
          {
            text: 'Provider connected. Agent Center will use it for the setup assistant and every agent conversation.',
          },
        ],
      })
    })()
  }, [conversationId, provider.effort, provider.modelId, provider.ready])

  useEffect(() => {
    if (
      !conversationId ||
      !visibility.visible ||
      setup.loading ||
      setup.needsSetup ||
      !provider.ready ||
      !canSend ||
      completionRecorded.current === conversationId ||
      completionPending.current === conversationId
    )
      return
    completionPending.current = conversationId
    void recordSetupCompletion({ conversationId })
      .then(() => {
        completionRecorded.current = conversationId
      })
      .catch(() => undefined)
      .finally(() => {
        completionPending.current = null
      })
  }, [
    conversationId,
    visibility.visible,
    setup.loading,
    setup.needsSetup,
    provider.ready,
    canSend,
  ])

  if (visibility.loading || !visibility.visible) return null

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
          <Button
            type='button'
            variant='ghost'
            size='icon-sm'
            aria-label='Close setup assistant'
            title='Close setup assistant'
            disabled={closing}
            onClick={() => {
              setClosing(true)
              setCloseError('')
              void visibility
                .setVisible(false)
                .catch((failure: unknown) =>
                  setCloseError(
                    failure instanceof Error ? failure.message : String(failure),
                  ),
                )
                .finally(() => setClosing(false))
            }}
          >
            <XIcon />
          </Button>
        </div>
      </div>
      {closeError ? (
        <p role='alert' className='shrink-0 text-xs text-destructive'>
          {closeError}
        </p>
      ) : null}
      {!setup.loading && (
        <SetupProgress
          issues={setup.issues}
          providerReady={provider.ready && !provider.loading}
          canSend={canSend && !restarting}
          onStart={(message) => void conversationPane.current?.sendMessage(message)}
        />
      )}
      {error ? (
        <p role='alert' className='shrink-0 text-xs text-pretty text-destructive'>
          {error}
        </p>
      ) : conversationId ? (
        <div className='flex min-h-0 flex-1 flex-col'>
          <AgentConversationPane
            key={conversationId}
            ref={conversationPane}
            onSendAvailabilityChange={setCanSend}
            conversationId={conversationId}
            autoFocus={false}
            onSettled={setup.refresh}
            onCta={(cta) => {
              if (
                cta.action === 'setup-provider:openai' ||
                cta.action === 'setup-provider:deepseek'
              ) {
                expectProviderConfirmation.current = true
                setProviderChoice(
                  cta.action === 'setup-provider:openai' ? 'openai' : 'deepseek',
                )
              }
            }}
          />
        </div>
      ) : (
        <p role='status' className='text-xs text-muted-foreground'>
          Starting the setup conversation…
        </p>
      )}
      <SetupProviderDialog
        provider={providerChoice}
        onOpenChange={(open) => {
          if (!open) setProviderChoice(null)
        }}
        onChanged={() => {
          provider.refresh()
          setup.refresh()
        }}
        onConnected={() => setProviderChoice(null)}
      />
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
