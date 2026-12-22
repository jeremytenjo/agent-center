import { useEffect, useRef, useState, type ReactNode } from 'react'

import { SetupProviderDialog } from '@agent-center/modules/projectSetup/ui/ProjectSetup/SetupProviderDialog/SetupProviderDialog'
import { providerLabel } from '@agent-center/modules/projectSetup/ui/ProjectSetup/ProviderSetupSteps/ProviderSetupSteps'
import type { SetupProviderChoice } from '@agent-center/modules/projectSetup/ui/ProjectSetup/SetupProviderConnect/SetupProviderConnect'
import { finishProviderSetup } from '../../lib/projectSetup/projectSetup'
import { requestComposerFocus } from '@agent-center/modules/conversations/lib/composerFocus/composerFocus'
import type {
  AgentConversationCta,
  QuestionAnswerRecord,
} from '@agent-center/schemas/agentType.schema'
import { useSetupProvider } from '../../lib/useSetupProvider/useSetupProvider'

type Pending = { provider: string; answers: QuestionAnswerRecord[] }

/**
 * Handle the provider actions a setup message can offer (older conversations
 * carry them as buttons; new ones ask with cards under the thread). Opens the
 * connection flow, then runs the setup conversation on the connected model and
 * records the answers in the same conversation.
 */
export function useSetupProviderCta(props: {
  conversationId: string
  isSetupConversation: boolean
}): {
  onCta: (cta: AgentConversationCta) => void
  openPicker: () => void
  /** Record a provider connected from the cards under the thread. */
  connected: (provider: SetupProviderChoice, answers: QuestionAnswerRecord[]) => void
  waiting: boolean
  dialog: ReactNode
} {
  const provider = useSetupProvider()
  const [choice, setChoice] = useState<SetupProviderChoice | null>(null)
  const [choosing, setChoosing] = useState(false)
  const pending = useRef<Pending | null>(null)

  // The model is only known once the settings show the provider ready.
  useEffect(() => {
    if (!props.isSetupConversation || !provider.ready || !pending.current) return
    const done = pending.current
    pending.current = null
    void finishProviderSetup({
      conversationId: props.conversationId,
      modelId: provider.modelId,
      effort: provider.effort,
      ...done,
    })
      .catch(() => undefined)
      .finally(requestComposerFocus)
  }, [
    props.conversationId,
    props.isSetupConversation,
    provider.effort,
    provider.modelId,
    provider.ready,
  ])

  const connected = (choice: SetupProviderChoice, answers: QuestionAnswerRecord[]) => {
    pending.current = { provider: providerLabel(choice), answers }
    setChoosing(false)
    setChoice(null)
    provider.refresh()
  }
  const openPicker = (): void => setChoosing(true)
  const onCta = (cta: AgentConversationCta): void => {
    if (cta.action === 'setup-provider:choose') return openPicker()
    if (cta.action === 'setup-provider:openai') setChoice('openai')
    else if (cta.action === 'setup-provider:deepseek') setChoice('deepseek')
  }

  return {
    onCta,
    openPicker,
    connected,
    waiting: props.isSetupConversation && !provider.loading && !provider.ready,
    dialog: (
      <SetupProviderDialog
        provider={choice}
        choosing={choosing}
        onOpenChange={(open) => {
          if (open) return
          setChoosing(false)
          setChoice(null)
        }}
        onChanged={provider.refresh}
        onConnected={(answers, picked) => {
          const chosen = picked ?? choice
          if (chosen) connected(chosen, answers ?? [])
        }}
      />
    ),
  }
}
