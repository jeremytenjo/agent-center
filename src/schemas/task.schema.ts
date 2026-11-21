import { z } from 'zod'

import { figmaReferenceSchema } from './discovery.schema'
import {
  acceptanceCriterionIdSchema,
  decisionIdSchema,
  flowIdSchema,
  requirementIdSchema,
  rubricCriterionIdSchema,
  screenIdSchema,
  taskIdSchema,
} from './ids'

export const fileOperationSchema = z.enum(['create', 'modify', 'reuse'])

export const plannedFileSchema = z
  .object({
    path: z.string(),
    operation: fileOperationSchema,
    description: z.string().optional(),
    imports: z.array(z.string()).default([]),
  })
  .strict()

export const taskDefinitionSchema = z
  .object({
    id: taskIdSchema,
    title: z.string(),
    description: z.string(),
    dependsOn: z.array(taskIdSchema).default([]),
    acceptanceCriteria: z.array(acceptanceCriterionIdSchema).default([]),
    requirementIds: z.array(requirementIdSchema).default([]),
    screenIds: z.array(screenIdSchema).default([]),
    decisionIds: z.array(decisionIdSchema).default([]),
    rubricCriteria: z.array(rubricCriterionIdSchema).default([]),
    files: z.array(plannedFileSchema).default([]),
    figma: figmaReferenceSchema.optional(),
    parallelizable: z.boolean().optional(),
    complexity: z.enum(['small', 'medium', 'large']).default('medium'),
  })
  .strict()

export const requirementSchema = z
  .object({
    id: requirementIdSchema,
    title: z.string(),
    description: z.string(),
    priority: z.enum(['must', 'should', 'could']).default('must'),
    userNeedIds: z.array(z.string()).default([]),
    constraint: z.string().optional(),
  })
  .strict()

export const acceptanceCriterionSchema = z
  .object({
    id: acceptanceCriterionIdSchema,
    description: z.string(),
    requirementIds: z.array(requirementIdSchema).default([]),
    verification: z
      .object({
        type: z.enum(['automated', 'manual']).default('automated'),
        method: z.string().optional(),
      })
      .strict()
      .optional(),
  })
  .strict()

export const screenSchema = z
  .object({
    id: screenIdSchema,
    title: z.string(),
    description: z.string(),
    route: z.string().optional(),
    states: z.array(z.string()).default([]),
    figma: figmaReferenceSchema.optional(),
  })
  .strict()

export const flowStepSchema = z
  .object({
    from: screenIdSchema,
    to: screenIdSchema,
    label: z.string().optional(),
    condition: z.string().optional(),
  })
  .strict()

export const flowSchema = z
  .object({
    id: flowIdSchema,
    title: z.string(),
    description: z.string().optional(),
    screenIds: z.array(screenIdSchema).default([]),
    steps: z.array(flowStepSchema).default([]),
    figma: figmaReferenceSchema.optional(),
  })
  .strict()

export type PlannedFile = z.infer<typeof plannedFileSchema>
export type PlannedFileInput = z.input<typeof plannedFileSchema>
export type TaskDefinition = z.infer<typeof taskDefinitionSchema>
export type TaskDefinitionInput = z.input<typeof taskDefinitionSchema>
export type Requirement = z.infer<typeof requirementSchema>
export type RequirementInput = z.input<typeof requirementSchema>
export type AcceptanceCriterion = z.infer<typeof acceptanceCriterionSchema>
export type AcceptanceCriterionInput = z.input<typeof acceptanceCriterionSchema>
export type Screen = z.infer<typeof screenSchema>
export type ScreenInput = z.input<typeof screenSchema>
export type FlowStep = z.infer<typeof flowStepSchema>
export type Flow = z.infer<typeof flowSchema>
export type FlowInput = z.input<typeof flowSchema>
