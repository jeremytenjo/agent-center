import {
  clearAgentDraft,
  readAgentDraft,
} from '@agent-center/modules/conversations/lib/agentDrafts/agentDrafts'
import { apiGet, apiPost } from '@agent-center/utils/api/api/api'
import type { ProjectConfigView } from '@agent-center/schemas/projectConfig.schema'
import {
  SETUP_ASSISTANT_AGENT_TYPE_ID,
  type AgentConversationCta,
  type QuestionAnswerRecord,
} from '@agent-center/schemas/agentType.schema'
import type {
  AgentModelSettingsView,
  AgentModelSummary,
} from '@agent-center/schemas/agentModel.schema'

export type ProjectSetupIssue = {
  /** A missing config is written with the defaults; an invalid one is the person's to fix. */
  id: 'git' | 'config-missing' | 'config-invalid'
  title: string
  detail: string
}

/** A manually added setup assistant message; CTAs render as chat actions. */
export type SetupMessage = {
  text: string
  ctas?: AgentConversationCta[]
  /** A setup step the human answered, shown as its "Answered" line. */
  answers?: QuestionAnswerRecord[]
}

export {
  isProviderSetupMessage,
  projectSettingsCta,
  providerSetupMessage,
} from '../../core/providerSetupSteps/providerSetupSteps'

/** The first thing a setup conversation says when no provider is connected. */
export const setupIntroMessage =
  'Agents need an AI provider to work. That’s the only thing Agent Center requires. Pick how you’d like to connect below.'

/** The first thing it says when only project steps remain. */
export const setupStepsMessage =
  'This project needs a little setup before agents can work in it. Pick an option below.'

export const configCreatedMessage =
  'I added `agent-center.config.ts` with the default settings. Ask me if you want to change anything, like a browser preview or a separate workspace for each agent.'

export const setupCompleteMessage =
  'Everything is set up. Have fun! The Agent Center Assistant stays in your agents list whenever you need help with updates, migrations, or anything else in Agent Center.'

/**
 * Sent as the person's own message once setup is done, so the assistant speaks
 * first with one question instead of leaving them to work out what to ask.
 */
export const setupHandoffMessage =
  'Setup is done. I’m new to Agent Center, so keep it short. Look at what this project already has, then ask me one question where I can pick several options about what to do first, and include an option to leave it for later.'

/** What the setup conversation says when it starts: a lead sentence, never a list of problems. */
export function projectSetupMessages(props: {
  issues: ProjectSetupIssue[]
  needsProvider?: boolean
  configCreated?: boolean
}): { messages: string[] } {
  const messages: string[] = []
  if (props.needsProvider) messages.push(setupIntroMessage)
  else if (props.issues.length > 0) messages.push(setupStepsMessage)
  if (props.configCreated) messages.push(configCreatedMessage)
  if (messages.length === 0) messages.push(setupCompleteMessage)
  return { messages }
}

/** Hands the finished setup to the assistant, which answers with its first question. */
export async function sendSetupHandoff(props: { conversationId: string }): Promise<void> {
  await apiPost({
    path: `/api/agent-conversations/${encodeURIComponent(props.conversationId)}/messages`,
    body: { message: setupHandoffMessage, attachments: [] },
  })
}

export async function appendSetupMessages(props: {
  conversationId: string
  messages: SetupMessage[]
}): Promise<void> {
  if (props.messages.length === 0) return
  await apiPost({
    path: `/api/agent-conversations/${encodeURIComponent(props.conversationId)}/setup-messages`,
    body: { messages: props.messages },
  }).catch(() => undefined)
}

/** The old setup flow left its issue list in the composer; do not keep both. */
function clearLegacySetupDraft(props: { conversationId: string }): void {
  if (readAgentDraft('conversation', props.conversationId).startsWith('Help me set up '))
    clearAgentDraft('conversation', props.conversationId)
}

/**
 * The model the setup chat starts with: the Agent Center Assistant's type
 * default when its model is ready, else the first ready provider's default.
 */
export function setupModelChoice(settings: AgentModelSettingsView): {
  modelId: string
  effort: string
} {
  const typeDefault = settings.typeDefaults?.[SETUP_ASSISTANT_AGENT_TYPE_ID]
  if (
    typeDefault &&
    settings.models.some(
      (model) => model.id === typeDefault.modelId && model.enabled && model.ready,
    )
  )
    return { modelId: typeDefault.modelId, effort: typeDefault.effort }
  const provider = readSetupProvider(settings)
  return {
    modelId: provider.model?.id ?? settings.defaultModelId,
    effort: provider.model?.defaultEffort ?? settings.defaultEffort,
  }
}

/** Finds the existing setup conversation or starts a new one for it. */
export async function startProjectSetupChat(props: {
  issues: ProjectSetupIssue[]
  fresh?: boolean
  needsProvider?: boolean
  /** The default config was just written; say so once. */
  configCreated?: boolean
}): Promise<{ conversationId: string }> {
  const settings = await apiGet<AgentModelSettingsView>({
    path: '/api/agent-models',
  }).catch(() => null)
  if (!settings) {
    throw new Error(
      'Add an AI provider in project settings before starting the setup agent.',
    )
  }
  const { modelId, effort } = setupModelChoice(settings)
  // The steps themselves are cards under the thread; messages only lead in.
  const messages: SetupMessage[] = projectSetupMessages(props).messages.map((text) => ({
    text,
  }))
  const existing = props.fresh
    ? { conversations: [] }
    : await apiGet<{
        conversations: {
          id: string
          title?: string
          modelId?: string
          archivedAt?: string
          messages?: unknown[]
        }[]
      }>({ path: '/api/agent-conversations' }).catch(() => ({ conversations: [] }))
  const found = existing.conversations.find(
    (conversation) => conversation.title === 'Project setup' && !conversation.archivedAt,
  )
  if (found) {
    if (
      !settings.models.some(
        (model) => model.id === found.modelId && model.enabled && model.ready,
      )
    )
      await apiPost({
        path: `/api/agent-conversations/${encodeURIComponent(found.id)}/model`,
        body: { modelId, effort },
      }).catch(() => undefined)
    await appendSetupMessages({ conversationId: found.id, messages })
    clearLegacySetupDraft({ conversationId: found.id })
    return { conversationId: found.id }
  }
  const created = await apiPost<{ conversation: { id: string } }>({
    path: '/api/agent-conversations',
    body: {
      typeId: SETUP_ASSISTANT_AGENT_TYPE_ID,
      title: 'Project setup',
      modelId,
      effort,
    },
  })
  const conversationId = created.conversation.id
  await appendSetupMessages({ conversationId, messages })
  clearLegacySetupDraft({ conversationId })
  return { conversationId }
}

/**
 * Once a provider is connected from the setup conversation: run the
 * conversation on it and record the answers that led there.
 */
export async function finishProviderSetup(props: {
  conversationId: string
  modelId: string | null
  effort: string | null
  answers: QuestionAnswerRecord[]
  provider: string
}): Promise<void> {
  if (props.modelId)
    await apiPost({
      path: `/api/agent-conversations/${encodeURIComponent(props.conversationId)}/model`,
      body: { modelId: props.modelId, ...(props.effort ? { effort: props.effort } : {}) },
    }).catch(() => undefined)
  await appendSetupMessages({
    conversationId: props.conversationId,
    messages: [
      {
        text: `${props.provider} is connected.`,
        ...(props.answers.length ? { answers: props.answers } : {}),
      },
    ],
  })
}

export function deriveProjectSetupIssues(props: {
  config: ProjectConfigView | undefined
  isRepo: boolean | undefined
}): ProjectSetupIssue[] {
  const issues: ProjectSetupIssue[] = []
  if (props.isRepo === false) {
    issues.push({
      id: 'git',
      title: 'Not a Git repository',
      detail:
        'Agent Center uses Git for branches, worktrees, and features. This runs git init in the project folder; nothing is committed.',
    })
  }
  if (props.config) {
    if (props.config.source === 'default') {
      issues.push({
        id: 'config-missing',
        title: 'No agent-center.config.ts',
        detail:
          'Agent Center couldn’t add the default config file. The assistant can create it.',
      })
    } else if (props.config.diagnostics.length > 0) {
      issues.push({
        id: 'config-invalid',
        title: 'Invalid agent-center.config.ts',
        detail: props.config.diagnostics
          .map((diagnostic) => diagnostic.message)
          .join(' '),
      })
    }
  }
  return issues
}

export function readSetupProvider(settings: AgentModelSettingsView | undefined): {
  model: AgentModelSummary | null
  ready: boolean
} {
  const models = settings?.models.filter((model) => model.enabled) ?? []
  const ready = models.filter((model) => model.ready)
  const model =
    ready.find((candidate) => candidate.id === settings?.defaultModelId) ??
    ready[0] ??
    models.find((candidate) => candidate.id === settings?.defaultModelId) ??
    null
  return { model, ready: ready.length > 0 }
}
