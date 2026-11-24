import { readAgentDraft, writeAgentDraft } from '../agentDrafts'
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

export function projectSetupPrompt(props: {
  projectName?: string
  issues: ProjectSetupIssue[]
}): string {
  const project = props.projectName ? `"${props.projectName}"` : 'this project'
  return `Help me set up ${project} for Agent Center. A setup check found these issues:

${props.issues.map((issue) => `- ${issue.title}: ${issue.detail}`).join('\n')}

Inspect the project, explain what you find, and walk me through fixing each issue. Make the changes directly when it is safe, and verify the setup when you are done.`
}

/** Finds the existing setup conversation or starts a new Task agent for it. */
export async function startProjectSetupChat(props: {
  projectName?: string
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
  const prompt = projectSetupPrompt({
    ...(props.projectName ? { projectName: props.projectName } : {}),
    issues: props.issues,
  })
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
      body: { modelId: settings.defaultModelId, effort: settings.defaultEffort },
    }).catch(() => undefined)
    if (
      Array.isArray(found.messages) &&
      found.messages.length === 0 &&
      !readAgentDraft('conversation', found.id).trim()
    )
      writeAgentDraft('conversation', found.id, prompt)
    return { conversationId: found.id }
  }
  const created = await apiPost<{ conversation: { id: string } }>({
    path: '/api/agent-conversations',
    body: {
      typeId: 'task',
      modelId: settings.defaultModelId,
      effort: settings.defaultEffort,
    },
  })
  const conversationId = created.conversation.id
  await apiPost({
    path: `/api/agent-conversations/${encodeURIComponent(conversationId)}/title`,
    body: { title: 'Project setup' },
  }).catch(() => undefined)
  writeAgentDraft('conversation', conversationId, prompt)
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
  const model =
    settings?.models.find(
      (candidate) => candidate.id === settings.defaultModelId && candidate.enabled,
    ) ?? null
  return { model, ready: Boolean(model?.ready) }
}
