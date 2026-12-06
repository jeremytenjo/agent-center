import { runGit } from '../../git/runGit/runGit'
import { resolveFeaturesRoot } from '../../repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'

export async function readFeaturePlanDiff(props: {
  root: string
  featureId: string
  approvedAt?: string
}): Promise<{ baseCommit: string | null; diff: string }> {
  const { featuresPath } = await resolveFeaturesRoot({ root: props.root })
  const featurePath = `${featuresPath}/${props.featureId}`
  const exclude = `:(exclude)${featurePath}/.agent-center/state.json`

  let baseCommit: string | null = null
  if (props.approvedAt) {
    const found = await runGit({
      root: props.root,
      maxBuffer: 1024 * 1024,
      args: ['log', '-1', '--before', props.approvedAt, '--format=%H', '--', featurePath],
    })
    baseCommit = (found.ok && found.stdout) || null
  }

  const args = ['diff', ...(baseCommit ? [baseCommit] : []), '--', featurePath, exclude]
  const result = await runGit({
    root: props.root,
    args,
    trim: false,
    maxBuffer: 5 * 1024 * 1024,
  })

  return { baseCommit, diff: result.ok ? result.stdout : '' }
}
