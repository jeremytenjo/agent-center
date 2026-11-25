import { useEffect, useRef, useState, type ReactNode } from 'react'

import { SetupProviderDialog } from '../../components/ProjectSetup/SetupProviderDialog/SetupProviderDialog'
import type { SetupProviderChoice } from '../../components/ProjectSetup/SetupProviderConnect/SetupProviderConnect'
import {
  appendSetupMessages,
  projectSettingsCta,
} from '../../lib/projectSetup/projectSetup'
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
}): { onCta: (cta: AgentConversationCta) => void; dialog: ReactNode } {
  const provider = useSetupProvider()
  const [choice, setChoice] = useState<SetupProviderChoice | null>(null)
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
            text: 'Provider connected. Agent Center will use it for the Agent Center Assistant and every agent conversation.',
            ctas: [projectSettingsCta],
          },
        ],
      })
    })()
  }, [
    props.conversationId,
    props.isSetupConversation,
    provider.effort,
    provider.modelId,
    provider.ready,
  ])

  const onCta = (cta: AgentConversationCta): void => {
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
    dialog: (
      <SetupProviderDialog
        provider={choice}
        onOpenChange={(open) => {
          if (open) return
          expectConfirmation.current = false
          setChoice(null)
        }}
        onChanged={provider.refresh}
        onConnected={() => setChoice(null)}
      />
    ),
  }
}
