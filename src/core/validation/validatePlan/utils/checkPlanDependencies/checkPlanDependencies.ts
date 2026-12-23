import type { FeatureDefinition } from '../../../../../schemas/feature.schema'
import { FINDING_CODES, type Finding } from '../../../../../schemas/finding.schema'
import { detectCycles } from '../../../../dependencies/detectCycles/detectCycles'
export function checkPlanDependencies({
  feature,
  add,
}: {
  feature: FeatureDefinition
  add: (finding: Omit<Finding, 'featureId'>) => void
}) {
  // Task dependency cycles.
  const taskCycles = detectCycles({
    nodes: feature.tasks.map((task) => task.id),
    edges: feature.tasks.flatMap((task) =>
      task.dependsOn.map((dependency) => ({ from: task.id, to: dependency })),
    ),
  })
  for (const cycle of taskCycles.cycles) {
    add({
      code: FINDING_CODES.circularTaskDependency,
      severity: 'error',
      source: 'plan',
      entityType: 'task',
      entityId: cycle[0],
      message: `Circular task dependency: ${[...cycle, cycle[0]].join(' → ')}.`,
      hint: 'Remove the cycle before approving or claiming work.',
    })
  }

  // Planned file dependency cycles and ownership.
  const plannedPaths = new Set(
    feature.tasks.flatMap((task) => task.files.map((file) => file.path)),
  )
  const fileEdges = feature.tasks.flatMap((task) =>
    task.files.flatMap((file) =>
      file.imports
        .filter((imported) => plannedPaths.has(imported))
        .map((imported) => ({ from: file.path, to: imported })),
    ),
  )
  const fileCycles = detectCycles({ nodes: [...plannedPaths], edges: fileEdges })
  for (const cycle of fileCycles.cycles) {
    add({
      code: FINDING_CODES.circularFileDependency,
      severity: 'error',
      source: 'plan',
      entityType: 'file',
      entityId: cycle[0],
      message: `Circular planned file dependency: ${[...cycle, cycle[0]].join(' → ')}.`,
      hint: 'Break the cycle or move shared code into a lower-level module.',
    })
  }

  const ownersByPath = new Map<string, { taskId: string; operation: string }[]>()
  for (const task of feature.tasks) {
    const seenPaths = new Set<string>()
    for (const file of task.files) {
      if (!file.path.trim() || file.path.startsWith('/') || file.path.includes('..')) {
        add({
          code: FINDING_CODES.repositoryBoundaryViolation,
          severity: 'error',
          source: 'plan',
          entityType: 'file',
          entityId: file.path,
          message: `Planned file path must be repository-relative and may not contain "..": ${file.path}`,
        })
      }
      if (seenPaths.has(file.path)) {
        add({
          code: FINDING_CODES.duplicateTaskFile,
          severity: 'warning',
          source: 'plan',
          entityType: 'task',
          entityId: task.id,
          message: `Task ${task.id} lists ${file.path} more than once.`,
        })
      }
      seenPaths.add(file.path)
      ownersByPath.set(file.path, [
        ...(ownersByPath.get(file.path) ?? []),
        { taskId: task.id, operation: file.operation },
      ])
    }
    if (task.files.length === 0) {
      add({
        code: FINDING_CODES.taskMissingFiles,
        severity: 'warning',
        source: 'plan',
        entityType: 'task',
        entityId: task.id,
        message: `Task ${task.id} has no planned files.`,
        hint: 'List the files the implementation agent may create, modify, or reuse.',
      })
    }
  }
  for (const [path, owners] of ownersByPath) {
    const ownersWithWrite = owners.filter((owner) => owner.operation !== 'reuse')
    const uniqueTaskIds = new Set(ownersWithWrite.map((owner) => owner.taskId))
    if (uniqueTaskIds.size > 1) {
      add({
        code: FINDING_CODES.conflictingFileOwnership,
        severity: 'error',
        source: 'plan',
        entityType: 'file',
        entityId: path,
        message: `File ${path} is written by multiple tasks: ${[...uniqueTaskIds].join(', ')}.`,
        hint: 'Assign one owning task and let other tasks reuse the file.',
      })
    }
  }
}
