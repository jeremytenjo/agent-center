import { clearAgentDraft, readAgentDraft } from '../agentDrafts'
import { apiGet, apiPost } from '../../utils/api'
import type { ProjectConfigView } from '../../schemas/projectConfig.schema'
import type {
  AgentModelSettingsView,
  AgentModelSummary,
} from '../../schemas/agentModel.schema'

export type ProjectSetupIssue = {
  id: 'git' | 'config' | 'features' | 'dev'
  title: string
  detail: string
}

/** One assistant message per missing setup item. */
export function projectSetupMessages(props: { issues: ProjectSetupIssue[] }): {
  messages: string[]
} {
  return {
    messages: props.issues.map((issue) => `**${issue.title}**\n\n${issue.detail}`),
  }
}

async function seedSetupMessages(props: {
  conversationId: string
  messages: string[]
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

/** Finds the existing setup conversation or starts a new Task agent for it. */
export async function startProjectSetupChat(props: {
  issues: ProjectSetupIssue[]
}): Promise<{ conversationId: string }> {
  const settings = await apiGet<AgentModelSettingsView>({
    path: '/api/agent-models',
  }).catch(() => null)
  const provider = readSetupProvider(settings ?? undefined)
  if (!settings || !provider.model || !provider.ready) {
    throw new Error(
      'Add an AI provider in project settings before starting the setup agent.',
    )
  }
  const modelId = provider.model.id
  const effort = provider.model.defaultEffort ?? settings.defaultEffort
  const messages = projectSetupMessages({ issues: props.issues }).messages
  const existing = await apiGet<{
    conversations: {
      id: string
      title?: string
      archivedAt?: string
      messages?: unknown[]
    }[]
  }>({ path: '/api/agent-conversations' }).catch(() => ({ conversations: [] }))
  const found = existing.conversations.find(
    (conversation) => conversation.title === 'Project setup' && !conversation.archivedAt,
  )
  if (found) {
    await apiPost({
      path: `/api/agent-conversations/${encodeURIComponent(found.id)}/model`,
      body: { modelId, effort },
    }).catch(() => undefined)
    await seedSetupMessages({ conversationId: found.id, messages })
    clearLegacySetupDraft({ conversationId: found.id })
    return { conversationId: found.id }
  }
  const created = await apiPost<{ conversation: { id: string } }>({
    path: '/api/agent-conversations',
    body: {
      typeId: 'task',
      title: 'Project setup',
      modelId,
      effort,
    },
  })
  const conversationId = created.conversation.id
  await seedSetupMessages({ conversationId, messages })
  clearLegacySetupDraft({ conversationId })
  return { conversationId }
}

export function deriveProjectSetupIssues(props: {
  config: ProjectConfigView | undefined
  isRepo: boolean | undefined
  scripts: { name: string }[] | undefined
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
    if (!props.config.config.features.exists) {
      issues.push({
        id: 'features',
        title: 'No features directory',
        detail: `Create the ${props.config.config.features.path} directory to start planning features.`,
      })
    }
  }
  const hasDevScript = Boolean(props.scripts?.some((script) => script.name === 'dev'))
  const hasPreviewCommand = Boolean(props.config?.config.preview.command)
  if (props.config && props.scripts && !hasDevScript && !hasPreviewCommand) {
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
  const ready = models.find((model) => model.ready) ?? null
  const preferred = models.find((model) => model.id === settings?.defaultModelId) ?? null
  return { model: ready ?? preferred, ready: Boolean(ready) }
}
