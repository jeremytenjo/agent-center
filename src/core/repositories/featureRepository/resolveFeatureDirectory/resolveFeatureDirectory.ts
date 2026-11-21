import { readdir, realpath, stat } from 'node:fs/promises'
import { isAbsolute, join, relative } from 'node:path'

import { FeatureManagerError, ERROR_CODES } from '../../../errors/FeatureManagerError'
import { featureIdSchema } from '../../../../schemas/ids'

async function isDirectory(path: string): Promise<boolean> {
  const info = await stat(path).catch(() => null)
  return Boolean(info?.isDirectory())
}

export async function resolveFeatureDirectory(props: {
  featuresRoot: string
  featureId: string
}): Promise<{
  featureDirectory: string
  featureId: string
  stateDirectory: string
  stateFile: string
}> {
  if (!featureIdSchema.safeParse(props.featureId).success) {
    throw new FeatureManagerError({
      code: ERROR_CODES.invalidArguments,
      message: `Invalid feature id: ${props.featureId}`,
      details: { featureId: props.featureId },
    })
  }

  const featuresRoot = await realpath(props.featuresRoot).catch(() => null)
  if (!featuresRoot) {
    throw new FeatureManagerError({
      code: ERROR_CODES.featureNotFound,
      message: `Features directory not found at ${props.featuresRoot}.`,
      details: { featuresRoot: props.featuresRoot },
    })
  }

  const candidate = join(featuresRoot, props.featureId)
  if (!(await isDirectory(candidate))) {
    throw new FeatureManagerError({
      code: ERROR_CODES.featureNotFound,
      message: `Feature "${props.featureId}" does not exist.`,
      details: { featureId: props.featureId },
    })
  }

  const featureDirectory = await realpath(candidate)
  const relativePath = relative(featuresRoot, featureDirectory)
  if (relativePath.startsWith('..') || isAbsolute(relativePath)) {
    throw new FeatureManagerError({
      code: ERROR_CODES.repositoryBoundary,
      message: 'Feature directory escapes the configured features root.',
      details: { featureId: props.featureId },
    })
  }

  const entries = await readdir(featureDirectory)
  if (!entries.includes('feature.ts') && !entries.includes('index.ts')) {
    throw new FeatureManagerError({
      code: ERROR_CODES.featureNotFound,
      message: `Feature "${props.featureId}" has no feature.ts or index.ts entry file.`,
      details: { featureId: props.featureId, files: entries },
    })
  }

  return {
    featureDirectory,
    featureId: props.featureId,
    stateDirectory: join(featureDirectory, '.feature-manager'),
    stateFile: join(featureDirectory, '.feature-manager', 'state.json'),
  }
}
