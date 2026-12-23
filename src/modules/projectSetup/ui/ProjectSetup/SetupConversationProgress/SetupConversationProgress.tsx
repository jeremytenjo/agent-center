import { useState, type MutableRefObject } from 'react'

import { useProjectSetup } from '../../../lib/useProjectSetup/useProjectSetup'
import { useSetupProvider } from '../../../lib/useSetupProvider/useSetupProvider'
import { appendSetupMessages } from '../../../lib/projectSetup/projectSetup'
import {
  deferSetupStep,
  useSetupDeferrals,
} from '../../../lib/projectSetup/setupDeferrals'
import type { QuestionAnswerRecord } from '../../../../../schemas/agentType.schema'
import { apiPost } from '../../../../../utils/api/api/api'
import { Button } from '../../../../../components/ui/button'
import { ProviderSetupSteps } from '../ProviderSetupSteps/ProviderSetupSteps'
import type { SetupProviderChoice } from '../SetupProviderConnect/SetupProviderConnect'
import { SetupStepCard } from '../SetupStepCard/SetupStepCard'

const GIT_QUESTION = 'Set up Git for this folder?'
const CONFIG_QUESTION = 'agent-center.config.ts needs fixing. How should it be fixed?'

const configFixMessage =
  "Fix this project’s agent-center.config.ts. Inspect it first, keep what I wrote, write it with defineAgentCenterConfig from '@agent-center/schemas/define', and verify that Agent Center loads it."
const configCreateMessage =
  "Create this project’s agent-center.config.ts with the default settings, using defineAgentCenterConfig from '@agent-center/schemas/define', and verify that Agent Center loads it."

/**
 * The setup steps left in the Project setup conversation, asked as cards under
 * the thread one at a time: connect a provider, set up Git, fix a broken
 * config. Each answer leaves an "Answered" line in the thread. A missing config
 * never shows here: the default one is written without asking.
 */
export function SetupConversationProgress(props: {
  conversationId: string
  canSend: boolean
  onStart: (message: string) => void
  onProviderConnected: (
    provider: SetupProviderChoice,
    answers: QuestionAnswerRecord[],
  ) => void
  typedAnswerRef?: MutableRefObject<((text: string) => boolean) | null>
}) {
  const setup = useProjectSetup()
  const provider = useSetupProvider()
  const deferred = useSetupDeferrals(props.conversationId)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (setup.loading || provider.loading) return null

  const record = (answers: QuestionAnswerRecord[], text: string): void =>
    void appendSetupMessages({
      conversationId: props.conversationId,
      messages: [{ text, answers }],
    })
  const later = (id: (typeof setup.issues)[number]['id'], question: string): void => {
    record([{ question, answer: 'Not now' }], 'Left for later.')
    deferSetupStep({ conversationId: props.conversationId, id })
  }

  if (!provider.ready)
    return (
      <section aria-label='Project setup' className='shrink-0 px-1'>
        <ProviderSetupSteps
          autoFocus
          onChanged={provider.refresh}
          onConnected={props.onProviderConnected}
          actions={
            <Button
              type='button'
              size='sm'
              variant='ghost'
              onClick={() =>
                window.dispatchEvent(
                  new CustomEvent('workspace-show-panel', { detail: 'files' }),
                )
              }
            >
              Browse files
            </Button>
          }
        />
      </section>
    )

  const pending = setup.issues.find((issue) => !deferred.includes(issue.id))
  if (!pending) return null

  if (pending.id === 'git')
    return (
      <section aria-label='Project setup' className='shrink-0 px-1'>
        <SetupStepCard
          question={GIT_QUESTION}
          detail={pending.detail}
          busy={busy}
          error={error}
          typedAnswerRef={props.typedAnswerRef}
          options={[
            {
              id: 'init',
              label: 'Initialize Git',
              description: 'Runs git init here. Your files stay uncommitted.',
              recommended: true,
            },
            {
              id: 'later',
              label: 'Not now',
              description: 'You can ask the assistant to set it up later.',
            },
          ]}
          onPick={(id) => {
            if (id === 'later') return later('git', GIT_QUESTION)
            setBusy(true)
            setError(null)
            void apiPost({ path: '/api/project/git-init', body: {} })
              .then(() => {
                record(
                  [{ question: GIT_QUESTION, answer: 'Initialize Git' }],
                  'Git is set up.',
                )
                setup.refresh()
              })
              .catch((failure: unknown) =>
                setError(failure instanceof Error ? failure.message : String(failure)),
              )
              .finally(() => setBusy(false))
          }}
        />
      </section>
    )

  const missing = pending.id === 'config-missing'
  return (
    <section aria-label='Project setup' className='shrink-0 px-1'>
      <SetupStepCard
        question={missing ? 'Add agent-center.config.ts?' : CONFIG_QUESTION}
        detail={pending.detail}
        busy={!props.canSend}
        typedAnswerRef={props.typedAnswerRef}
        options={[
          {
            id: 'assistant',
            label: missing
              ? 'Ask the assistant to add it'
              : 'Ask the assistant to fix it',
            recommended: true,
          },
          {
            id: 'later',
            label: missing ? 'Not now' : 'I’ll fix it myself',
          },
        ]}
        onPick={(id) => {
          if (id === 'later')
            return later(
              pending.id,
              missing ? 'Add agent-center.config.ts?' : CONFIG_QUESTION,
            )
          props.onStart(missing ? configCreateMessage : configFixMessage)
        }}
      />
    </section>
  )
}
