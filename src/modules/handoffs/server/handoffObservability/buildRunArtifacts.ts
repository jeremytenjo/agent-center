import { existsSync } from 'node:fs'
import { basename } from 'node:path'

import { getAgentConversation } from '../../../../core/agents/agentConversations/agentConversations'
import { ERROR_CODES, AgentCenterError } from '../../../../core/errors/AgentCenterError'
import { runGit } from '../../../../core/git/runGit/runGit'

import type {
  HandoffArtifactFile,
  HandoffArtifactMedia,
  HandoffArtifactProvenance,
  HandoffArtifactTest,
  HandoffBrowserPreview,
  HandoffOtherArtifact,
  HandoffRunArtifacts,
} from '../../../../schemas/handoffView.schema'
import { getHandoffView } from '../../core/handoffViews/handoffViews'
import { openHandoffStore } from '../../core/handoffWork/handoffWork'
import { readHandoffRunSnapshot } from '../../core/handoffRunSnapshots/handoffRunSnapshots'

import {
  isImagePath,
  parseDiffLineCounts,
  resolveSafeWorkspaceFile,
  validatePreviewUrl,
} from './artifactSecurity'
import { attributeRunMessages } from './runAttribution'
import {
  resolveRunWorkspace,
  readCommitRangeSummary,
  normalizeChangeType,
} from './runWorkspace/runWorkspace'
import { SHA_RE } from './runWorkspace/runWorkspace'

const normalizeCommand = (cmd: string): string => cmd.trim().replace(/\s+/g, ' ')

const addProvenance = (
  list: HandoffArtifactProvenance[],
  next: HandoffArtifactProvenance,
): HandoffArtifactProvenance[] => (list.includes(next) ? list : [...list, next])

export async function buildRunArtifacts(props: {
  root: string
  handoffId: string
  runId: string
}): Promise<{ artifacts: HandoffRunArtifacts }> {
  const view = await getHandoffView({ root: props.root, handoffId: props.handoffId })
  const runIndex = view.runs.findIndex((item) => item.id === props.runId)
  if (runIndex < 0)
    throw new AgentCenterError({
      code: ERROR_CODES.selectionNotFound,
      message: 'This execution attempt does not exist on this handoff.',
    })
  const run = view.runs[runIndex]!
  const attemptNumber = runIndex + 1
  const report = view.reports.find((item) => item.runId === run.id) ?? null

  const conversation = await getAgentConversation({
    root: props.root,
    id: run.destinationConversationId,
  }).catch(() => null)
  const { directory, workspace } = await resolveRunWorkspace({
    root: props.root,
    conversation,
    workspaceBranch: run.workspaceBranch,
  })
  const attributed = attributeRunMessages({ conversation, run })
  const { store } = await openHandoffStore({ root: props.root })
  const { snapshot } = readHandoffRunSnapshot({ store, runId: run.id })
  const activities = snapshot?.activities ?? []

  const hasCommitRange = Boolean(
    directory &&
    run.baseCommitSha &&
    run.headCommitSha &&
    SHA_RE.test(run.baseCommitSha) &&
    SHA_RE.test(run.headCommitSha) &&
    run.baseCommitSha !== run.headCommitSha,
  )
  const commitRangeFiles =
    hasCommitRange && directory && run.baseCommitSha && run.headCommitSha
      ? await readCommitRangeSummary({
          directory,
          baseSha: run.baseCommitSha,
          headSha: run.headCommitSha,
        })
      : new Map()

  // 1. Merge & deduplicate file-change evidence across sources with explicit provenance.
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

  // 2. Git diff mode attribution (historical vs current worktree).
  const hasTurnDiffs = Array.from(attributed.changesByPath.values()).some((c) =>
    Boolean(c.diff),
  )
  const currentWorktreeAvailable = Boolean(
    directory &&
    existsSync(directory) &&
    (await runGit({ root: directory, args: ['rev-parse', '--is-inside-work-tree'] })).ok,
  )
  const gitDiff: HandoffRunArtifacts['gitDiff'] = hasCommitRange
    ? {
        mode: 'commit_range',
        label: `Git commit range ${run.baseCommitSha!.slice(0, 7)}..${run.headCommitSha!.slice(0, 7)}`,
        baseCommitSha: run.baseCommitSha,
        headCommitSha: run.headCommitSha,
        currentWorktreeAvailable,
        unavailableReason: null,
      }
    : hasTurnDiffs
      ? {
          mode: 'turn_recorded',
          label: 'Execution-attributed turn diff recorded by Agent Center',
          baseCommitSha: run.baseCommitSha,
          headCommitSha: run.headCommitSha,
          currentWorktreeAvailable,
          unavailableReason: null,
        }
      : {
          mode: 'unavailable',
          label: 'Historical diff unavailable',
          baseCommitSha: run.baseCommitSha,
          headCommitSha: run.headCommitSha,
          currentWorktreeAvailable,
          unavailableReason:
            'No execution-specific commit range or recorded turn diff was captured for this attempt.',
        }

  // 3. Test & verification evidence correlation.
  const commandActivities = activities.filter((item) => item.type === 'commandExecution')
  const testItems: HandoffArtifactTest[] = (report?.tests ?? []).map((entry) => {
    const needle = normalizeCommand(entry.command)
    const match = commandActivities.find((activity) => {
      const cmd =
        typeof activity.command === 'string' ? normalizeCommand(activity.command) : ''
      return cmd && (cmd === needle || cmd.includes(needle) || needle.includes(cmd))
    })
    const output =
      match && typeof match.aggregatedOutput === 'string' ? match.aggregatedOutput : null
    return {
      command: entry.command,
      reportedStatus: entry.result,
      details: entry.details ?? null,
      provenance: 'agent_reported',
      runtimeEvidence: match
        ? {
            command: String(match.command ?? entry.command),
            exitCode: typeof match.exitCode === 'number' ? match.exitCode : null,
            status: typeof match.status === 'string' ? match.status : 'completed',
            outputPreview: output ? output.slice(0, 2_000) : null,
            truncated: Boolean(output && output.length > 2_000),
            timestamp: typeof match.createdAt === 'string' ? match.createdAt : null,
          }
        : null,
    }
  })

  // 4. Screenshots, attachments, browser previews, and other report artifacts.
  const screenshots: HandoffArtifactMedia[] = []
  const attachments: HandoffArtifactMedia[] = []
  const browserPreviews: HandoffBrowserPreview[] = []
  const otherArtifacts: HandoffOtherArtifact[] = []
  const seenUrls = new Set<string>()

  attributed.messages.forEach((message) => {
    message.attachments?.forEach((att) => {
      const previewUrl = `/api/agent-conversations/${encodeURIComponent(run.destinationConversationId)}/attachments/${encodeURIComponent(att.id)}?preview=1`
      const downloadUrl = `/api/agent-conversations/${encodeURIComponent(run.destinationConversationId)}/attachments/${encodeURIComponent(att.id)}`
      const entry: HandoffArtifactMedia = {
        id: `conv-att:${att.id}`,
        label: att.name,
        path: null,
        sourceConversationId: run.destinationConversationId,
        timestamp: message.createdAt,
        description: 'Conversation attachment from this execution turn',
        provenance: message.role === 'user' ? 'user_provided' : 'runtime_observed',
        available: true,
        unavailableReason: null,
        previewUrl,
        downloadUrl,
        canOpenInEditor: false,
        openWorkspaceId: null,
      }
      if (isImagePath({ path: att.name })) screenshots.push(entry)
      else attachments.push(entry)
    })
  })

  ;(report?.artifacts ?? []).forEach((rawRef, idx) => {
    const ref = rawRef.trim()
    if (!ref) return
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(ref)) {
      const check = validatePreviewUrl({ raw: ref })
      if (!check.ok) {
        otherArtifacts.push({
          id: `report-art:${idx}`,
          reference: ref,
          provenance: 'agent_reported',
          validationStatus: 'unsafe_url',
          note: check.reason,
        })
        return
      }
      if (!seenUrls.has(check.url)) {
        seenUrls.add(check.url)
        browserPreviews.push({
          id: `preview:${idx}`,
          url: check.url,
          label: check.local ? `Local preview (${check.hostname})` : check.hostname,
          status: 'recorded_reference',
          provenance: 'agent_reported',
          note: check.local
            ? 'Recorded local development URL; open in Browser panel to inspect if the server is running.'
            : 'Recorded external URL reported by the implementation agent.',
        })
      }
      return
    }
    if (!directory) {
      otherArtifacts.push({
        id: `report-art:${idx}`,
        reference: ref,
        provenance: 'agent_reported',
        validationStatus: 'missing',
        note: 'Implementation workspace is unavailable on disk.',
      })
      return
    }
    const safe = resolveSafeWorkspaceFile({ workspaceDir: directory, rawPath: ref })
    if (!safe.ok) {
      otherArtifacts.push({
        id: `report-art:${idx}`,
        reference: ref,
        provenance: 'agent_reported',
        validationStatus: 'rejected_outside_workspace',
        note: safe.message,
      })
      return
    }
    const artifactEndpoint = `/api/handoffs/${encodeURIComponent(run.handoffId)}/runs/${encodeURIComponent(run.id)}/artifact-file?path=${encodeURIComponent(safe.relativePath)}`
    const media: HandoffArtifactMedia = {
      id: `report-file:${idx}`,
      label: basename(safe.relativePath),
      path: safe.relativePath,
      sourceConversationId: run.destinationConversationId,
      timestamp: report?.submittedAt ?? null,
      description: 'Referenced in implementation report',
      provenance: 'agent_reported',
      available: safe.exists && safe.isFile,
      unavailableReason: safe.exists
        ? safe.isFile
          ? null
          : 'Referenced path is a directory, not a file.'
        : 'Referenced file does not exist in the implementation workspace.',
      previewUrl: safe.exists && safe.isFile ? artifactEndpoint : null,
      downloadUrl: safe.exists && safe.isFile ? `${artifactEndpoint}&download=1` : null,
      canOpenInEditor: Boolean(safe.exists && safe.isFile && workspace.workspaceId),
      openWorkspaceId: safe.exists && safe.isFile ? workspace.workspaceId : null,
    }
    if (isImagePath({ path: safe.relativePath })) screenshots.push(media)
    else attachments.push(media)
  })

  return {
    artifacts: {
      runId: run.id,
      handoffId: run.handoffId,
      revision: run.revision,
      attemptNumber,
      status: run.status,
      destinationConversationId: run.destinationConversationId,
      conversationExists: Boolean(conversation),
      workspace,
      files: Array.from(fileMap.values()),
      gitDiff,
      tests: {
        summary: {
          totalReported: testItems.length,
          reportedPassed: testItems.filter((t) => t.reportedStatus === 'passed').length,
          reportedFailed: testItems.filter((t) => t.reportedStatus === 'failed').length,
          reportedNotRun: testItems.filter((t) => t.reportedStatus === 'not_run').length,
          runtimeCorrelated: testItems.filter((t) => Boolean(t.runtimeEvidence)).length,
        },
        items: testItems,
      },
      screenshots,
      attachments,
      browserPreviews,
      otherArtifacts,
    },
  }
}
