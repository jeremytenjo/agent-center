import { basename } from 'node:path'
import type {
  HandoffArtifactMedia,
  HandoffBrowserPreview,
  HandoffOtherArtifact,
} from '../../../../../schemas/handoffView.schema'
import { getHandoffView } from '../../../core/handoffViews/handoffViews'
import {
  isImagePath,
  resolveSafeWorkspaceFile,
  validatePreviewUrl,
} from '../artifactSecurity'
import { attributeRunMessages } from '../runAttribution'
import { resolveRunWorkspace } from '../runWorkspace/runWorkspace'

type View = Awaited<ReturnType<typeof getHandoffView>>
type Run = View['runs'][number]
type Report = View['reports'][number] | null
type Attributed = ReturnType<typeof attributeRunMessages>
type Workspace = Awaited<ReturnType<typeof resolveRunWorkspace>>['workspace']

/**
 * Screenshots, attachments and browser previews from the run's messages and
 * report. A reported path outside the workspace, or an unsafe URL, is kept as
 * another artifact with the reason.
 */
export function collectRunMedia(props: {
  run: Run
  report: Report
  attributed: Attributed
  directory: string | null
  workspace: Workspace
}) {
  const { run, report, attributed, directory, workspace } = props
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
  return { screenshots, attachments, browserPreviews, otherArtifacts }
}
