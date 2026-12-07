import { useEffect, useRef, useState, type ReactNode } from 'react'

import { SetupProviderDialog } from '../../components/ProjectSetup/SetupProviderDialog/SetupProviderDialog'
import type { SetupProviderChoice } from '../../components/ProjectSetup/SetupProviderConnect/SetupProviderConnect'
import { appendSetupMessages } from '../../lib/projectSetup/projectSetup'
import { requestComposerFocus } from '../../lib/composerFocus/composerFocus'
import type { AgentConversationCta } from '../../schemas/agentType.schema'
import { apiPost } from '../../utils/api'
import { useSetupProvider } from '../useSetupProvider/useSetupProvider'

/**
 * Handle the provider actions a setup message can offer. The choice lives in
 * the conversation; this hook opens the connection flow, binds the setup
 * conversation to the connected model, and records the confirmation as a
 * message in the same conversation.
 */
export function useSetupProviderCta(props: {
  conversationId: string
  isSetupConversation: boolean
}): {
  onCta: (cta: AgentConversationCta) => void
  openPicker: () => void
  waiting: boolean
  dialog: ReactNode
} {
  const provider = useSetupProvider()
  const [choice, setChoice] = useState<SetupProviderChoice | null>(null)
  const [choosing, setChoosing] = useState(false)
  const expectConfirmation = useRef(false)

  useEffect(() => {
    if (!props.isSetupConversation || !provider.ready || !expectConfirmation.current)
      return
    expectConfirmation.current = false
    void (async () => {
      if (provider.modelId)
        await apiPost({
          path: `/api/agent-conversations/${encodeURIComponent(props.conversationId)}/model`,
          body: {
            modelId: provider.modelId,
            ...(provider.effort ? { effort: provider.effort } : {}),
          },
        }).catch(() => undefined)
      await appendSetupMessages({
        conversationId: props.conversationId,
        messages: [
          {
            text: 'Provider connected. Send a message to get started.',
          },
        ],
      }).catch(() => undefined)
      requestComposerFocus()
    })()
  }, [
    props.conversationId,
    props.isSetupConversation,
    provider.effort,
    provider.modelId,
    provider.ready,
  ])

  const openPicker = (): void => setChoosing(true)
  const onCta = (cta: AgentConversationCta): void => {
    if (cta.action === 'setup-provider:choose') return openPicker()
    if (
      cta.action !== 'setup-provider:openai' &&
      cta.action !== 'setup-provider:deepseek'
    )
      return
    expectConfirmation.current = true
    setChoice(cta.action === 'setup-provider:openai' ? 'openai' : 'deepseek')
  }

  return {
    onCta,
    openPicker,
    waiting: props.isSetupConversation && !provider.loading && !provider.ready,
    dialog: (
      <SetupProviderDialog
        provider={choice}
        choosing={choosing}
        onChoose={(choice) => {
          expectConfirmation.current = true
          setChoosing(false)
          setChoice(choice)
        }}
        onOpenChange={(open) => {
          if (open) return
          expectConfirmation.current = false
          setChoosing(false)
          setChoice(null)
        }}
        onChanged={provider.refresh}
        onConnected={() => setChoice(null)}
      />
    ),
  }
}
