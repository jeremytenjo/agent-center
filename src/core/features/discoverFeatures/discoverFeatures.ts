import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'

import { featureIdSchema } from '../../../schemas/ids'
import type { FeatureDefinition } from '../../../schemas/feature.schema'
import { loadFeatureDefinition } from '../../loading/loadFeatureDefinition/loadFeatureDefinition'
import type { LoaderDiagnostic } from '../../loading/staticModuleLoader/staticModuleLoader'
import { resolveFeaturesRoot } from '../../repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'

export type InvalidFeature = {
  featureId: string
  diagnostics: LoaderDiagnostic[]
}

export async function discoverFeatures(props: { root: string }): Promise<{
  featuresRoot: string
  features: FeatureDefinition[]
  invalid: InvalidFeature[]
  diagnostics: LoaderDiagnostic[]
}> {
  let resolved: Awaited<ReturnType<typeof resolveFeaturesRoot>>
  try {
    resolved = await resolveFeaturesRoot({ root: props.root })
  } catch (error) {
    return {
      featuresRoot: join(props.root, 'features'),
      features: [],
      invalid: [],
      diagnostics: [
        {
          code: 'FM105',
          message: error instanceof Error ? error.message : String(error),
          file: join(props.root, 'agent-center.config.ts'),
        },
      ],
    }
  }
  const featuresRoot = resolved.featuresRoot
  const featuresInfo = await stat(featuresRoot).catch(() => null)
  if (!featuresInfo?.isDirectory()) {
    return {
      featuresRoot,
      features: [],
      invalid: [],
      diagnostics: [
        {
          code: 'FM102',
          message: `Features directory not found at ${featuresRoot}.`,
          file: featuresRoot,
        },
      ],
    }
  }

  const entries = await readdir(featuresRoot, { withFileTypes: true })
  const candidates = await Promise.all(
    entries
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
      .sort((left, right) => left.name.localeCompare(right.name))
      .map(async (entry) => {
        if (!featureIdSchema.safeParse(entry.name).success) {
          return {
            featureId: entry.name,
            diagnostics: [
              {
                code: 'FM104',
                message: `Feature directory "${entry.name}" must use a lowercase kebab-case id.`,
                file: join(featuresRoot, entry.name),
              },
            ] satisfies LoaderDiagnostic[],
          }
        }

        const hasEntry = await Promise.all(
          ['feature.ts', 'index.ts'].map(async (name) => {
            const info = await stat(join(featuresRoot, entry.name, name)).catch(
              () => null,
            )
            return Boolean(info?.isFile())
          }),
        )
        if (!hasEntry.some(Boolean)) {
          return {
            featureId: entry.name,
            diagnostics: [
              {
                code: 'FM104',
                message: `Feature directory "${entry.name}" has no feature.ts or index.ts entry file.`,
                file: join(featuresRoot, entry.name),
              },
            ] satisfies LoaderDiagnostic[],
          }
        }

        const loaded = await loadFeatureDefinition({
          featuresRoot,
          featureId: entry.name,
        })
        return {
          feature: loaded.feature,
          featureId: entry.name,
          diagnostics: loaded.diagnostics,
        }
      }),
  )

  const valid = candidates.filter(
    (
      candidate,
    ): candidate is {
      feature: FeatureDefinition
      featureId: string
      diagnostics: LoaderDiagnostic[]
    } => candidate !== null && 'feature' in candidate && candidate.feature !== null,
  )
  const invalid: InvalidFeature[] = candidates
    .filter((candidate): candidate is NonNullable<typeof candidate> => candidate !== null)
    .filter((candidate) => !('feature' in candidate) || candidate.feature === null)
    .map((candidate) => ({
      featureId: candidate.featureId,
      diagnostics: candidate.diagnostics,
    }))

  const seen = new Map<string, string>()
  const duplicateDiagnostics: LoaderDiagnostic[] = []
  for (const candidate of valid) {
    const previous = seen.get(candidate.feature.id)
    if (previous) {
      duplicateDiagnostics.push({
        code: 'FM200',
        message: `Feature id "${candidate.feature.id}" is defined by both ${previous} and ${candidate.featureId}.`,
        file: join(featuresRoot, candidate.featureId),
      })
      continue
    }
    seen.set(candidate.feature.id, candidate.featureId)
  }

  const features = valid
    .filter((candidate) => seen.get(candidate.feature.id) === candidate.featureId)
    .map((candidate) => candidate.feature)
    .sort((left, right) => left.id.localeCompare(right.id))

  return {
    featuresRoot,
    features,
    invalid,
    diagnostics: [
      ...valid.flatMap((candidate) => candidate.diagnostics),
      ...duplicateDiagnostics,
    ],
  }
}
