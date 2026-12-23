import { listConversationContext } from '../../core/activity/conversationContext/conversationContext'
import {
  flushActivityQueue,
  permanentlyDeleteActivityContext,
} from '../../core/activity/activityQueue/activityQueue'
import { readActivityIntakeDiagnostics } from '../../core/activity/activitySpool/activityIntakeDiagnostics/activityIntakeDiagnostics'
import { replayAssociatedActivitySpool } from '../../core/activity/activitySpool/drainActivitySpool/drainActivitySpool'
import {
  listActivityEvents,
  pruneRedundantActivity,
} from '../../core/activity/activityStorage/activityStorage'
import {
  listActivityProjects,
  reassociateActivityProject,
  resolveActivityProject,
} from '../../core/activity/projectActivity/projectActivity'
import { reconcileActivity } from '../../core/activity/reconcileActivity/reconcileActivity'
import { AgentCenterError, ERROR_CODES } from '../../core/errors/AgentCenterError'
import { getBooleanFlag, getStringFlag, type ParsedArgs } from '../parseArgs/parseArgs'
import type { CommandResult } from './types'

export async function runActivityCommand(props: {
  root: string
  args: ParsedArgs
}): Promise<CommandResult> {
  const action = props.args.positionals[1]
  if (action === 'events') {
    const { project } = await resolveActivityProject({ root: props.root })
    const result = listActivityEvents({
      project,
      featureId: getStringFlag({ args: props.args, name: 'feature' }),
      conversationId: getStringFlag({ args: props.args, name: 'conversation' }),
    })
    return {
      data: result,
      human:
        result.events
          .map(
            (event) =>
              `${event.occurredAt} ${event.type} ${event.harness ?? event.source} ${event.conversationId ?? ''}`,
          )
          .join('\n') || 'No matching development activity.',
    }
  }
  if (action === 'context' || action === 'delete-context') {
    const conversationId = props.args.positionals[2]
    const featureId = getStringFlag({ args: props.args, name: 'feature' })
    if (!conversationId || conversationId.length > 512)
      throw new AgentCenterError({
        code: ERROR_CODES.invalidArguments,
        message: 'Specify a valid activity conversation ID.',
      })
    if (action === 'delete-context') {
      if (!getBooleanFlag({ args: props.args, name: 'confirm-human' }))
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message:
            'Pass --confirm-human to permanently delete preserved conversation content.',
        })
      await permanentlyDeleteActivityContext({
        root: props.root,
        conversationId,
        featureId,
      })
      return {
        data: { conversationId, deleted: true },
        human: 'Preserved conversation content permanently deleted.',
      }
    }
    const { project } = await resolveActivityProject({ root: props.root })
    const result = listConversationContext({ project, conversationId, featureId })
    return {
      data: result,
      human:
        result.messages
          .map((message) => `${message.occurredAt} ${message.role}\n${message.text}`)
          .join('\n\n') ||
        `No preserved messages. Coverage ${result.completeness.status}.`,
    }
  }
  if (action === 'status') {
    const intake = readActivityIntakeDiagnostics({ root: props.root })
    const project = await resolveActivityProject({ root: props.root }).then(
      (result) => result.project,
      () => undefined,
    )
    return {
      data: { project, ...intake },
      human: [
        project
          ? `Project ${project.projectId}`
          : 'Primary activity database unavailable',
        `Pending batches ${intake.pendingBatches} (${intake.pendingBytes} bytes)`,
        `Rejected records ${intake.rejectedRecords}`,
        ...(intake.blockedBatches
          ? [
              `Association conflicts ${intake.blockedBatches}. Check ac activity projects and reassociate the correct project.`,
            ]
          : []),
        ...(intake.lastRejection ? [`Last rejection ${intake.lastRejection}`] : []),
        ...(intake.oldestPendingAt
          ? [`Oldest pending batch ${intake.oldestPendingAt}`]
          : []),
      ].join('\n'),
    }
  }
  if (action === 'projects') {
    const result = await listActivityProjects({ root: props.root })
    return {
      data: result,
      human:
        result.projects
          .map(
            (item) =>
              `${item.projectId}  ${item.root ?? '(detached)'}${item.sameRemote ? '  matching remote' : ''}`,
          )
          .join('\n') || 'No registered activity projects.',
    }
  }
  if (action === 'reassociate') {
    const projectId = props.args.positionals[2]
    if (!projectId)
      throw new AgentCenterError({
        code: ERROR_CODES.invalidArguments,
        message: 'Specify the project ID from ac activity projects.',
      })
    await flushActivityQueue({ root: props.root }).flushed
    const result = await reassociateActivityProject({ root: props.root, projectId })
    const { pending } = replayAssociatedActivitySpool({ project: result.project })
    return {
      data: { ...result, pending },
      human: `Associated ${result.project.repositoryRoot} with ${projectId}.${pending ? ' Older intake remains pending. Run ac activity reconcile again.' : ''}`,
    }
  }
  if (action === 'reconcile') {
    const { project } = await resolveActivityProject({ root: props.root })
    const { pending } = replayAssociatedActivitySpool({ project })
    const result = await reconcileActivity({ root: props.root })
    return {
      data: { ...result, pending },
      human: `Processed ${result.processed} sources, skipped ${result.skipped} unchanged sources, and encountered ${result.failures} failures.`,
    }
  }
  if (action === 'prune') {
    const days = Number(getStringFlag({ args: props.args, name: 'days' }) ?? 30)
    if (!Number.isInteger(days) || days < 1 || days > 36500)
      throw new AgentCenterError({
        code: ERROR_CODES.invalidArguments,
        message: 'Use an integer number of days between 1 and 36500.',
      })
    const { project } = await resolveActivityProject({ root: props.root })
    const result = pruneRedundantActivity({
      project,
      before: new Date(Date.now() - days * 86_400_000).toISOString(),
    })
    return {
      data: result,
      human: `Removed ${result.removed} expired runtime detail records.`,
    }
  }
  throw new AgentCenterError({
    code: ERROR_CODES.invalidArguments,
    message:
      'Use ac activity status, projects, reassociate, reconcile, events, context, delete-context, external, git, or prune.',
  })
}
