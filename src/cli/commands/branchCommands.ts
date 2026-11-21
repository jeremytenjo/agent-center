import { FeatureManagerError, ERROR_CODES } from '../../core/errors/FeatureManagerError'
import { pruneMergedWorktrees } from '../../core/repositories/pruneMergedWorktrees/pruneMergedWorktrees'
import { getStringFlag, type ParsedArgs } from '../parseArgs/parseArgs'
import type { CommandResult } from './types'

const outcomeLabel = (outcome: string): string =>
  outcome === 'removed'
    ? 'removed   '
    : outcome === 'would_remove'
      ? 'would remove'
      : 'kept      '

export async function runBranchCommand(props: {
  root: string
  args: ParsedArgs
}): Promise<CommandResult> {
  const action = props.args.positionals[1]
  if (action !== 'prune') {
    throw new FeatureManagerError({
      code: ERROR_CODES.invalidArguments,
      message: `Unknown branch command: ${action ?? '(missing)'}. Try: prune`,
    })
  }
  const featureId = getStringFlag({ args: props.args, name: 'feature' })
  const dryRun = props.args.flags['dry-run'] === true
  const result = await pruneMergedWorktrees({
    root: props.root,
    ...(featureId ? { featureId } : {}),
    ...(dryRun ? { dryRun } : {}),
  })
  const counts = result.entries.reduce<Record<string, number>>(
    (totals, entry) => ({ ...totals, [entry.outcome]: (totals[entry.outcome] ?? 0) + 1 }),
    {},
  )
  const removable = dryRun ? (counts.would_remove ?? 0) : (counts.removed ?? 0)
  return {
    data: { dryRun, counts, entries: result.entries },
    human: [
      `${dryRun ? 'Would remove' : 'Removed'} ${removable} of ${result.entries.length} agent worktree(s).`,
      ...result.entries.map(
        (entry) =>
          `${outcomeLabel(entry.outcome)} ${entry.featureId}/${entry.agentId} (${entry.branch}): ${entry.reason}`,
      ),
    ].join('\n'),
  }
}
