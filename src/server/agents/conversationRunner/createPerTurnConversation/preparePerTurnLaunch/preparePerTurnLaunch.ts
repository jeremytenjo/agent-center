import { ensureAgentWorktree } from '../../../../../core/agents/agentWorktrees/agentWorktrees'
import {
  resolveDshHome,
  type AgentModelConnection,
} from '../../../../../core/agents/agentModelSettings/agentModelSettings'
import type { AgentModelConfig } from '../../../../../schemas/agentModel.schema'
import { resumableSessionId } from '../../../claudeStream/claudeStream'
import {
  readGitChanges,
  readGitRevision,
  type GitChange,
} from '../../../gitChanges/gitChanges'
import type { RuntimeActivity } from '../../../runtimeActivity/runtimeActivity'
import type { conversationInstructions } from '../../../conversationInstructions/conversationInstructions'
import type { ConversationCapabilities } from '../../utils/conversationCapabilities/conversationCapabilities'
import type { DshJob, ResolvedConversation } from '../../conversationRunnerTypes'

/** One per-turn send: the conversation, its model, and the message to run. */
export type PerTurnArgs = {
  activity: RuntimeActivity
  conversation: ResolvedConversation['conversation']
  model: AgentModelConfig
  message: string
  connection: AgentModelConnection
  attachmentDirectory?: string
  // Set on the retry after a session Claude could not resume; never retried again.
  freshSession?: boolean
}

/** Everything a per-turn runtime starts with, resolved before the process launches. */
export type PerTurnLaunch = {
  runtime: DshJob['runtime']
  runtimeLabel: string
  runtimeRoot: string
  prompt: string
  additionalServers: ConversationCapabilities['servers']
  sessionId: string | undefined
  browserAgentId: string
  stableEnv: NodeJS.ProcessEnv
  startRevision: string | null
  changesBaseline: GitChange[]
}

const runtimeLabels: Record<DshJob['runtime'], string> = {
  antigravity: 'Antigravity',
  claude: 'Claude Code',
  dsh: 'The DeepSeek harness',
}

/** Resolve the workspace, prompt, session and environment a turn runs with. */
export async function preparePerTurnLaunch(props: {
  root: string
  args: PerTurnArgs
  capabilitiesFor: (
    conversation: ResolvedConversation['conversation'],
  ) => Promise<ConversationCapabilities>
  promptFor: (
    conversation: ResolvedConversation['conversation'],
    capabilities: ConversationCapabilities,
  ) => ReturnType<typeof conversationInstructions>
}): Promise<PerTurnLaunch> {
  const { args, root } = props
  const runtimeRoot =
    args.conversation.agentWorktree !== false
      ? (
          await ensureAgentWorktree({
            root,
            featureId: 'conversations',
            agentId: args.conversation.id,
          })
        ).path
      : root
  const capabilities = await props.capabilitiesFor(args.conversation)
  const prompt = await props.promptFor(args.conversation, capabilities)
  const runtime = args.model.runtime
  if (runtime === 'codex') throw new Error('Codex requires its app server.')
  return {
    runtime,
    runtimeLabel: runtimeLabels[runtime],
    runtimeRoot,
    prompt,
    additionalServers: capabilities.servers,
    sessionId: resumableSessionId({ runtime, stored: args.conversation.dshSessionId }),
    browserAgentId: `conversation:${args.conversation.id}`,
    startRevision: await readGitRevision({ root: runtimeRoot }),
    changesBaseline: await readGitChanges({ root: runtimeRoot }),
    // What every turn runs with. A warm Claude process keeps it, so nothing here changes per turn.
    stableEnv: {
      ...args.connection.env,
      ...(runtime === 'dsh' ? { DSH_HOME: resolveDshHome({ root }) } : {}),
      AC_ROOT: root,
      AC_CONVERSATION_ID: args.conversation.id,
      AC_AGENT_TYPE_NAME: args.conversation.typeName,
    },
  }
}
