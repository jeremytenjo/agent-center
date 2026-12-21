import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { approveDecision } from '../../src/core/approvals/approveDecision/approveDecision'
import { approvePlan } from '../../src/core/approvals/approvePlan/approvePlan'
import { clearProjectConfigCache } from '../../src/core/repositories/projectConfig/projectConfig'
import { computePlanVersion } from '../../src/core/version/computePlanVersion/computePlanVersion'
import {
  featureDefinitionSchema,
  type FeatureDefinition,
  type FeatureDefinitionInput,
} from '../../src/schemas/feature.schema'
import { featureStateSchema, type FeatureState } from '../../src/schemas/state.schema'

export const FIXED_TIME = '2026-01-15T12:00:00.000Z'

export async function writeProjectConfig(props: {
  root: string
  source: string
}): Promise<void> {
  await writeFile(join(props.root, 'agent-center.config.ts'), props.source, 'utf8')
  clearProjectConfigCache({ root: props.root })
}

export function baseFeatureInput(
  overrides: Partial<FeatureDefinitionInput> = {},
): FeatureDefinitionInput {
  return {
    id: 'sample-feature',
    title: 'Sample Feature',
    status: 'ready',
    description: 'A focused feature used by Agent Center tests.',
    discovery: {
      problem: 'Users cannot complete a critical workflow.',
      targetUsers: ['Signed-in users'],
      userNeeds: [
        {
          id: 'UN-01',
          description: 'Complete the workflow without losing progress.',
          role: 'Signed-in user',
        },
      ],
      desiredOutcome: 'Users complete the workflow successfully.',
      evidence: [],
      assumptions: [],
      openQuestions: [],
      constraints: ['Keep the repository architecture.'],
      nonGoals: ['Unrelated refactors.'],
      successMetrics: [
        {
          id: 'SM-01',
          name: 'Workflow completion',
          description: 'Share of users who complete the workflow.',
          measurement: 'Existing analytics event.',
        },
      ],
    },
    requirements: [
      {
        id: 'REQ-01',
        title: 'Complete workflow',
        description: 'The user can complete the workflow.',
        priority: 'must',
        userNeedIds: ['UN-01'],
      },
    ],
    acceptanceCriteria: [
      {
        id: 'AC-01',
        description: 'Completing the workflow shows a success state.',
        requirementIds: ['REQ-01'],
        verification: { type: 'automated', method: 'Replay the workflow.' },
      },
    ],
    screens: [
      {
        id: 'SCR-01',
        title: 'Workflow',
        description: 'The workflow screen.',
        route: '/workflow',
        states: ['default'],
      },
    ],
    flows: [
      {
        id: 'FLOW-01',
        title: 'Workflow flow',
        screenIds: ['SCR-01'],
        steps: [],
      },
    ],
    tasks: [
      {
        id: 'T-01',
        title: 'Implement workflow',
        description: 'Implement the workflow end to end.',
        dependsOn: [],
        acceptanceCriteria: ['AC-01'],
        requirementIds: ['REQ-01'],
        screenIds: ['SCR-01'],
        rubricCriteria: ['RC-01'],
        files: [{ path: 'src/workflow.ts', operation: 'create' }],
      },
    ],
    rubrics: [
      {
        id: 'RUB-01',
        title: 'Workflow quality',
        version: 1,
        criteria: [
          {
            id: 'RC-01',
            description: 'The workflow completes.',
            expectation: 'A user can complete the workflow and see success.',
            weight: 1,
            critical: true,
            evidenceRequired: [],
            evaluationIds: ['E-01'],
            requirementIds: ['REQ-01'],
          },
        ],
      },
    ],
    evaluations: [
      {
        id: 'E-01',
        title: 'Workflow behavior',
        description: 'Replay the workflow and verify success.',
        method: 'agent_device',
        requirements: ['REQ-01'],
        rubricCriteria: ['RC-01'],
        taskIds: ['T-01'],
        expectedOutcome: 'The workflow reaches success.',
        evidenceRequired: [],
      },
    ],
    productionEvaluations: [],
    decisions: [],
    repositoryConstraints: ['Do not add a database.'],
    metadata: { owners: ['Test'], tags: ['test'], updatedAt: FIXED_TIME },
    ...overrides,
  }
}

export async function createTempRepository(
  props: {
    feature?: FeatureDefinitionInput
    approved?: boolean
    id?: string
    /** The repository folder's name, which the app shows as the project name. */
    name?: string
  } = {},
): Promise<{
  root: string
  feature: FeatureDefinition
  featureId: string
  stateFile: string
  planVersion: string
  cleanup: () => Promise<void>
}> {
  const parent = await mkdtemp(join(tmpdir(), 'agent-center-test-'))
  const root = props.name ? join(parent, props.name) : parent
  if (props.name) await mkdir(root)
  const input = props.feature ?? baseFeatureInput()
  const featureId = props.id ?? input.id ?? 'sample-feature'
  const feature = featureDefinitionSchema.parse({ ...input, id: featureId })
  const featureDirectory = join(root, 'features', featureId)
  await mkdir(featureDirectory, { recursive: true })
  await writeFile(
    join(featureDirectory, 'feature.ts'),
    `import { defineFeature } from '@agent-center/schemas/define'\n\nexport default defineFeature(${JSON.stringify(feature, null, 2)})\n`,
    'utf8',
  )
  const stateFile = join(featureDirectory, '.agent-center', 'state.json')
  const version = computePlanVersion({ feature })
  if (props.approved !== false) {
    let state: FeatureState = {
      schemaVersion: 1,
      featureId,
      revision: 1,
      plan: { approvedPlanVersion: null, approvals: [] },
      rubrics: { approvals: [] },
      decisions: { approvals: [], drafts: [] },
      questions: { proposals: [] },
      sectionApprovals: [],
      tasks: {},
      evaluationRuns: [],
      productionRuns: [],
      regressionCases: [],
      updatedAt: FIXED_TIME,
    }
    const criticalAssumptions = feature.discovery.assumptions
      .filter(
        (assumption) =>
          assumption.status === 'unvalidated' && assumption.impact === 'critical',
      )
      .map((assumption) => assumption.id)
    for (const decision of feature.decisions) {
      if (decision.status === 'superseded') continue
      const result = approveDecision({
        feature,
        state,
        decisionId: decision.id,
        approvedBy: 'Test human',
        now: FIXED_TIME,
      })
      state = result.state
    }
    const approved = approvePlan({
      feature,
      state,
      planVersion: version.planVersion,
      approvedBy: 'Test human',
      acknowledgedAssumptionIds: criticalAssumptions,
      checklist: {
        problemUnderstood: true,
        usersIdentified: true,
        outcomeClear: true,
        worthBuilding: true,
      },
      approveRubrics: true,
      now: FIXED_TIME,
    })
    state = featureStateSchema.parse({
      ...approved.state,
      revision: 2,
      updatedAt: FIXED_TIME,
    })
    await mkdir(join(featureDirectory, '.agent-center'), { recursive: true })
    await writeFile(stateFile, `${JSON.stringify(state, null, 2)}\n`, 'utf8')
  }

  return {
    root,
    feature,
    featureId,
    stateFile,
    planVersion: version.planVersion,
    cleanup: async () => {
      await rm(parent, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    },
  }
}
