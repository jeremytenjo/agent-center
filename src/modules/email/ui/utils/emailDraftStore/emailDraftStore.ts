import { useEffect, useState } from 'react'
import type { OutboxDraft } from '../../../../../schemas/email.schema'
import { projectStorageKey } from '../../../../../utils/project/projectStorage/projectStorage'
import { saveDraftAttachments } from '../../../../conversations/lib/useDraftAttachments/useDraftAttachments'

const DRAFT_SAVED = 'email-draft-saved'

/** What a composer holds when it saves its draft. */
export type ComposedDraft = {
  to: string
  cc: string
  bcc: string
  subject: string
  body: string
  attachments: File[]
}

function writeFields(key: string, fields: Record<string, string>) {
  try {
    for (const [field, value] of Object.entries(fields)) {
      if (value) localStorage.setItem(key + ':' + field, value)
      else localStorage.removeItem(key + ':' + field)
    }
  } catch {
    /* Storage may be unavailable. */
  }
}

/** Removes an outbox composer's local copy of a message. */
export function forgetOutboxDraft(id: string) {
  forgetComposerDraft('email-outbox:' + id)
}

/** Removes the fields and attachments a composer saved under `scope`. */
export function forgetComposerDraft(scope: string) {
  const key = projectStorageKey({ key: scope })
  try {
    ;['to', 'cc', 'bcc', 'subject', 'body', 'restored'].forEach((field) =>
      localStorage.removeItem(key + ':' + field),
    )
  } catch {
    /* Storage may be unavailable. */
  }
  void saveDraftAttachments({ key, files: [] }).catch(() => undefined)
}

/**
 * Saves an unsent outbox message as the draft of the composer it came from: a
 * new email reopens in New email, a reply in its thread's reply box.
 */
export async function saveOutboxDraft(props: {
  draft: OutboxDraft
  values: ComposedDraft
}) {
  const { draft, values } = props
  const key = projectStorageKey({
    key:
      draft.kind === 'reply'
        ? `email-reply:${draft.input.accountId}:${draft.threadId}`
        : `email-compose:${draft.input.accountId}`,
  })
  writeFields(
    key,
    draft.kind === 'reply'
      ? { body: values.body }
      : {
          to: values.to,
          cc: values.cc,
          bcc: values.bcc,
          subject: values.subject,
          body: values.body,
        },
  )
  await saveDraftAttachments({ key, files: values.attachments })
  window.dispatchEvent(new Event(DRAFT_SAVED))
}

/** Changes when a draft is saved elsewhere, so a composer can remount and reload it. */
export function useDraftRevision() {
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const bump = () => setRevision((value) => value + 1)
    window.addEventListener(DRAFT_SAVED, bump)
    return () => window.removeEventListener(DRAFT_SAVED, bump)
  }, [])
  return revision
}
