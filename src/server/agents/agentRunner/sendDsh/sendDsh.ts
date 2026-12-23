import type { AgentRunnerContext } from '../agentRunnerContext/agentRunnerContext'
import { antigravityTurn } from '../../antigravityTurn/antigravityTurn'
import { createRuntimeActivity } from '../../runtimeActivity/runtimeActivity'
import { FEATURE_AGENT_TYPE_ID } from '../../../../schemas/agentType.schema'
import { claudeSignInRequiredMessage } from '../../../../modules/projectSetup/core/providerSetupSteps/providerSetupSteps'
import {
  isClaudeSignInFailure,
  resumableSessionId,
  storedPerTurnSessionId,
  type PerTurnEvent,
} from '../../claudeStream/claudeStream'
import {
  appendCapabilityPrompts,
  resolveAgentCapabilities,
} from '../../agentCapabilities/resolveAgentCapabilities/resolveAgentCapabilities'
import { prepareRuntimeCapabilities } from '../../agentCapabilities/runtimeCapabilityAdapters/runtimeCapabilityAdapters'
import {
  applyProviderEvents,
  failedTurnMessages,
  translateProviderEvent,
} from '../../providerEvents/providerEvents'
import {
  appendWorkingTreeChanges,
  readGitChanges,
  readGitRevision,
  turnFileChanges,
} from '../../gitChanges/gitChanges'
import { type ChildProcessWithoutNullStreams } from 'node:child_process'
import { planFileChanges } from '../utils/planFileChanges/planFileChanges'
import { createRuntimeTurnHandlers } from '../../turnEngine/runtimeTurnHandlers/runtimeTurnHandlers'
import { spawnDshTurn } from '../../turnEngine/spawnDshTurn/spawnDshTurn'
import { startClaudeTurn } from '../../turnEngine/startClaudeTurn/startClaudeTurn'
import { finalTurnError } from '../../turnEngine/finalTurnError/finalTurnError'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { worktreeSandboxDirectories } from '../../../../core/agents/agentWorktrees/agentWorktrees'
import { noteFeatureAgentActivity } from '../../../../core/agents/featureAgents/featureAgentActivity/featureAgentActivity'
import { setFeatureAgentDshSession } from '../../../../core/agents/featureAgents/featureAgentSettings/featureAgentSettings'
import {
  resolveDshHome,
  type AgentModelConnection,
} from '../../../../core/agents/agentModelSettings/agentModelSettings'
import { buildFeatureBriefing } from '../../../../core/agents/featureBriefing/buildFeatureBriefing'
import { buildBriefingNote } from '../../../../core/agents/featureBriefing/buildBriefingNote/buildBriefingNote'
import { loadFeatureBundle } from '../../../../core/features/loadFeatureBundle/loadFeatureBundle'
import { resolveFeaturesRoot } from '../../../../core/repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import type { AgentModelConfig } from '../../../../schemas/agentModel.schema'
import type { FeatureAgent } from '../../../../schemas/state.schema'
import { type DshJob, type PendingAttachment, type DshEvent } from '../agentRunnerTypes'
import { handoffText } from '../utils/agentTranscript/agentTranscript'
import {
  featureGoalText,
  agentSystemInstructions,
} from '../utils/agentSystemInstructions/agentSystemInstructions'
import {
  featureBrowserAgentId,
  agentRunId,
  sandboxTempRoot,
} from '../utils/agentRunIds/agentRunIds'

export function createSendDsh(context: AgentRunnerContext) {
  const {
    dshKey,
    dshJobs,
    writeAttachments,
    props,
    appendMessages,
    sentBriefings,
    claudePool,
    writeDshModelPatch,
    saveDshSession,
  } = context
  const sendDsh = async (args: {
    featureId: string
    agent: FeatureAgent
    model: AgentModelConfig
    connection: AgentModelConnection
    message: string
    attachments?: PendingAttachment[]
    runtimeRoot?: string
    retry?: boolean
  }): Promise<{ delivered: boolean }> => {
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
      root: props.root,
      featureId: args.featureId,
    })
    const activity = createRuntimeActivity({
      root: props.root,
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
        root: props.root,
        featureId: args.featureId,
        agentId: args.agent.id,
        role: 'user',
        text: displayText,
      }).catch(() => undefined)
    }
    const runtimeRoot = args.runtimeRoot ?? props.root
    const { featuresRoot, featuresPath } = await resolveFeaturesRoot({
      root: props.root,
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
    const browserAgentId = featureBrowserAgentId(
      args.featureId,
      agentRunId(args.agent.id),
    )
    const startRevision = await readGitRevision({ root: runtimeRoot })
    const changesBaseline = await readGitChanges({ root: runtimeRoot })
    const featureDirectory = join(featuresRoot, args.featureId)
    const featurePath = `${featuresPath}/${args.featureId}`
    const sandboxDirectories = await worktreeSandboxDirectories({
      root: props.root,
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
      ...(runtime === 'dsh' ? { DSH_HOME: resolveDshHome({ root: props.root }) } : {}),
      AC_ROOT: props.root,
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
        process.env.AGENT_CENTER_HOME ?? join(props.root, 'integrations', 'agent-center'),
        'scripts',
        'ac',
      ),
    }
    const turnDirectories: string[] = []
    let finished = false
    let sessionWrite = Promise.resolve()
    const { handlers } = createRuntimeTurnHandlers({
      runtime,
      onEvent: (event) => handleEvent(event),
      onError: (error) => {
        void finish({ error: error.message })
      },
      onExit: ({ code, stderr }) => {
        if (!finished)
          void finish({
            error: job.stopped
              ? 'Stopped by user.'
              : stderr.trim() || `${runtimeLabel} exited with code ${String(code)}.`,
          })
      },
    })
    const startAcpTurn = async () => {
      const directory = await mkdtemp(join(tmpdir(), 'ac-antigravity-feature-'))
      turnDirectories.push(directory)
      const questionDirectory = join(directory, 'questions')
      const briefingPath = join(directory, 'briefing.md')
      await mkdir(questionDirectory)
      await writeFile(briefingPath, briefing, { mode: 0o600 })
      const { launch } = await prepareRuntimeCapabilities({ runtime, capabilities })
      const antigravity = antigravityTurn({
        command: args.connection.command,
        cwd: runtimeRoot,
        addDirs: args.agent.worktreePrunedAt
          ? []
          : [featureDirectory, sandboxTempRoot, ...sandboxDirectories],
        env: {
          ...stableEnv,
          AC_QUESTION_DIR: questionDirectory,
          AC_AGENT_SESSION: sessionId ?? args.agent.id,
          AC_PLAN_VERSION: planVersion,
          AC_BRIEFING: briefingPath,
        },
        model: args.model.model,
        effort: args.agent.reasoningEffort ?? args.model.defaultEffort,
        readOnly: Boolean(args.agent.worktreePrunedAt),
        sessionId,
        systemPrompt: agentSystemInstructions({
          featureId: args.featureId,
          agentName: args.agent.name,
          agentGoal: args.agent.goal,
          feature,
          featuresPath,
        }),
        message: task,
        mcpServers: launch.mcpServers,
        onEvent: (event) => handleEvent(event),
        onApproval: (approval) => activity.observe({ normalized: [approval] }),
      })
      return {
        child: antigravity.child,
        end: antigravity.end,
        questionDirectory,
        antigravity,
      }
    }
    const startCliTurn = () =>
      runtime === 'claude'
        ? (async () => {
            const systemPrompt = agentSystemInstructions({
              featureId: args.featureId,
              agentName: args.agent.name,
              agentGoal: args.agent.goal,
              feature,
              featuresPath,
            })
            const claudeOptions = {
              model: args.model.model,
              effort: args.agent.reasoningEffort ?? args.model.defaultEffort ?? 'medium',
              readOnly: Boolean(args.agent.worktreePrunedAt),
              addDirs: [featureDirectory, sandboxTempRoot, ...sandboxDirectories],
            }
            return startClaudeTurn({
              pool: claudePool,
              key: jobKey,
              signature: {
                command: args.connection.command,
                claudeOptions,
                runtimeRoot,
                systemPrompt,
                mcpServers: capabilities.mcpServers,
                stableEnv,
              },
              ...(sessionId ? { sessionId } : {}),
              command: args.connection.command,
              claudeOptions,
              systemPrompt,
              systemPromptFileName: 'system.md',
              capabilities: { capabilities },
              cwd: runtimeRoot,
              env: ({ directory }) => ({
                ...stableEnv,
                AC_QUESTION_DIR: join(directory, 'questions'),
                AC_AGENT_SESSION: sessionId ?? args.agent.id,
                // The version when the process started; the briefing holds the current one.
                AC_PLAN_VERSION: planVersion,
                AC_BRIEFING: join(directory, 'briefing.md'),
              }),
              beforeSend: async ({ directory }) => {
                await writeFile(join(directory, 'briefing.md'), briefing, { mode: 0o600 })
              },
              message: task,
              handlers,
            })
          })()
        : (async () => {
            const patch = await writeDshModelPatch(
              args.model,
              args.agent.reasoningEffort,
              browserAgentId,
            )
            const questionDirectory = await mkdtemp(join(tmpdir(), 'ac-dsh-questions-'))
            const briefingDirectory = await mkdtemp(join(tmpdir(), 'ac-dsh-briefing-'))
            const briefingPath = join(briefingDirectory, 'briefing.md')
            await writeFile(briefingPath, briefing, { mode: 0o600 })
            turnDirectories.push(patch.directory, questionDirectory, briefingDirectory)
            const { child } = spawnDshTurn({
              command: args.connection.command,
              patchFile: patch.file,
              readOnly: Boolean(args.agent.worktreePrunedAt),
              addDirs: [featureDirectory, sandboxTempRoot, ...sandboxDirectories],
              ...(sessionId ? { sessionId } : {}),
              cwd: runtimeRoot,
              env: {
                ...stableEnv,
                AC_QUESTION_DIR: questionDirectory,
                AC_AGENT_SESSION: sessionId ?? args.agent.id,
                AC_PLAN_VERSION: planVersion,
                AC_BRIEFING: briefingPath,
              },
              message: task,
              handlers,
            })
            return {
              child,
              end: () => undefined,
              patchDirectory: patch.directory,
              questionDirectory,
            }
          })()
    const started: {
      antigravity?: ReturnType<typeof antigravityTurn>
      child: ChildProcessWithoutNullStreams
      end: () => void
      patchDirectory?: string
      questionDirectory?: string
    } = await (runtime === 'antigravity' ? startAcpTurn() : startCliTurn()).catch(
      async (error: unknown) => {
        await Promise.all(
          turnDirectories.map((directory) =>
            rm(directory, { recursive: true, force: true }).catch(() => undefined),
          ),
        )
        activity.finish({ status: 'failed' })
        throw error
      },
    )
    activity.start()
    sentBriefings.set(jobKey, briefing)
    const job: DshJob = {
      activity,
      child: started.child,
      busy: true,
      progress: `Starting ${runtimeLabel}…`,
      antigravity: started.antigravity,
      thinking: '',
      providerActivities: [],
      sequence: 0,
      ...(started.patchDirectory ? { patchDirectory: started.patchDirectory } : {}),
      ...(started.questionDirectory
        ? { questionDirectory: started.questionDirectory }
        : {}),
    }
    dshJobs.set(jobKey, job)
    const finish = async (result: {
      text?: string
      error?: string
      terminal?: 'completed' | 'failed' | 'interrupted'
    }): Promise<void> => {
      if (finished) return
      finished = true
      job.progress = ''
      // The warm process is free for the next turn; per-turn files go.
      started.end()
      await Promise.all(
        turnDirectories.map((directory) =>
          rm(directory, { recursive: true, force: true }).catch(() => undefined),
        ),
      )
      await sessionWrite
      if (result.error && runtime === 'claude' && isClaudeSignInFailure(result.error))
        result = { error: claudeSignInRequiredMessage }
      if (
        !job.stopped &&
        !args.retry &&
        runtime === 'dsh' &&
        sessionId &&
        result.error?.includes('flush on a closed handle')
      ) {
        activity.finish({ status: 'failed' })
        try {
          await setFeatureAgentDshSession({
            root: props.root,
            featureId: args.featureId,
            agentId: args.agent.id,
          })
          job.busy = false
          await sendDsh({
            ...args,
            agent: { ...args.agent, dshSessionId: undefined },
            retry: true,
          })
          return
        } catch (error) {
          result = {
            error:
              error instanceof Error
                ? error.message
                : 'Could not restart the DeepSeek session.',
          }
        }
      }
      if (!job.stopped)
        await appendWorkingTreeChanges({
          root: runtimeRoot,
          activities: job.providerActivities,
          baseline: changesBaseline,
          ...(startRevision ? { revision: startRevision } : {}),
        }).catch(() => undefined)
      activity.finish({
        status: job.stopped
          ? 'interrupted'
          : (result.terminal ?? (result.error ? 'failed' : 'completed')),
        observedTurn: result.terminal === 'completed',
        changes: job.stopped ? undefined : turnFileChanges(job.providerActivities).length,
      })
      job.busy = false
      const directPlanEdits =
        job.stopped || runtimeRoot === props.root
          ? []
          : await planFileChanges({ root: runtimeRoot, featureId: args.featureId })
      if (!job.stopped && directPlanEdits.length > 0) {
        await appendMessages({
          featureId: args.featureId,
          agentId: args.agent.id,
          messages: [
            {
              role: 'error',
              text: `Plan files were edited without Agent Center: ${directPlanEdits.join(', ')}. Use "$AC_CLI decision ..." so validation, the revision lock, and approvals stay correct.`,
            },
          ],
        }).catch(() => undefined)
      }
      if (!job.stopped) {
        // Record activity first so the visible message is the final write; tests
        // and the UI can treat it as the completion signal.
        await noteFeatureAgentActivity({
          root: props.root,
          featureId: args.featureId,
          agentId: args.agent.id,
          role: result.error ? 'error' : 'agent',
          text: result.error ?? result.text,
        }).catch(() => undefined)
        const messages = result.error
          ? failedTurnMessages({
              activities: job.providerActivities,
              text: result.text,
              error: result.error,
              errorMessage: { role: 'error', text: result.error },
            }).messages
          : result.text?.trim()
            ? [{ role: 'agent' as const, text: result.text }]
            : []
        if (messages.length)
          await appendMessages({
            featureId: args.featureId,
            agentId: args.agent.id,
            activitySession: activity.session(),
            messages,
          }).catch(() => undefined)
      }
    }
    const handleEvent = (event: DshEvent | PerTurnEvent): void => {
      const normalized = translateProviderEvent({
        provider: runtime,
        input:
          event.type === 'tool_call' && !event.callId
            ? { ...event, callId: `anonymous-${++job.sequence}` }
            : event,
      }).events
      activity.observe({ normalized, aggregateFileChanges: true })
      job.providerActivities = applyProviderEvents({
        activities: job.providerActivities,
        events: normalized,
      }).activities
      if (event.type === 'session' && typeof event.sessionId === 'string') {
        activity.setNativeSession({
          id: event.sessionId,
          resumed: event.sessionId === sessionId,
        })
        sessionWrite = sessionWrite
          .then(() =>
            saveDshSession({
              featureId: args.featureId,
              agentId: args.agent.id,
              ...storedPerTurnSessionId({ runtime, sessionId: event.sessionId! }),
            }),
          )
          .catch(() => undefined)
      } else if (event.type === 'status') {
        if (event.phase === 'step_start' && !job.thinking)
          job.progress = 'Agent is working…'
      } else if (event.type === 'thinking' && event.text?.trim()) {
        job.thinking = event.text
        job.progress = event.text.slice(-4000)
      } else if (event.type === 'text' && event.text?.trim() && !job.thinking) {
        job.progress = event.text.slice(-4000)
      } else if (event.type === 'tool_call' && !job.thinking) {
        job.progress = `Using ${event.tool ?? 'a tool'}…`
      } else if (event.type === 'final') {
        if (
          sessionId &&
          event.reason?.kind === 'completed' &&
          !activity.session().nativeSessionId
        )
          activity.setNativeSession({ id: sessionId, resumed: true })
        const error = finalTurnError({ event, runtimeLabel })
        void finish({
          text: event.text ?? '',
          terminal: normalized.flatMap((item) =>
            item.kind === 'turn' && item.status !== 'running' ? [item.status] : [],
          )[0],
          error,
        })
      }
    }
    void started.antigravity?.run()
    return { delivered: true }
  }
  return { sendDsh }
}

export type SendDsh = ReturnType<typeof createSendDsh>['sendDsh']
