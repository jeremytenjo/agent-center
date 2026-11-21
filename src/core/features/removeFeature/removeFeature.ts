import { rm } from 'node:fs/promises'
import { join } from 'node:path'

import { resolveFeatureDirectory } from '../../repositories/featureRepository/resolveFeatureDirectory/resolveFeatureDirectory'

export async function removeFeature(props: {
  root: string
  featureId: string
}): Promise<{ removedFeatureId: string; featureDirectory: string }> {
  const resolved = await resolveFeatureDirectory({
    featuresRoot: join(props.root, 'features'),
    featureId: props.featureId,
  })
  await rm(resolved.featureDirectory, { recursive: true })
  return {
    removedFeatureId: resolved.featureId,
    featureDirectory: resolved.featureDirectory,
  }
}
