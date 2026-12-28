import { isFeatureRecordPath } from '../../../../../core/repositories/stateRepository/featureStateFiles/featureStateFiles'
import { runGit } from '../../../../../core/git/runGit/runGit'
import { resolveFeaturesRoot } from '../../../../../core/repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'

/**
 * A feature agent's own worktree is only for code. Agent Center tooling runs
 * against the canonical root, so a dirty plan path in the worktree means the
 * agent bypassed the tools (or wrote state locally). Surface it instead of
 * letting the UI and the agent disagree about the plan.
 */
export const planFileChanges = async (props: {
  root: string
  featureId: string
}): Promise<string[]> => {
  const { featuresPath } = await resolveFeaturesRoot({ root: props.root }).catch(() => ({
    featuresPath: null,
  }))
  if (featuresPath === null) return []
  const result = await runGit({
    root: props.root,
    args: ['status', '--porcelain', '--', `${featuresPath}/${props.featureId}`],
    trim: false,
    maxBuffer: 1024 * 1024,
  })
  if (!result.ok) return []
  return result.stdout
    .split('\n')
    .map((line) => line.slice(3).trim())
    .filter(
      (path) =>
        path &&
        !path.includes('/.agent-center/') &&
        !isFeatureRecordPath({ path, featuresPath }),
    )
}
