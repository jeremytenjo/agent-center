import {
  emailDraftSchema,
  savedEmailDraftSchema,
  type SaveEmailDraftInput,
} from '../../../../../schemas/email.schema'
import { apiDelete, apiGet, apiPost } from '../../../../../utils/api/api/api'

/** Creates a Gmail draft, or updates the one `draftId` names. */
export function saveGmailDraft(input: SaveEmailDraftInput) {
  return apiPost({
    path: '/api/email/drafts',
    body: input,
    schema: savedEmailDraftSchema,
  })
}

/** Reads the Gmail draft in a thread listed in Drafts. */
export function openGmailDraft(props: { accountId: string; threadId: string }) {
  const query = new URLSearchParams({ accountId: props.accountId })
  return apiGet({
    path: `/api/email/threads/${encodeURIComponent(props.threadId)}/draft?${query}`,
    schema: emailDraftSchema,
  })
}

export async function deleteGmailDraft(props: { accountId: string; draftId: string }) {
  const query = new URLSearchParams({ accountId: props.accountId })
  await apiDelete({
    path: `/api/email/drafts/${encodeURIComponent(props.draftId)}?${query}`,
    body: {},
  })
}
