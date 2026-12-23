import { realpath } from 'node:fs/promises'
import { flushActivityQueue } from '../../../core/activity/activityQueue/activityQueue'
import { ZodError } from 'zod'
import { resolveActivityProject } from '../../../core/activity/projectActivity/projectActivity'
import { AgentCenterError, ERROR_CODES } from '../../../core/errors/AgentCenterError'
import {
  associateKnowledgeFeature,
  createKnowledgeContext,
  linkKnowledgeConversation,
  linkKnowledgeRevision,
} from '../../../core/knowledge/manageKnowledgeContext/manageKnowledgeContext'
import { processKnowledge } from '../../../core/knowledge/processKnowledge/processKnowledge'
import {
  readKnowledge,
  type KnowledgeQuery,
} from '../../../core/knowledge/readKnowledge/readKnowledge'
import {
  listKnowledgeContexts,
  readKnowledgeContext,
} from '../../../core/knowledge/readKnowledgeContext/readKnowledgeContext'
import { refreshKnowledge } from '../../../core/knowledge/refreshKnowledge/refreshKnowledge'
import { createKnowledgeModel } from '../../../core/knowledge/runKnowledgeModel/runKnowledgeModel'
import {
  readKnowledgeSnapshot,
  writeKnowledgeSnapshot,
} from '../../../core/knowledge/writeKnowledgeSnapshot/writeKnowledgeSnapshot'
import {
  getBooleanFlag,
  getStringFlag,
  getStringFlags,
  type ParsedArgs,
} from '../../parseArgs/parseArgs'
import type { CommandResult } from '../types'
import { readBoundFeature } from '../../../core/runtime/boundFeature/boundFeature'

function invalid(props: { message: string }): never {
  throw new AgentCenterError({
    code: ERROR_CODES.invalidArguments,
    message: props.message,
  })
}

export async function runKnowledgeCommand(props: {
  root: string
  args: ParsedArgs
}): Promise<CommandResult> {
  const flag = (name: string) => getStringFlag({ args: props.args, name })
  const action = props.args.positionals[1]
  const id = props.args.positionals[2]
  const featureId = flag('feature')
  if (
    readBoundFeature().featureId &&
    process.env.AC_ROOT &&
    (await realpath(process.env.AC_ROOT)) !== props.root
  )
    return invalid({
      message: 'Knowledge access must stay in this feature agent’s configured project.',
    })
  const { project } = await resolveActivityProject({ root: props.root })

  try {
    if (action === 'create') {
      const data = await createKnowledgeContext({
        project,
        featureId,
        title: flag('title'),
      })
      return reply(data, data.context.id + '  ' + data.context.title)
    }
    if (action === 'list') {
      const data = listKnowledgeContexts({ project })
      return reply(
        data,
        data.contexts.map((item) => item.id + '  ' + item.title).join('\n') ||
          'No development contexts.',
      )
    }
    if (action === 'search') return searchContexts({ project, featureId, id, flag })

    if (
      ![
        'show',
        'associate',
        'link-conversation',
        'link-revision',
        'refresh',
        'extract',
        'consolidate',
        'preview',
        'persist',
        'snapshot',
        'index-snapshot',
      ].includes(action ?? '')
    )
      return invalid({
        message: 'Use ac --help to see the development knowledge commands.',
      })
    const contextId = required(id, 'a development context ID')
    const subject = props.args.positionals[3]
    if (action === 'show') {
      const data = readKnowledgeContext({ project, contextId })
      return reply(
        data,
        [
          data.context.title,
          ...data.records.map(
            (claim) => `${claim.id}  ${claim.provenance}  ${claim.title}`,
          ),
        ].join('\n'),
      )
    }
    if (action === 'associate') {
      const data = await associateKnowledgeFeature({
        project,
        contextId,
        featureId: getBooleanFlag({ args: props.args, name: 'standalone' })
          ? null
          : required(featureId, '--feature or --standalone'),
      })
      return reply(data, 'Updated development context ownership.')
    }
    if (action === 'link-conversation') {
      const data = linkKnowledgeConversation({
        project,
        contextId,
        conversationId: required(subject, 'a conversation ID'),
        featureId,
      })
      return reply(
        data,
        data.linked ? 'Linked conversation.' : 'Conversation already linked.',
      )
    }
    if (action === 'link-revision') {
      const data = linkKnowledgeRevision({
        project,
        contextId,
        revision: required(subject, 'a full Git revision'),
        repositoryId: flag('repository-id'),
      })
      return reply(
        data,
        data.linked ? 'Linked Git revision.' : 'Git revision already linked.',
      )
    }
    if (action === 'refresh') {
      const data = await refreshKnowledge({ project, contextId })
      return reply(
        data,
        `Updated ${data.projected} records, removed ${data.removed} stale records, and found ${data.ambiguousGitRevisions} ambiguous Git revisions.`,
      )
    }
    return await processContext({
      project,
      contextId,
      action,
      featureId,
      args: props.args,
    })
  } catch (error) {
    if (error instanceof ZodError)
      return invalid({
        message:
          'Invalid knowledge argument or data at ' +
          error.issues[0]?.path.join('.') +
          '.',
      })
    throw error
  }
}

const required = (value: string | undefined, name: string) =>
  value ?? invalid({ message: 'Specify ' + name + '.' })
const reply = (data: unknown, human: string): CommandResult => ({ data, human })

async function processContext({
  project,
  contextId,
  action,
  featureId,
  args,
}: {
  project: Awaited<ReturnType<typeof resolveActivityProject>>['project']
  contextId: string
  action: string
  featureId: string | undefined
  args: ParsedArgs
}): Promise<CommandResult> {
  const flag = (name: string) => getStringFlag({ args, name })
  if (action === 'extract' || action === 'consolidate') {
    const authorizeModelUse = getBooleanFlag({
      args,
      name: 'authorize-model-use',
    })
    if (!authorizeModelUse)
      return invalid({
        message:
          'Pass --authorize-model-use to send bounded private context to the selected model provider.',
      })
    const budgetFlag = flag('input-budget')
    const inputBudget = budgetFlag === undefined ? undefined : Number(budgetFlag)
    if (
      inputBudget !== undefined &&
      (!Number.isInteger(inputBudget) || inputBudget < 7000 || inputBudget > 19000)
    )
      return invalid({ message: 'Use --input-budget with 7000 to 19000 UTF-8 bytes.' })
    await flushActivityQueue({ root: project.repositoryRoot }).flushed
    const refresh = await refreshKnowledge({ project, contextId })
    const data = await processKnowledge({
      project,
      contextId,
      authorizeModelUse,
      inputBudget,
      completedOnly:
        action === 'extract' && getBooleanFlag({ args, name: 'completed-only' }),
      operation: action === 'extract' ? 'extraction' : 'consolidation',
      model: createKnowledgeModel({
        root: project.repositoryRoot,
        modelId: flag('model'),
      }).execute,
    })
    return reply(
      { refresh, ...data },
      `Knowledge processing ${data.status}. Processed ${data.processed} inputs, updated ${data.changed} records, used ${data.modelCalls} model calls.`,
    )
  }
  if (action === 'snapshot' || action === 'index-snapshot') {
    const data = await readKnowledgeSnapshot({
      project,
      contextId,
      featureId,
      reindex: action === 'index-snapshot',
    })
    const notice = data.referencesDeletedSource
      ? '\nSnapshot references a permanently deleted conversation. Review tracked content and Git history.'
      : ''
    return reply(
      data,
      action === 'snapshot'
        ? data.markdown + notice
        : 'Indexed ' + data.path + '.' + notice,
    )
  }
  const ids = getStringFlags({ args, name: 'record' })
  const data = await writeKnowledgeSnapshot({
    project,
    contextId,
    recordIds: ids.length ? ids : undefined,
    approvedDigest:
      action === 'persist'
        ? required(flag('digest'), 'the reviewed --digest from preview')
        : undefined,
  })
  return reply(
    data,
    data.written
      ? 'Wrote ' + data.path + '.'
      : data.markdown + '\nReview digest ' + data.digest,
  )
}

function searchContexts({
  project,
  featureId,
  id,
  flag,
}: {
  project: Awaited<ReturnType<typeof resolveActivityProject>>['project']
  featureId: string | undefined
  id: string | undefined
  flag: (name: string) => string | undefined
}): CommandResult {
  const data = readKnowledge({
    project,
    query: {
      contextId: flag('context'),
      featureId,
      conversationId: flag('conversation'),
      revision: flag('revision'),
      source: flag('source'),
      search: flag('search') ?? id,
      type: flag('type') as KnowledgeQuery['type'],
      confidence: flag('confidence') as KnowledgeQuery['confidence'],
      completeness: flag('completeness') as KnowledgeQuery['completeness'],
      provenance: flag('provenance') as KnowledgeQuery['provenance'],
      since: flag('since'),
      until: flag('until'),
      limit: flag('limit') === undefined ? undefined : Number(flag('limit')),
    },
  })
  return reply(
    data,
    data.records
      .map(
        (claim) =>
          `${claim.id}  ${claim.provenance}  ${claim.title}\n${claim.description}`,
      )
      .join('\n\n') || 'No matching knowledge.',
  )
}
