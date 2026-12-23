import type { FeatureDefinition } from '../../../../schemas/feature.schema'
import type { Finding } from '../../../../schemas/finding.schema'
import { FINDING_CODES } from '../../../../schemas/finding.schema'
import type { RepositoryScan, ScannedFile } from '../scanRepository/scanRepository'

export type ArchitectureNode = {
  id: string
  path: string
  label: string
  role: 'planned' | 'actual'
  operation: 'create' | 'modify' | 'reuse' | 'actual'
  exists: boolean
  taskIds: string[]
  exportedNames: string[]
}

export type ArchitectureEdge = {
  id: string
  source: string
  target: string
  kind: 'planned' | 'actual'
  importedNames: string[]
}

export type PlannedFileComparison = {
  path: string
  operation: 'create' | 'modify' | 'reuse'
  taskIds: string[]
  exists: boolean
  status: 'expected' | 'present' | 'unexpected_present' | 'missing'
}

export function comparePlanToRepository(props: {
  feature: FeatureDefinition
  scan: RepositoryScan
}): {
  comparison: {
    plannedFiles: PlannedFileComparison[]
    unplannedFiles: string[]
    missingPaths: string[]
    unexpectedPaths: string[]
    directories: string[]
  }
  architecture: { nodes: ArchitectureNode[]; edges: ArchitectureEdge[] }
  findings: Finding[]
} {
  const findings: Finding[] = []
  const plannedByPath = new Map<string, PlannedFileComparison>()
  const plannedPaths = new Set<string>()
  const scannedByPath = new Map<string, ScannedFile>(
    props.scan.files.map((file) => [file.path, file]),
  )

  for (const task of props.feature.tasks) {
    for (const file of task.files) {
      const existing = plannedByPath.get(file.path)
      if (existing) {
        existing.taskIds.push(task.id)
        if (existing.operation !== file.operation) {
          findings.push({
            code: FINDING_CODES.conflictingFileOwnership,
            severity: 'error',
            source: 'plan',
            featureId: props.feature.id,
            entityType: 'file',
            entityId: file.path,
            message: `File ${file.path} is planned as both ${existing.operation} and ${file.operation} by different tasks.`,
            hint: 'Give the file a single owning task, or mark it as reuse for the non-owning task.',
          })
        }
        continue
      }
      const scanned = scannedByPath.get(file.path)
      const exists = scanned?.exists ?? false
      let status: PlannedFileComparison['status'] = 'expected'
      if (file.operation === 'create') {
        if (exists) {
          status = 'unexpected_present'
          findings.push({
            code: FINDING_CODES.plannedCreateFileExists,
            severity: 'warning',
            source: 'repository',
            featureId: props.feature.id,
            entityType: 'file',
            entityId: file.path,
            message: `Task ${task.id} plans to create ${file.path}, but the file already exists.`,
            hint: 'Change the operation to modify, or update the plan if the file is unrelated.',
          })
        }
      } else if (!exists) {
        status = 'missing'
        findings.push({
          code:
            file.operation === 'reuse'
              ? FINDING_CODES.missingReusedFile
              : FINDING_CODES.plannedModifyFileMissing,
          severity: 'error',
          source: 'repository',
          featureId: props.feature.id,
          entityType: 'file',
          entityId: file.path,
          message:
            file.operation === 'reuse'
              ? `Task ${task.id} reuses ${file.path}, but that file does not exist.`
              : `Task ${task.id} modifies ${file.path}, but that file does not exist.`,
          hint: 'Verify the actual repository path before approving the plan.',
        })
      } else {
        status = 'present'
      }

      plannedByPath.set(file.path, {
        path: file.path,
        operation: file.operation,
        taskIds: [task.id],
        exists,
        status,
      })
      plannedPaths.add(file.path)
    }
  }

  const {
    unplannedFiles,
    nodes,
    uniqueEdges,
  }: {
    unplannedFiles: Set<string>
    nodes: ArchitectureNode[]
    uniqueEdges: ArchitectureEdge[]
  } = compareScannedPaths({
    props,
    findings,
    plannedByPath,
    plannedPaths,
    scannedByPath,
  })

  return {
    comparison: {
      plannedFiles: [...plannedByPath.values()].sort((left, right) =>
        left.path.localeCompare(right.path),
      ),
      unplannedFiles: [...unplannedFiles].sort(),
      missingPaths: props.scan.missingPaths,
      directories: props.scan.directories,
      unexpectedPaths: [...plannedByPath.values()]
        .filter((file) => file.status === 'unexpected_present')
        .map((file) => file.path),
    },
    architecture: { nodes, edges: uniqueEdges },
    findings,
  }
}

function compareScannedPaths({
  props,
  findings,
  plannedByPath,
  plannedPaths,
  scannedByPath,
}: {
  props: { feature: FeatureDefinition; scan: RepositoryScan }
  findings: Finding[]
  plannedByPath: Map<string, PlannedFileComparison>
  plannedPaths: Set<string>
  scannedByPath: Map<string, ScannedFile>
}) {
  for (const path of props.scan.boundaryViolations) {
    findings.push({
      code: FINDING_CODES.repositoryBoundaryViolation,
      severity: 'error',
      source: 'repository',
      featureId: props.feature.id,
      entityType: 'file',
      entityId: path,
      message: `A planned file imports a path outside the repository boundary: ${path}`,
      hint: 'Keep all imports inside the configured repository root.',
    })
  }

  const createPaths = new Set(
    [...plannedByPath.values()]
      .filter((file) => file.operation === 'create')
      .map((file) => file.path),
  )
  const unplannedFiles = new Set<string>()
  for (const file of props.scan.files) {
    if (!createPaths.has(file.path)) continue
    for (const imported of file.imports) {
      if (!imported.resolvedPath || plannedPaths.has(imported.resolvedPath)) continue
      unplannedFiles.add(imported.resolvedPath)
    }
  }
  for (const path of [...unplannedFiles].sort()) {
    findings.push({
      code: FINDING_CODES.unplannedDependency,
      severity: 'warning',
      source: 'repository',
      featureId: props.feature.id,
      entityType: 'file',
      entityId: path,
      message: `A newly created planned file imports ${path}, which is not declared in any task's planned files.`,
      hint: 'Declare the dependency as a reuse file, or confirm it is an existing shared module.',
    })
  }

  const nodes: ArchitectureNode[] = []
  const edges: ArchitectureEdge[] = []
  const added = new Set<string>()

  const addNode = (file: ScannedFile, status?: PlannedFileComparison): void => {
    if (added.has(file.path) || nodes.length >= 350) return
    added.add(file.path)
    nodes.push({
      id: `file:${file.path}`,
      path: file.path,
      label: file.path.split('/').at(-1) ?? file.path,
      role: status ? 'planned' : 'actual',
      operation: status?.operation ?? 'actual',
      exists: file.exists,
      taskIds: status?.taskIds ?? [],
      exportedNames: file.exportedNames,
    })
  }

  for (const [path, comparison] of plannedByPath) {
    const scanned = scannedByPath.get(path) ?? {
      path,
      exists: false,
      role: 'planned' as const,
      imports: [],
      exportedNames: [],
      size: null,
    }
    addNode(scanned, comparison)
  }

  for (const file of props.scan.files) {
    if (!added.has(file.path)) addNode(file)
    for (const imported of file.imports) {
      if (!imported.resolvedPath) continue
      edges.push({
        id: `actual:${file.path}->${imported.resolvedPath}`,
        source: file.path,
        target: imported.resolvedPath,
        kind: 'actual',
        importedNames: imported.importedNames,
      })
    }
  }

  for (const task of props.feature.tasks) {
    for (const file of task.files) {
      for (const importedPath of file.imports) {
        const target = plannedByPath.has(importedPath)
          ? importedPath
          : props.scan.files.find((candidate) => candidate.path === importedPath)?.path
        if (!target) continue
        edges.push({
          id: `planned:${file.path}->${target}`,
          source: file.path,
          target,
          kind: 'planned',
          importedNames: [],
        })
      }
    }
  }

  const uniqueEdges = edges.filter(
    (edge, index, all) =>
      all.findIndex((candidate) => candidate.id === edge.id) === index,
  )
  return { unplannedFiles, nodes, uniqueEdges }
}
