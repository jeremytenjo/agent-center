import { stat } from 'node:fs/promises'
import { join } from 'node:path'

import { FeatureManagerError, ERROR_CODES } from '../../errors/FeatureManagerError'
import { featureDefinitionSchema, type FeatureDefinition } from '../../../schemas/feature.schema'
import { resolveFeatureDirectory } from '../../repositories/featureRepository/resolveFeatureDirectory/resolveFeatureDirectory'
import {
  StaticModuleLoader,
  type LoaderDiagnostic,
} from '../staticModuleLoader/staticModuleLoader'

async function findEntryFile(props: { featureDirectory: string }): Promise<string> {
  for (const name of ['feature.ts', 'index.ts']) {
    const path = join(props.featureDirectory, name)
    const info = await stat(path).catch(() => null)
    if (info?.isFile()) return path
  }
  throw new FeatureManagerError({
    code: ERROR_CODES.featureNotFound,
    message: `Feature has no feature.ts or index.ts entry file in ${props.featureDirectory}.`,
  })
}

export async function loadFeatureDefinition(props: {
  featuresRoot: string
  featureId: string
}): Promise<{
  feature: FeatureDefinition | null
  featureDirectory: string
  entryFile: string
  diagnostics: LoaderDiagnostic[]
}> {
  const paths = await resolveFeatureDirectory({
    featuresRoot: props.featuresRoot,
    featureId: props.featureId,
  })
  const entryFile = await findEntryFile({ featureDirectory: paths.featureDirectory })
  const loader = new StaticModuleLoader({ allowedRoot: paths.featureDirectory })
  const loaded = await loader.loadEntry({ entryPath: entryFile })

  if (loaded.exports.default === undefined) {
    loaded.diagnostics.push({
      code: 'FM103',
      message: 'Feature entry file must have a default export created with defineFeature(...).',
      file: entryFile,
    })
    return {
      feature: null,
      featureDirectory: paths.featureDirectory,
      entryFile,
      diagnostics: loaded.diagnostics,
    }
  }

  const parsed = featureDefinitionSchema.safeParse(loaded.exports.default)
  if (!parsed.success) {
    const issues = parsed.error.issues
      .slice(0, 20)
      .map((issue) => {
        const path = issue.path.map((segment) => String(segment)).join('.')
        return path ? `${path}: ${issue.message}` : issue.message
      })
    loaded.diagnostics.push({
      code: 'FM105',
      message: `Feature definition failed schema validation: ${issues.join('; ')}`,
      file: entryFile,
    })
    return {
      feature: null,
      featureDirectory: paths.featureDirectory,
      entryFile,
      diagnostics: loaded.diagnostics,
    }
  }

  if (parsed.data.id !== props.featureId) {
    loaded.diagnostics.push({
      code: 'FM104',
      message: `Feature id "${parsed.data.id}" does not match its directory "${props.featureId}".`,
      file: entryFile,
    })
    return {
      feature: null,
      featureDirectory: paths.featureDirectory,
      entryFile,
      diagnostics: loaded.diagnostics,
    }
  }

  return {
    feature: parsed.data,
    featureDirectory: paths.featureDirectory,
    entryFile,
    diagnostics: loaded.diagnostics,
  }
}
