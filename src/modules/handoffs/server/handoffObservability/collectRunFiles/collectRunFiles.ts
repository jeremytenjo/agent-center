import type {
  HandoffArtifactFile,
  HandoffArtifactProvenance,
} from '../../../../../schemas/handoffView.schema'
import { getHandoffView } from '../../../core/handoffViews/handoffViews'
import { parseDiffLineCounts, resolveSafeWorkspaceFile } from '../artifactSecurity'
import { attributeRunMessages } from '../runAttribution'
import { resolveRunWorkspace, normalizeChangeType } from '../runWorkspace/runWorkspace'
import type { readHandoffRunSnapshot as SnapshotReader } from '../../../core/handoffRunSnapshots/handoffRunSnapshots'

type View = Awaited<ReturnType<typeof getHandoffView>>
type Report = View['reports'][number] | null
type Attributed = ReturnType<typeof attributeRunMessages>
type Workspace = Awaited<ReturnType<typeof resolveRunWorkspace>>['workspace']
type Activities = NonNullable<ReturnType<typeof SnapshotReader>['snapshot']>['activities']

const addProvenance = (
  list: HandoffArtifactProvenance[],
  next: HandoffArtifactProvenance,
): HandoffArtifactProvenance[] => (list.includes(next) ? list : [...list, next])

/**
 * Merges file-change evidence from the turn diffs, the commit range, runtime
 * activity and the agent's report into one entry per path, keeping each source as provenance.
 */
export function collectRunFiles(props: {
  directory: string | null
  workspace: Workspace
  attributed: Attributed
  commitRangeFiles: Map<
    string,
    {
      changeType: HandoffArtifactFile['changeType']
      addedLines: number | null
      removedLines: number | null
    }
  >
  activities: Activities
  report: Report
}) {
  const { directory, workspace, attributed, commitRangeFiles, activities, report } = props
  const fileMap = new Map<string, HandoffArtifactFile>()
  const upsertFile = (entry: {
    rawPath: string
    provenance: HandoffArtifactProvenance
    changeType?: HandoffArtifactFile['changeType']
    addedLines?: number | null
    removedLines?: number | null
    diffSource?: HandoffArtifactFile['diffSource']
  }) => {
    const safe = directory
      ? resolveSafeWorkspaceFile({ workspaceDir: directory, rawPath: entry.rawPath })
      : null
    const pathKey = safe && safe.ok ? safe.relativePath : entry.rawPath.trim()
    if (!pathKey) return
    const existing = fileMap.get(pathKey)
    const validationNote =
      safe && !safe.ok ? safe.message : (existing?.validationNote ?? null)
    const fileExists = safe && safe.ok ? safe.exists && safe.isFile : false
    const canOpen = Boolean(
      safe && safe.ok && fileExists && workspace.exists && workspace.workspaceId,
    )
    const nextDiffSource: HandoffArtifactFile['diffSource'] =
      existing && existing.diffSource !== 'none'
        ? existing.diffSource
        : (entry.diffSource ?? 'none')
    fileMap.set(pathKey, {
      path: pathKey,
      changeType:
        existing && existing.changeType !== 'unknown'
          ? existing.changeType
          : (entry.changeType ?? 'unknown'),
      addedLines: existing?.addedLines ?? entry.addedLines ?? null,
      removedLines: existing?.removedLines ?? entry.removedLines ?? null,
      provenance: addProvenance(existing?.provenance ?? [], entry.provenance),
      diffSource: nextDiffSource,
      diffAvailable: nextDiffSource !== 'none',
      fileExists,
      canOpenInEditor: canOpen,
      openWorkspaceId: canOpen ? workspace.workspaceId : null,
      validationNote,
    })
  }

  attributed.changesByPath.forEach((change) => {
    const counts = parseDiffLineCounts({ diff: change.diff })
    upsertFile({
      rawPath: change.path,
      provenance: 'runtime_observed',
      changeType: normalizeChangeType(change.kind),
      addedLines: counts.addedLines,
      removedLines: counts.removedLines,
      diffSource: change.diff ? 'turn_diff' : 'none',
    })
  })

  commitRangeFiles.forEach((info, filePath) => {
    upsertFile({
      rawPath: filePath,
      provenance: 'repository_derived',
      changeType: info.changeType,
      addedLines: info.addedLines,
      removedLines: info.removedLines,
      diffSource: 'commit_range',
    })
  })

  activities.forEach((item) => {
    if (item.type === 'fileChange' && typeof item.path === 'string') {
      const diff = typeof item.diff === 'string' ? item.diff : undefined
      const counts = parseDiffLineCounts({ diff })
      upsertFile({
        rawPath: item.path,
        provenance: 'runtime_observed',
        changeType: normalizeChangeType(
          typeof item.kind === 'string' ? item.kind : undefined,
        ),
        addedLines: counts.addedLines,
        removedLines: counts.removedLines,
      })
    }
  })

  report?.filesChanged.forEach((filePath) => {
    upsertFile({
      rawPath: filePath,
      provenance: 'agent_reported',
    })
  })
  return { files: Array.from(fileMap.values()) }
}
