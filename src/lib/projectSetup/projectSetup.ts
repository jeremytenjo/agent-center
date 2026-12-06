import { clearAgentDraft, readAgentDraft } from '../agentDrafts'
import { apiGet, apiPost } from '../../utils/api'
import type { ProjectConfigView } from '../../schemas/projectConfig.schema'
import {
  SETUP_ASSISTANT_AGENT_TYPE_ID,
  type AgentConversationCta,
} from '../../schemas/agentType.schema'
import type {
  AgentModelSettingsView,
  AgentModelSummary,
} from '../../schemas/agentModel.schema'
import { projectSettingsCta, providerSetupMessage } from './providerSetupSteps'

export type ProjectSetupIssue = {
  id: 'git' | 'config' | 'dev'
  title: string
  detail: string
}

/** A manually added setup assistant message; CTAs render as chat actions. */
export type SetupMessage = {
  text: string
  ctas?: AgentConversationCta[]
}

export {
  isLegacyProviderSetupMessage,
  projectSettingsCta,
  providerSetupMessage,
} from './providerSetupSteps'

export const setupCompleteMessage =
  'Everything is set up. Have fun! The Agent Center Assistant stays in your agents list whenever you need help with updates, migrations, or anything else in Agent Center.'

/** One assistant message per missing setup item, then the config questions. */
export function projectSetupMessages(props: { issues: ProjectSetupIssue[] }): {
  messages: string[]
} {
  const messages = props.issues.map((issue) => `**${issue.title}**\n\n${issue.detail}`)
  if (props.issues.some((issue) => issue.title === 'No agent-center.config.ts'))
    messages.push(
      [
        'I can create a minimal `agent-center.config.ts` for this project. To set it up I need:',
        '',
        '1. Where should the file live? The project root is the default.',
        '2. Which npm script starts the dev server? The default is `dev` (`npm run dev`).',
        '3. Should agents use separate worktrees? The default is a shared workspace.',
        '4. Which code formatter should Agent Center use when it writes files: oxfmt, Prettier, Biome, or none? The default is the one this project already sets up; I’ll check it and help set one up if it’s missing.',
        '',
        'I’ll use `preview.npmScript` for an npm script that serves the port in `PORT`, or `preview.command` + `preview.args` with `{port}` when the script uses a fixed port. I’ll set `workspaces.agentWorktrees` only when you choose separate worktrees.',
        '',
        "I’ll write the file with Agent Center’s helper so it gets types and editor support: `import { defineAgentCenterConfig } from '@agent-center/schemas/define'`, then `export default defineAgentCenterConfig({ ... })`.",
        '',
        'Reply with your answers. I’ll create the config at that location, verify that Agent Center loads it and formats with your formatter, and tell you what I wrote.',
      ].join('\n'),
    )
  if (messages.length === 0) messages.push(setupCompleteMessage)
  return { messages }
}

export async function recordSetupCompletion(props: {
  conversationId: string
}): Promise<void> {
  await apiPost({
    path: `/api/agent-conversations/${encodeURIComponent(props.conversationId)}/setup-messages`,
    body: { messages: [{ text: setupCompleteMessage, ctas: [projectSettingsCta] }] },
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

/** Finds the existing setup conversation or starts a new Task agent for it. */
export async function startProjectSetupChat(props: {
  issues: ProjectSetupIssue[]
  fresh?: boolean
  needsProvider?: boolean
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
  const baseMessages = projectSetupMessages({ issues: props.issues }).messages.filter(
    (text) => !(props.needsProvider && text === setupCompleteMessage),
  )
  const messages: SetupMessage[] = baseMessages.map((text) => {
    const issue = props.issues.find((candidate) => text.includes(candidate.title))
    const actionable = issue?.id === 'config' || issue?.id === 'dev'
    return {
      text,
      ...(text === setupCompleteMessage || actionable
        ? { ctas: [projectSettingsCta] }
        : {}),
    }
  })
  // Without a provider the assistant cannot reply, so the steps come first.
  if (props.needsProvider) messages.unshift(providerSetupMessage)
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

export function deriveProjectSetupIssues(props: {
  config: ProjectConfigView | undefined
  isRepo: boolean | undefined
  scripts: { name: string }[] | undefined
  /** False when the project has no package.json; it then needs no dev script. */
  hasPackageJson?: boolean
}): ProjectSetupIssue[] {
  const issues: ProjectSetupIssue[] = []
  if (props.isRepo === false) {
    issues.push({
      id: 'git',
      title: 'Not a Git repository',
      detail:
        'Agent Center needs Git at the project root for branches, worktrees, and features.',
    })
  }
  if (props.config) {
    if (props.config.source === 'default') {
      issues.push({
        id: 'config',
        title: 'No agent-center.config.ts',
        detail:
          'Add a project config so Agent Center knows the feature and preview settings.',
      })
    } else if (props.config.diagnostics.length > 0) {
      issues.push({
        id: 'config',
        title: 'Invalid agent-center.config.ts',
        detail: props.config.diagnostics
          .map((diagnostic) => diagnostic.message)
          .join(' '),
      })
    }
  }
  const configuredScript =
    props.config?.config.preview.npmScript ?? props.config?.config.preview.script
  // Previews prefer the project's `web` script and fall back to `dev`.
  const fallbackScript = props.scripts?.some((script) => script.name === 'web')
    ? 'web'
    : 'dev'
  const hasDevScript = Boolean(
    props.scripts?.some((script) => script.name === (configuredScript ?? fallbackScript)),
  )
  const hasPreviewCommand = Boolean(props.config?.config.preview.command)
  if (
    props.config &&
    props.scripts &&
    props.hasPackageJson !== false &&
    !hasDevScript &&
    !hasPreviewCommand
  ) {
    issues.push({
      id: 'dev',
      title: 'No dev or preview script',
      detail:
        'Add a dev script or configure preview.command so the project can run in the browser.',
    })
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
