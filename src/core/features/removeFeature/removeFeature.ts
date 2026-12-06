import { rm } from 'node:fs/promises'
import { runGitOrThrow } from '../../git/runGit/runGit'

import { resolveFeatureDirectory } from '../../repositories/featureRepository/resolveFeatureDirectory/resolveFeatureDirectory'
import { resolveFeaturesRoot } from '../../repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import { inspectFeatureRemoval } from '../inspectFeatureRemoval/inspectFeatureRemoval'
import { ERROR_CODES, AgentCenterError } from '../../errors/AgentCenterError'

export async function removeFeature(props: {
  root: string
  featureId: string
  expectedRevision?: string
}): Promise<{ removedFeatureId: string; featureDirectory: string }> {
  const { featuresRoot } = await resolveFeaturesRoot({ root: props.root })
  const resolved = await resolveFeatureDirectory({
    featuresRoot,
    featureId: props.featureId,
  })
  const inspection = await inspectFeatureRemoval({
    root: props.root,
    featureId: props.featureId,
  })
  if (props.expectedRevision && inspection.revision !== props.expectedRevision)
    throw new AgentCenterError({
      code: ERROR_CODES.conflict,
      message:
        'The feature worktrees or branches changed. Review the updated removal details.',
    })
  for (const worktree of inspection.worktrees) {
    await runGitOrThrow({
      root: props.root,
      args: ['worktree', 'remove', '--force', worktree.path],
    })
  }
  for (const branch of inspection.branches) {
    await runGitOrThrow({ root: props.root, args: ['branch', '-D', '--', branch.name] })
  }
  await rm(resolved.featureDirectory, { recursive: true })
  return {
    removedFeatureId: resolved.featureId,
    featureDirectory: resolved.featureDirectory,
  }
}
