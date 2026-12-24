import type { AgentRunnerContext } from '../../../agentRunnerContext/agentRunnerContext'
import { createRuntimeActivity } from '../../../../runtimeActivity/runtimeActivity'
import { FEATURE_AGENT_TYPE_ID } from '../../../../../../schemas/agentType.schema'
import { resumableSessionId } from '../../../../claudeStream/claudeStream'
import {
  appendCapabilityPrompts,
  resolveAgentCapabilities,
} from '../../../../agentCapabilities/resolveAgentCapabilities/resolveAgentCapabilities'
import { readGitChanges, readGitRevision } from '../../../../gitChanges/gitChanges'
import { join } from 'node:path'
import { worktreeSandboxDirectories } from '../../../../../../core/agents/agentWorktrees/agentWorktrees'
import { noteFeatureAgentActivity } from '../../../../../../core/agents/featureAgents/featureAgentActivity/featureAgentActivity'
import {
  resolveDshHome,
  type AgentModelConnection,
} from '../../../../../../core/agents/agentModelSettings/agentModelSettings'
import { buildFeatureBriefing } from '../../../../../../core/agents/featureBriefing/buildFeatureBriefing'
import { buildBriefingNote } from '../../../../../../core/agents/featureBriefing/buildBriefingNote/buildBriefingNote'
import { loadFeatureBundle } from '../../../../../../core/features/loadFeatureBundle/loadFeatureBundle'
import { resolveFeaturesRoot } from '../../../../../../core/repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import type { AgentModelConfig } from '../../../../../../schemas/agentModel.schema'
import type { FeatureAgent } from '../../../../../../schemas/state.schema'
import { type PendingAttachment } from '../../../agentRunnerTypes'
import { handoffText } from '../../../utils/agentTranscript/agentTranscript'
import { featureGoalText } from '../../../utils/agentSystemInstructions/agentSystemInstructions'
import { featureBrowserAgentId, agentRunId } from '../../../utils/agentRunIds/agentRunIds'

export type SendDshArgs = {
  featureId: string
  agent: FeatureAgent
  model: AgentModelConfig
  connection: AgentModelConnection
  message: string
  attachments?: PendingAttachment[]
  runtimeRoot?: string
  retry?: boolean
}

export type DshTurn = Awaited<ReturnType<typeof prepareDshTurn>>

/**
 * Everything one harness turn runs with: the message with its attachments,
 * handoff and briefing note, the feature's paths and sandbox, its activity
 * and the git baseline, and the environment every turn of the agent shares.
 * Records the person's message unless this is a retry.
 */
export async function prepareDshTurn(props: {
  context: AgentRunnerContext
  args: SendDshArgs
}) {
  const { args } = props
  const { dshKey, dshJobs, writeAttachments, appendMessages, sentBriefings } =
    props.context
  const root = props.context.props.root
  const jobKey = dshKey(args.featureId, args.agent.id)
  if (dshJobs.get(jobKey)?.busy)
    throw new Error('This agent is still responding. Try again when it finishes.')
  const runtime = args.model.runtime
  if (runtime === 'codex') throw new Error('Codex requires its app server.')
  const runtimeLabel =
    runtime === 'antigravity'
      ? 'Antigravity'
      : runtime === 'claude'
        ? 'Claude Code'
        : 'DeepSeek harness'
  const sessionId = resumableSessionId({ runtime, stored: args.agent.dshSessionId })
  const prepared = await writeAttachments({
    featureId: args.featureId,
    attachments: args.attachments,
  })
  const text = [args.message, prepared.text].filter(Boolean).join('\n\n')
  const handoff =
    !sessionId && args.agent.messages?.length
      ? `Conversation so far, handed off from an earlier model. Continue it using this transcript:\n\n${handoffText(args.agent.messages)}`
      : ''
  const { feature, state, planVersion } = await loadFeatureBundle({
    root: root,
    featureId: args.featureId,
  })
  const activity = createRuntimeActivity({
    root: root,
    model: args.model,
    identity: {
      featureId: args.featureId,
      agentId: args.agent.id,
      conversationId: args.agent.id,
      agentTypeId: FEATURE_AGENT_TYPE_ID,
      workspaceId: args.agent.worktreeBranch,
      planVersion,
    },
  })
  const displayText = [args.message, prepared.text].filter(Boolean).join('\n')
  if (!args.retry) {
    await appendMessages({
      featureId: args.featureId,
      agentId: args.agent.id,
      activitySession: activity.session(),
      messages: [{ role: 'user', text: displayText }],
    })
    await noteFeatureAgentActivity({
      root: root,
      featureId: args.featureId,
      agentId: args.agent.id,
      role: 'user',
      text: displayText,
    }).catch(() => undefined)
  }
  const runtimeRoot = args.runtimeRoot ?? root
  const { featuresRoot, featuresPath } = await resolveFeaturesRoot({
    root: root,
  })
  const briefing = buildFeatureBriefing({ feature, state, planVersion })
  // The briefing rides at the front of the message, never in the system
  // prompt: it changes often, and a changed system prompt defeats the prompt
  // cache (and Claude Code keeps the first one when it resumes a session).
  const { note: briefingNote } = buildBriefingNote({
    briefing,
    ...(sessionId && sentBriefings.has(jobKey)
      ? { lastSent: sentBriefings.get(jobKey) }
      : {}),
  })
  const task = [handoff, briefingNote, text].filter(Boolean).join('\n\n')
  const browserAgentId = featureBrowserAgentId(args.featureId, agentRunId(args.agent.id))
  const startRevision = await readGitRevision({ root: runtimeRoot })
  const changesBaseline = await readGitChanges({ root: runtimeRoot })
  const featureDirectory = join(featuresRoot, args.featureId)
  const featurePath = `${featuresPath}/${args.featureId}`
  const sandboxDirectories = await worktreeSandboxDirectories({
    root: root,
    cwd: runtimeRoot,
  })
  const { capabilities } = resolveAgentCapabilities({ browserAgentId })
  const capabilityPrompt = appendCapabilityPrompts({
    basePrompt: '',
    capabilities,
  }).prompt
  // What every turn of this agent runs with. A warm Claude process keeps it,
  // so it holds nothing that changes per turn.
  const stableEnv: NodeJS.ProcessEnv = {
    ...args.connection.env,
    ...(runtime === 'dsh' ? { DSH_HOME: resolveDshHome({ root: root }) } : {}),
    AC_ROOT: root,
    AC_FEATURE_ID: args.featureId,
    AC_FEATURES_PATH: featuresPath,
    AC_FEATURE_PATH: featurePath,
    AC_FEATURE_DIR: featureDirectory,
    AC_AGENT_ID: args.agent.id,
    AC_FEATURE_TITLE: feature.title,
    AC_FEATURE_GOAL: featureGoalText(feature),
    AC_AGENT_NAME: args.agent.name,
    AC_AGENT_GOAL: args.agent.goal ?? '',
    ...(capabilityPrompt ? { AC_CAPABILITY_PROMPT: capabilityPrompt } : {}),
    AC_CLI: join(
      process.env.AGENT_CENTER_HOME ?? join(root, 'integrations', 'agent-center'),
      'scripts',
      'ac',
    ),
  }
  return {
    args,
    jobKey,
    runtime,
    runtimeLabel,
    sessionId,
    prepared,
    feature,
    planVersion,
    activity,
    runtimeRoot,
    featuresPath,
    briefing,
    task,
    browserAgentId,
    startRevision,
    changesBaseline,
    featureDirectory,
    sandboxDirectories,
    capabilities,
    stableEnv,
  }
}
