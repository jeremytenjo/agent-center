import { resolveHighRiskPaths } from '../../tasks/deriveTaskRisk/deriveTaskRisk'
import type { Finding } from '../../../schemas/finding.schema'
import { FINDING_CODES } from '../../../schemas/finding.schema'
import { AgentCenterError } from '../../errors/AgentCenterError'
import { comparePlanToRepository } from '../../repositories/repositoryScanner/comparePlanToRepository/comparePlanToRepository'
import { scanRepository } from '../../repositories/repositoryScanner/scanRepository/scanRepository'
import { validateFeature } from '../../validation/validateFeature/validateFeature'
import {
  buildFeatureDetail,
  type FeatureDetailView,
} from '../../presentation/buildFeatureViews/buildFeatureViews'
import { loadFeatureBundle } from '../loadFeatureBundle/loadFeatureBundle'
import { inspectMergeGate } from '../mergeGate/mergeGate'

export async function loadFeatureDetail(props: {
  root: string
  featureId: string
  includeRepository?: boolean
  claimStaleMinutes?: number
}): Promise<{ detail: FeatureDetailView }> {
  const bundle = await loadFeatureBundle({ root: props.root, featureId: props.featureId })

  let repositoryFindings: Finding[] = []
  let repository: ReturnType<typeof validateFeature>['repository'] | undefined

  const plannedPaths = bundle.feature.tasks.flatMap((task) =>
    task.files.map((file) => file.path),
  )
  const safePaths = [
    ...new Set(
      plannedPaths.filter(
        (path) =>
          path.trim().length > 0 &&
          !path.startsWith('/') &&
          !path.split('/').includes('..'),
      ),
    ),
  ]

  if (props.includeRepository !== false && safePaths.length > 0) {
    try {
      const scan = await scanRepository({
        root: props.root,
        paths: safePaths,
        maxDepth: 2,
      })
      const comparison = comparePlanToRepository({
        feature: bundle.feature,
        scan,
      })
      repositoryFindings = comparison.findings
      repository = {
        ...comparison.comparison,
        architecture: comparison.architecture,
      }
    } catch (error) {
      if (error instanceof AgentCenterError) {
        repositoryFindings = [
          {
            code: FINDING_CODES.repositoryBoundaryViolation,
            severity: 'error',
            source: 'repository',
            featureId: bundle.feature.id,
            message: error.message,
            hint: 'Remove unsafe paths from the plan before validating the repository comparison.',
          },
        ]
      } else {
        throw error
      }
    }
  }

  const validation = validateFeature({
    feature: bundle.feature,
    state: bundle.state,
    planVersion: bundle.planVersion,
    loaderDiagnostics: bundle.diagnostics,
    repositoryFindings,
    repository,
    claimStaleMinutes: props.claimStaleMinutes,
  })

  const { detail } = buildFeatureDetail({
    feature: bundle.feature,
    state: bundle.state,
    planVersion: bundle.planVersion,
    validation,
    highRiskPaths: await resolveHighRiskPaths({ root: props.root }),
    merge: await inspectMergeGate({
      root: props.root,
      feature: bundle.feature,
      state: bundle.state,
      planVersion: bundle.planVersion,
    }),
  })
  return { detail }
}
