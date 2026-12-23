import type { FeatureDefinition } from '../../../../../schemas/feature.schema'
import { FINDING_CODES, type Finding } from '../../../../../schemas/finding.schema'
export function checkFigmaReferences({
  feature,
  add,
}: {
  feature: FeatureDefinition
  add: (finding: Omit<Finding, 'featureId'>) => void
}) {
  // Figma references.
  const figmaRefs: { id: string; type: Finding['entityType']; figma: unknown }[] = [
    { id: feature.id, type: 'feature', figma: feature.figma },
    ...feature.screens.map((screen) => ({
      id: screen.id,
      type: 'screen' as const,
      figma: screen.figma,
    })),
    ...feature.tasks.map((task) => ({
      id: task.id,
      type: 'task' as const,
      figma: task.figma,
    })),
    ...feature.flows.map((flow) => ({
      id: flow.id,
      type: 'feature' as const,
      figma: flow.figma,
    })),
  ]
  for (const ref of figmaRefs) {
    if (!ref.figma) continue
    const value = ref.figma as { fileKey?: string; nodeId?: string; url?: string }
    if (!value.fileKey && !value.nodeId && !value.url) {
      add({
        code: FINDING_CODES.figmaReferenceIncomplete,
        severity: 'warning',
        source: 'plan',
        entityType: ref.type,
        entityId: ref.id,
        message: `${ref.type} ${ref.id} has an empty Figma reference.`,
        hint: 'Record a file key, node id, or URL, or remove the reference.',
      })
    }
  }
}
