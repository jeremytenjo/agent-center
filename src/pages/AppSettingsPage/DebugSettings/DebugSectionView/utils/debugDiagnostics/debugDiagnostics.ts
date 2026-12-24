import { z } from 'zod'
import {
  encodeAttachments,
  attachmentsFit,
} from '../../../../../../modules/conversations/core/chatAttachments/chatAttachments'
import { apiGet, apiPost } from '../../../../../../utils/api/api/api'
import { debugViewSchema } from '../../../../../../schemas/debug.schema'
import { PERSONAL_ASSISTANT_TYPE_ID } from '../../../../../../schemas/agentType.schema'
import { openAgentRail } from '../../../../../../modules/conversations/lib/useAgentRailOpen/useAgentRailOpen'
import { globalPageHref } from '../../../../../../utils/host/host/gatewayScope'

/** Every debug section for the project, with info-level logs dropped, as one JSON document. */
export async function debugSnapshot(props: { projectId: string }): Promise<string> {
  const diagnostics = await Promise.all(
    [
      'overview',
      'project-servers',
      'agent-processes',
      'terminal-processes',
      'background-jobs',
      'network',
      'database',
      'logs',
      'worktrees',
      'app-updates',
    ].map(async (section) => {
      try {
        const view = await apiGet({
          path:
            props.projectId === 'current'
              ? `/api/debug/${section}`
              : `/api/debug/project/${props.projectId}/${section}`,
          schema: debugViewSchema,
        })
        return {
          ...view,
          logs: view.logs?.filter((log) => log.level !== 'info').slice(0, 35),
        }
      } catch (failure) {
        return {
          section,
          error: failure instanceof Error ? failure.message : String(failure),
        }
      }
    }),
  )
  return JSON.stringify({ collectedAt: new Date().toISOString(), diagnostics }, null, 2)
}

/** Starts a Personal Assistant conversation with the diagnostics attached and opens it. */
export async function investigateDiagnostics(props: {
  projectId: string
}): Promise<void> {
  const diagnostics = await debugSnapshot({ projectId: props.projectId })
  const file = new File([diagnostics], 'agent-center-diagnostics.json', {
    type: 'application/json',
  })
  if (!attachmentsFit({ files: [file] }))
    throw new Error(
      'Diagnostics exceed the attachment limit. Select a project or copy the diagnostics instead.',
    )
  const created = await apiPost({
    path: '/api/agent-conversations?scope=global',
    body: {
      typeId: PERSONAL_ASSISTANT_TYPE_ID,
      title: 'Investigate system diagnostics',
    },
    schema: z.object({ conversation: z.object({ id: z.string() }) }),
  })
  const id = created.conversation.id
  await apiPost({
    path: `/api/agent-conversations/${id}/messages?scope=global`,
    body: {
      message:
        'Investigate the attached Agent Center diagnostics. Identify causes of errors and recommend recovery steps.',
      attachments: (await encodeAttachments({ files: [file] })).attachments,
    },
  })
  openAgentRail()
  const href = globalPageHref(
    `#/personal-assistant?conversation=${encodeURIComponent(id)}`,
  )
  if (href.startsWith('#')) window.location.hash = href
  else window.location.href = href
}
