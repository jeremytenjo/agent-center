import type { FeatureDefinition } from '../../../schemas/feature.schema'
import { hashContent } from '../computePlanVersion/computePlanVersion'

export type PlanSectionKey =
  | 'identity'
  | 'discovery'
  | 'requirements'
  | 'acceptanceCriteria'
  | 'screens'
  | 'flows'
  | 'tasks'
  | 'rubrics'
  | 'evaluations'
  | 'productionEvaluations'
  | 'decisions'
  | 'repositoryConstraints'
  | 'figma'

const SECTION_LABELS: Record<PlanSectionKey, string> = {
  identity: 'Title and description',
  discovery: 'Discovery',
  requirements: 'Requirements',
  acceptanceCriteria: 'Acceptance criteria',
  screens: 'Screens',
  flows: 'Flows',
  tasks: 'Tasks and file scope',
  rubrics: 'Rubric',
  evaluations: 'Evaluations',
  productionEvaluations: 'Production evaluations',
  decisions: 'Decisions',
  repositoryConstraints: 'Repository constraints',
  figma: 'Figma references',
}

export function computePlanSections(props: { feature: FeatureDefinition }): {
  sections: Record<PlanSectionKey, string>
} {
  const feature = props.feature
  return {
    sections: {
      identity: hashContent({
        value: { title: feature.title, description: feature.description },
      }),
      discovery: hashContent({ value: feature.discovery }),
      requirements: hashContent({ value: feature.requirements }),
      acceptanceCriteria: hashContent({ value: feature.acceptanceCriteria }),
      screens: hashContent({ value: feature.screens }),
      flows: hashContent({ value: feature.flows }),
      tasks: hashContent({ value: feature.tasks }),
      rubrics: hashContent({ value: feature.rubrics }),
      evaluations: hashContent({ value: feature.evaluations }),
      productionEvaluations: hashContent({ value: feature.productionEvaluations }),
      decisions: hashContent({ value: feature.decisions }),
      repositoryConstraints: hashContent({ value: feature.repositoryConstraints }),
      figma: hashContent({ value: feature.figma ?? null }),
    },
  }
}

export function changedPlanSections(props: {
  feature: FeatureDefinition
  snapshot: Record<string, string> | undefined
}): string[] {
  if (!props.snapshot) return []
  const { sections } = computePlanSections({ feature: props.feature })
  return (Object.keys(sections) as PlanSectionKey[])
    .filter((key) => sections[key] !== props.snapshot?.[key])
    .map((key) => SECTION_LABELS[key])
}
