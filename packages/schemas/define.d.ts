/**
 * The authoring contract for Agent Center project files.
 *
 * This file is generated from the Zod schemas in `src/schemas/` by
 * `npm run contracts:generate`. Do not edit it by hand.
 *
 * Agent Center parses configs and feature definitions statically and never
 * executes them, so these types exist only for TypeScript, editors, and type
 * checks in the project that owns those files.
 */

export type ProjectConfigInput = {
  preview?: {
    script?: string
    npmScript?: string
    port?: number
    command?: string
    args?: string[]
    envFile?: string
    env?: Record<string, string>
  }
  features?: {
    path?: string
    autonomy?: {
      plan?: 'human' | 'agent'
      rubrics?: 'human' | 'agent'
      decisions?: 'human' | 'agent'
      questions?: 'human' | 'agent'
      scope?: 'human' | 'agent'
      reopen?: 'human' | 'agent'
      merge?: 'human' | 'agent'
    }
    highRiskPaths?: string[]
  }
  workspaces?: {
    agentWorktrees?: boolean
  }
  publishing?: {
    website?: {
      workflow: 'repository' | 'deployment' | 'cms' | 'manual'
      publicBaseUrl?: string
    }
  }
  project?: {
    logoPath?: string
  }
}

export type FeatureDefinitionInput = {
  id: string
  title: string
  status?: 'draft' | 'ready' | 'in_progress' | 'review' | 'verified' | 'completed'
  description: string
  discovery: {
    problem: string
    targetUsers?: string[]
    userNeeds?: Array<{
      id: string
      description: string
      role?: string
      painPoint?: string
    }>
    desiredOutcome: string
    businessOutcomes?: Array<{
      id: string
      description: string
      metricId?: string
    }>
    evidence?: Array<{
      id: string
      description: string
      source: string
      type: 'interview' | 'research' | 'analytics' | 'support' | 'observation' | 'other'
      collectedAt?: string
      link?: string
      notes?: string
    }>
    assumptions?: Array<{
      id: string
      description: string
      status: 'unvalidated' | 'validated' | 'invalidated'
      impact?: 'critical' | 'moderate' | 'low'
      validationPlan?: string
    }>
    openQuestions?: Array<{
      id: string
      question: string
      status?: 'open' | 'resolved'
      blocking?: boolean
      answer?: string
      resolvedBy?: string
      resolvedAt?: string
    }>
    constraints?: string[]
    nonGoals?: string[]
    successMetrics?: Array<{
      id: string
      name: string
      description: string
      type?: 'product' | 'business' | 'quality'
      target?: string
      unit?: string
      measurement?: string
    }>
  }
  requirements?: Array<{
    id: string
    title: string
    description: string
    priority?: 'must' | 'should' | 'could'
    userNeedIds?: string[]
    constraint?: string
  }>
  acceptanceCriteria?: Array<{
    id: string
    description: string
    requirementIds?: string[]
    verification?: {
      type?: 'automated' | 'manual'
      method?: string
    }
  }>
  screens?: Array<{
    id: string
    title: string
    description: string
    route?: string
    states?: string[]
    figma?: {
      fileKey?: string
      nodeId?: string
      nodeName?: string
      url?: string
    }
  }>
  flows?: Array<{
    id: string
    title: string
    description?: string
    screenIds?: string[]
    steps?: Array<{
      from: string
      to: string
      label?: string
      condition?: string
    }>
    figma?: {
      fileKey?: string
      nodeId?: string
      nodeName?: string
      url?: string
    }
  }>
  tasks?: Array<{
    id: string
    title: string
    description: string
    dependsOn?: string[]
    acceptanceCriteria?: string[]
    requirementIds?: string[]
    screenIds?: string[]
    decisionIds?: string[]
    rubricCriteria?: string[]
    files?: Array<{
      path: string
      operation: 'create' | 'modify' | 'reuse'
      description?: string
      imports?: string[]
    }>
    figma?: {
      fileKey?: string
      nodeId?: string
      nodeName?: string
      url?: string
    }
    parallelizable?: boolean
    complexity?: 'small' | 'medium' | 'large'
  }>
  rubrics?: Array<{
    id: string
    title: string
    description?: string
    version?: number
    criteria?: Array<{
      id: string
      description: string
      expectation: string
      weight?: number
      critical?: boolean
      evidenceRequired?: string[]
      evaluationIds?: string[]
      requirementIds?: string[]
    }>
  }>
  evaluations?: Array<{
    id: string
    title: string
    description: string
    method: 'automated_test' | 'agent_review' | 'manual_review' | 'playwright' | 'figma_comparison' | 'agent_device' | 'analytics' | 'survey' | 'other'
    requirements?: string[]
    rubricCriteria?: string[]
    taskIds?: string[]
    expectedOutcome: string
    evidenceRequired?: string[]
    instructions?: string
    figma?: {
      fileKey?: string
      nodeId?: string
      nodeName?: string
      url?: string
    }
  }>
  productionEvaluations?: Array<{
    id: string
    title: string
    description: string
    outcomeId?: string
    metricName: string
    metricDescription: string
    measurementMethod: string
    dataSource: string
    baseline?: string
    target: string
    measurementWindow: string
    reviewer: string
    requirements?: string[]
    rubricCriteria?: string[]
    status?: 'pending' | 'measuring' | 'measured' | 'inconclusive'
  }>
  decisions?: Array<{
    id: string
    title: string
    context: string
    decision: string
    alternatives?: Array<{
      option: string
      rationale: string
      tradeoffs?: string
    }>
    rationale: string
    tradeoffs?: string[]
    status?: 'proposed' | 'approved' | 'superseded'
    affectedRequirementIds?: string[]
    affectedTaskIds?: string[]
    supersededBy?: string
    proposedBy?: string
    approval?: {
      approvedBy: string
      approvedAt: string
      note?: string
    }
  }>
  figma?: {
    fileKey?: string
    nodeId?: string
    nodeName?: string
    url?: string
  }
  repositoryConstraints?: string[]
  approval?: {
    proposedBy?: string
    proposedAt?: string
    requiredReviewers?: string[]
    notes?: string
  }
  metadata?: {
    owners?: string[]
    tags?: string[]
    createdAt?: string
    updatedAt?: string
  }
}

export type TaskDefinitionInput = {
  id: string
  title: string
  description: string
  dependsOn?: string[]
  acceptanceCriteria?: string[]
  requirementIds?: string[]
  screenIds?: string[]
  decisionIds?: string[]
  rubricCriteria?: string[]
  files?: Array<{
    path: string
    operation: 'create' | 'modify' | 'reuse'
    description?: string
    imports?: string[]
  }>
  figma?: {
    fileKey?: string
    nodeId?: string
    nodeName?: string
    url?: string
  }
  parallelizable?: boolean
  complexity?: 'small' | 'medium' | 'large'
}

export type RubricInput = {
  id: string
  title: string
  description?: string
  version?: number
  criteria?: Array<{
    id: string
    description: string
    expectation: string
    weight?: number
    critical?: boolean
    evidenceRequired?: string[]
    evaluationIds?: string[]
    requirementIds?: string[]
  }>
}

export type EvaluationDefinitionInput = {
  id: string
  title: string
  description: string
  method: 'automated_test' | 'agent_review' | 'manual_review' | 'playwright' | 'figma_comparison' | 'agent_device' | 'analytics' | 'survey' | 'other'
  requirements?: string[]
  rubricCriteria?: string[]
  taskIds?: string[]
  expectedOutcome: string
  evidenceRequired?: string[]
  instructions?: string
  figma?: {
    fileKey?: string
    nodeId?: string
    nodeName?: string
    url?: string
  }
}

export type ProductionEvaluationDefinitionInput = {
  id: string
  title: string
  description: string
  outcomeId?: string
  metricName: string
  metricDescription: string
  measurementMethod: string
  dataSource: string
  baseline?: string
  target: string
  measurementWindow: string
  reviewer: string
  requirements?: string[]
  rubricCriteria?: string[]
  status?: 'pending' | 'measuring' | 'measured' | 'inconclusive'
}

export type DecisionInput = {
  id: string
  title: string
  context: string
  decision: string
  alternatives?: Array<{
    option: string
    rationale: string
    tradeoffs?: string
  }>
  rationale: string
  tradeoffs?: string[]
  status?: 'proposed' | 'approved' | 'superseded'
  affectedRequirementIds?: string[]
  affectedTaskIds?: string[]
  supersededBy?: string
  proposedBy?: string
  approval?: {
    approvedBy: string
    approvedAt: string
    note?: string
  }
}

/**
 * Marks a declarative project config for Agent Center. The helper returns
 * its argument unchanged; Agent Center reads the object literal, not the call.
 */
export function defineAgentCenterConfig(props: ProjectConfigInput): ProjectConfigInput

/**
 * Marks a declarative definition for Agent Center. The helper returns its
 * argument unchanged; Agent Center reads the object literal, not the call.
 */
export function defineFeature(props: FeatureDefinitionInput): FeatureDefinitionInput

/**
 * Marks a declarative definition for Agent Center. The helper returns its
 * argument unchanged; Agent Center reads the object literal, not the call.
 */
export function defineTask(props: TaskDefinitionInput): TaskDefinitionInput

/**
 * Marks a declarative definition for Agent Center. The helper returns its
 * argument unchanged; Agent Center reads the object literal, not the call.
 */
export function defineRubric(props: RubricInput): RubricInput

/**
 * Marks a declarative definition for Agent Center. The helper returns its
 * argument unchanged; Agent Center reads the object literal, not the call.
 */
export function defineEvaluation(props: EvaluationDefinitionInput): EvaluationDefinitionInput

/**
 * Marks a declarative definition for Agent Center. The helper returns its
 * argument unchanged; Agent Center reads the object literal, not the call.
 */
export function defineProductionEvaluation(props: ProductionEvaluationDefinitionInput): ProductionEvaluationDefinitionInput

/**
 * Marks a declarative definition for Agent Center. The helper returns its
 * argument unchanged; Agent Center reads the object literal, not the call.
 */
export function defineDecision(props: DecisionInput): DecisionInput
