import { rm } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

import { resolveFeatureDirectory } from '../../repositories/featureRepository/resolveFeatureDirectory/resolveFeatureDirectory'
import { resolveFeaturesRoot } from '../../repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import { inspectFeatureRemoval } from '../inspectFeatureRemoval/inspectFeatureRemoval'
import { ERROR_CODES, FeatureManagerError } from '../../errors/FeatureManagerError'

const git = promisify(execFile)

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
    throw new FeatureManagerError({
      code: ERROR_CODES.conflict,
      message:
        'The feature worktrees or branches changed. Review the updated removal details.',
    })
  for (const worktree of inspection.worktrees) {
    await git('git', ['-C', props.root, 'worktree', 'remove', '--force', worktree.path])
  }
  for (const branch of inspection.branches) {
    await git('git', ['-C', props.root, 'branch', '-D', '--', branch.name])
  }
  await rm(resolved.featureDirectory, { recursive: true })
  return {
    removedFeatureId: resolved.featureId,
    featureDirectory: resolved.featureDirectory,
  }
}
