import { useEffect } from 'react'
import { composerFocusEvent } from '../../../../lib/composerFocus/composerFocus'
import type { ComposerCommand } from '../../../ComposerInput/ComposerInput'
import type {
  AgentConversation,
  AgentConversationCta,
} from '../../../../../../schemas/agentType.schema'
import { useConversationDraft } from '../../utils/useConversationDraft/useConversationDraft'
import { withAgentCenterParams } from '../../../../../../utils/navigation/agentFeatureUrl/agentFeatureUrl'
import { aiProviderRequiredMessage } from '../../../../../projectSetup/core/providerSetupSteps/providerSetupSteps'
import { composerCommandPrompt } from '../../utils/composerCommandPrompt/composerCommandPrompt'
import type { MutableRefObject, RefObject } from 'react'

/** Focuses the composer when another part of the app asks for it. */
export function useComposerFocusEvent(props: {
  composerRef: RefObject<HTMLTextAreaElement | null>
}) {
  const { composerRef } = props
  useEffect(() => {
    const focus = (): void => composerRef.current?.focus()
    window.addEventListener(composerFocusEvent, focus)
    return () => window.removeEventListener(composerFocusEvent, focus)
  }, [])
}

/** Composer commands, CTAs and the project settings link. */
export function paneCommands(props: {
  modelTriggerRef: MutableRefObject<HTMLButtonElement | null>
  fileInputRef: MutableRefObject<HTMLInputElement | null>
  openSourceControl: () => void
  composerDraft: ReturnType<typeof useConversationDraft>
  onSetupCta: (cta: AgentConversationCta) => void
}) {
  const { modelTriggerRef, fileInputRef, composerDraft } = props
  const openProjectSettings = (): void => {
    window.location.hash = withAgentCenterParams('#/agent-center/settings/general')
  }

  const handleCta = (cta: AgentConversationCta): void => {
    if (cta.action === 'settings:general') {
      openProjectSettings()
      return
    }
    props.onSetupCta(cta)
  }

  const runCommand = (command: ComposerCommand): void => {
    if (command === 'model') modelTriggerRef.current?.click()
    else if (command === 'attach') fileInputRef.current?.click()
    else if (command === 'source-control') props.openSourceControl()
    else if (command === 'settings') {
      openProjectSettings()
    } else if (command === 'clear') {
      composerDraft.clear()
    } else {
      const text = composerCommandPrompt({ command }).prompt
      if (text) composerDraft.write(text)
    }
  }

  return { openProjectSettings, handleCta, runCommand }
}

/** The stored and runtime errors worth an alert, not already shown in the thread. */
export function paneErrors(props: {
  conversation: AgentConversation
  runtimeError: string | null
  isProjectSetup: boolean
}) {
  const { conversation, isProjectSetup, runtimeError } = props
  const lastError = conversation.lastError ?? null
  // A recorded error already reads as a message in the thread; do not repeat it.
  const lastErrorRecorded = lastError
    ? conversation.messages.some(
        (message) =>
          message.role === 'error' && message.text.slice(0, 4_000) === lastError,
      )
    : false
  const showRuntimeError =
    runtimeError && !(isProjectSetup && runtimeError === aiProviderRequiredMessage)

  return {
    lastError: lastError && !lastErrorRecorded ? lastError : null,
    runtimeError: showRuntimeError ? runtimeError : null,
  }
}
