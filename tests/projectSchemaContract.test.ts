import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'

import type { z } from 'zod'

import type {
  DecisionInput,
  EvaluationDefinitionInput,
  FeatureDefinitionInput,
  ProductionEvaluationDefinitionInput,
  ProjectConfigInput,
  RubricInput,
  TaskDefinitionInput,
} from '../packages/schemas/define'
import { decisionSchema } from '../src/schemas/decision.schema'
import {
  defineAgentCenterConfig,
  defineDecision,
  defineEvaluation,
  defineFeature,
  defineProductionEvaluation,
  defineRubric,
  defineTask,
} from '../src/schemas/define'
import {
  evaluationDefinitionSchema,
  productionEvaluationDefinitionSchema,
  rubricSchema,
} from '../src/schemas/evaluation.schema'
import { featureDefinitionSchema } from '../src/schemas/feature.schema'
import { projectConfigSchema } from '../src/schemas/projectConfig.schema'
import { taskDefinitionSchema } from '../src/schemas/task.schema'
import { buildContractDeclaration } from '../scripts/contracts/generateContracts'

type SchemaInput<T extends z.ZodType> = z.input<T>

/**
 * Compile-time guards: the generated public contract and the Zod schemas Agent
 * Center validates must accept the same authored shapes. Typecheck fails here
 * when either side changes without the other.
 */
const projectConfigToSchema = (
  props: ProjectConfigInput,
): SchemaInput<typeof projectConfigSchema> => props
const projectConfigFromSchema = (
  props: SchemaInput<typeof projectConfigSchema>,
): ProjectConfigInput => props
const featureToSchema = (
  props: FeatureDefinitionInput,
): SchemaInput<typeof featureDefinitionSchema> => props
const featureFromSchema = (
  props: SchemaInput<typeof featureDefinitionSchema>,
): FeatureDefinitionInput => props
const taskToSchema = (
  props: TaskDefinitionInput,
): SchemaInput<typeof taskDefinitionSchema> => props
const taskFromSchema = (
  props: SchemaInput<typeof taskDefinitionSchema>,
): TaskDefinitionInput => props
const rubricToSchema = (props: RubricInput): SchemaInput<typeof rubricSchema> => props
const rubricFromSchema = (props: SchemaInput<typeof rubricSchema>): RubricInput => props
const evaluationToSchema = (
  props: EvaluationDefinitionInput,
): SchemaInput<typeof evaluationDefinitionSchema> => props
const evaluationFromSchema = (
  props: SchemaInput<typeof evaluationDefinitionSchema>,
): EvaluationDefinitionInput => props
const productionToSchema = (
  props: ProductionEvaluationDefinitionInput,
): SchemaInput<typeof productionEvaluationDefinitionSchema> => props
const productionFromSchema = (
  props: SchemaInput<typeof productionEvaluationDefinitionSchema>,
): ProductionEvaluationDefinitionInput => props
const decisionToSchema = (props: DecisionInput): SchemaInput<typeof decisionSchema> =>
  props
const decisionFromSchema = (props: SchemaInput<typeof decisionSchema>): DecisionInput =>
  props

const feature: FeatureDefinitionInput = {
  id: 'demo',
  title: 'Demo feature',
  description: 'A feature used to check the contract.',
  discovery: { problem: 'A problem.', desiredOutcome: 'A better outcome.' },
}
const task: TaskDefinitionInput = {
  id: 'T-01',
  title: 'Demo task',
  description: 'Do the demo.',
}
const rubric: RubricInput = { id: 'R-01', title: 'Demo rubric' }
const evaluation: EvaluationDefinitionInput = {
  id: 'E-01',
  title: 'Demo evaluation',
  description: 'Checks the demo.',
  method: 'agent_review',
  expectedOutcome: 'The demo works.',
}
const production: ProductionEvaluationDefinitionInput = {
  id: 'PE-01',
  title: 'Demo production evaluation',
  description: 'Measures the demo in production.',
  metricName: 'Adoption',
  metricDescription: 'Share of users that adopt the demo.',
  measurementMethod: 'Analytics',
  dataSource: 'Product analytics',
  target: '20%',
  measurementWindow: '30 days',
  reviewer: 'Product',
}
const decision: DecisionInput = {
  id: 'D-01',
  title: 'Demo decision',
  context: 'The demo needed a choice.',
  decision: 'Ship the demo.',
  rationale: 'It proves the contract.',
}
const config: ProjectConfigInput = {
  preview: { npmScript: 'dev', env: { APP_MODE: 'development' } },
  features: { path: 'features' },
  workspaces: { agentWorktrees: true },
}

test('the committed contract is generated from the current schemas', async () => {
  const committed = await readFile(
    join(import.meta.dirname, '..', 'packages', 'schemas', 'define.d.ts'),
    'utf8',
  )
  assert.equal(committed, buildContractDeclaration())
})

test('the public helpers return their arguments unchanged', () => {
  assert.deepEqual(defineAgentCenterConfig(config), config)
  assert.deepEqual(defineFeature(feature), feature)
  assert.deepEqual(defineTask(task), task)
  assert.deepEqual(defineRubric(rubric), rubric)
  assert.deepEqual(defineEvaluation(evaluation), evaluation)
  assert.deepEqual(defineProductionEvaluation(production), production)
  assert.deepEqual(defineDecision(decision), decision)
})

test('the public contract and the validated schemas accept the same values', () => {
  assert.deepEqual(projectConfigToSchema(config), config)
  assert.deepEqual(projectConfigFromSchema(config), config)
  assert.deepEqual(featureToSchema(feature), feature)
  assert.deepEqual(featureFromSchema(feature), feature)
  assert.deepEqual(taskToSchema(task), task)
  assert.deepEqual(taskFromSchema(task), task)
  assert.deepEqual(rubricToSchema(rubric), rubric)
  assert.deepEqual(rubricFromSchema(rubric), rubric)
  assert.deepEqual(evaluationToSchema(evaluation), evaluation)
  assert.deepEqual(evaluationFromSchema(evaluation), evaluation)
  assert.deepEqual(productionToSchema(production), production)
  assert.deepEqual(productionFromSchema(production), production)
  assert.deepEqual(decisionToSchema(decision), decision)
  assert.deepEqual(decisionFromSchema(decision), decision)
})
