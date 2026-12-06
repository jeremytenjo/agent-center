import { stripVTControlCharacters } from 'node:util'
import { getStringFlag, getBooleanFlag, type ParsedArgs } from '../../parseArgs/parseArgs'
import type { CommandResult } from '../types'
import {
  pollGitActivity,
  resolveGitActivityRepository,
} from '../../../core/activity/gitActivity/gitActivityPolicy/gitActivityPolicy'
import {
  readGitActivity,
  readGitRevisionRange,
  readGitRevisionReachability,
} from '../../../core/activity/gitActivity/readGitActivity/readGitActivity'
import { decideGitCorrelation } from '../../../core/activity/gitActivity/gitCorrelation/gitCorrelation'
import { readBoundFeature } from '../../../core/runtime/boundFeature/boundFeature'

export async function runGitActivityCommand(props: {
  root: string
  args: ParsedArgs
}): Promise<CommandResult> {
  const { repository } = readBoundFeature().featureId
    ? {}
    : await resolveGitActivityRepository({ root: props.root })
  if (!repository)
    throw new Error(
      'Enable Git activity and authorize this checkout with ac activity external.',
    )
  const action = props.args.positionals[2] ?? 'events'
  const option = (name: string) => getStringFlag({ args: props.args, name })
  const limit = option('limit') ? Number(option('limit')) : undefined
  if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000))
    throw new Error('Use a limit between 1 and 1000.')
  const oid = option('revision')
  if (action === 'reconcile') {
    const result = await pollGitActivity({ root: props.root, limit })
    const report = result.git[0]
    if (!report || report.result.state !== 'enabled')
      throw new Error(
        'Git or retained project records could not be reconciled. Retry or check activity diagnostics.',
      )
    return {
      data: result,
      human: `${report.result.commits} Git commits indexed and ${report.result.events} observations recorded.`,
    }
  }
  if (action === 'range') {
    const from = props.args.positionals[3]
    const to = props.args.positionals[4]
    if (!from || !to) throw new Error('Pass two full revisions to ac activity git range.')
    const result = await readGitRevisionRange({ repository, from, to, limit })
    return {
      data: result,
      human: result.revisions.join('\n') || 'No commits in this range.',
    }
  }
  if (action === 'reachability') {
    if (!oid) throw new Error('Pass --revision with a full Git object ID.')
    const result = await readGitRevisionReachability({ repository, oid })
    return {
      data: result,
      human:
        result.refs.join('\n') ||
        (result.available
          ? 'No current refs contain this commit.'
          : 'Git no longer has this object locally.'),
    }
  }
  if (
    action === 'events' ||
    action === 'suggestions' ||
    action === 'confirm' ||
    action === 'reject'
  ) {
    const result = await readGitActivity({
      repository,
      repositoryId: option('repository-id'),
      oid,
      limit,
      since: option('since'),
      until: option('until'),
      ref: option('ref'),
      conversationId: option('conversation'),
      featureId: option('feature'),
      sessionId: option('session'),
      implementationOnly: getBooleanFlag({
        args: props.args,
        name: 'implementation-only',
      }),
      includeContext: getBooleanFlag({ args: props.args, name: 'include-context' }),
      suggestionsOnly: action === 'suggestions',
    })
    if (action === 'confirm' || action === 'reject') {
      const sessionId = option('session')
      if (!oid || !sessionId)
        throw new Error('Pass --revision and --session to decide a Git association.')
      const decision = action === 'confirm' ? 'user-confirmed' : 'rejected'
      const resultOfDecision = decideGitCorrelation({
        repository,
        repositoryId: result.repositoryId,
        oid,
        sessionId,
        decision,
        replacementSessionId: option('replacement-session'),
      })
      return { data: resultOfDecision, human: `Git association marked ${decision}.` }
    }
    return {
      data: result,
      human:
        action === 'suggestions'
          ? result.links
              .map((link) => `${link.oid} · ${link.sessionId} · ${link.confidence}`)
              .join('\n') || 'No Git correlation suggestions.'
          : [
              ...result.commits.map(
                (commit) =>
                  `${commit.committedAt} ${commit.oid.slice(0, 12)} ${stripVTControlCharacters(commit.subject)}`,
              ),
              ...result.events.map(
                (event) => `${event.occurredAt} ${event.kind} ${event.ref ?? ''}`,
              ),
            ].join('\n') || 'No matching Git activity.',
    }
  }
  throw new Error(
    'Use ac activity git reconcile, events, range, reachability, suggestions, confirm, or reject.',
  )
}
