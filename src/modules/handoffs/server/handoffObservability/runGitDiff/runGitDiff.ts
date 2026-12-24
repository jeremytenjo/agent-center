import { existsSync } from 'node:fs'
import { runGit } from '../../../../../core/git/runGit/runGit'
import type { HandoffRunArtifacts } from '../../../../../schemas/handoffView.schema'
import { getHandoffView } from '../../../core/handoffViews/handoffViews'
import { attributeRunMessages } from '../runAttribution'

type View = Awaited<ReturnType<typeof getHandoffView>>
type Run = View['runs'][number]
type Attributed = ReturnType<typeof attributeRunMessages>

/** Which historical diff the run has: its commit range, a recorded turn diff, or none. */
export async function runGitDiff(props: {
  run: Run
  directory: string | null
  hasCommitRange: boolean
  attributed: Attributed
}): Promise<{ gitDiff: HandoffRunArtifacts['gitDiff'] }> {
  const { run, directory, hasCommitRange, attributed } = props
  const hasTurnDiffs = Array.from(attributed.changesByPath.values()).some((c) =>
    Boolean(c.diff),
  )
  const currentWorktreeAvailable = Boolean(
    directory &&
    existsSync(directory) &&
    (await runGit({ root: directory, args: ['rev-parse', '--is-inside-work-tree'] })).ok,
  )
  const gitDiff: HandoffRunArtifacts['gitDiff'] = hasCommitRange
    ? {
        mode: 'commit_range',
        label: `Git commit range ${run.baseCommitSha!.slice(0, 7)}..${run.headCommitSha!.slice(0, 7)}`,
        baseCommitSha: run.baseCommitSha,
        headCommitSha: run.headCommitSha,
        currentWorktreeAvailable,
        unavailableReason: null,
      }
    : hasTurnDiffs
      ? {
          mode: 'turn_recorded',
          label: 'Execution-attributed turn diff recorded by Agent Center',
          baseCommitSha: run.baseCommitSha,
          headCommitSha: run.headCommitSha,
          currentWorktreeAvailable,
          unavailableReason: null,
        }
      : {
          mode: 'unavailable',
          label: 'Historical diff unavailable',
          baseCommitSha: run.baseCommitSha,
          headCommitSha: run.headCommitSha,
          currentWorktreeAvailable,
          unavailableReason:
            'No execution-specific commit range or recorded turn diff was captured for this attempt.',
        }
  return { gitDiff }
}
