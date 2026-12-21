import type {
  PublicationReceipt,
  PublishingPayload,
} from '../../publishingAdapters/publishingAdapters'

export type PublishingStatus =
  | 'scheduled'
  | 'ready'
  | 'preparing'
  | 'publishing'
  | 'published'
  | 'draft'
  | 'partial'
  | 'failed'
  | 'reconcile'
  | 'recording'
  | 'cancelled'
  | 'missed'
  | 'updating'
  | 'removing'
  | 'removed'

export type Job = {
  id: string
  project_id: string
  checkout: string
  content_id: string
  feature_id: string | null
  destination: string
  account_id: string | null
  fingerprint: string
  duplicate_key: string
  payload: string
  status: PublishingStatus
  created_at: number
  due_at: number
  expires_at: number
  claim: string | null
  lease_until: number | null
  attempts: number
  receipts: string
  prepared: string
  diagnostic: string | null
}

export const leaseMs = 5 * 60_000

export function jobView(props: { row: Job; details?: boolean }) {
  const payload = JSON.parse(props.row.payload) as PublishingPayload
  return {
    job: {
      id: props.row.id,
      projectId: props.row.project_id,
      featureId: props.row.feature_id,
      contentId: props.row.content_id,
      title: payload.title,
      fingerprint: props.row.fingerprint,
      destination: props.row.destination,
      accountId: props.row.account_id,
      status: props.row.status,
      scheduledAt: payload.scheduledAt,
      timeZone: payload.timeZone,
      dueAt: props.row.due_at,
      createdAt: props.row.created_at,
      attempts: props.row.attempts,
      diagnostic: props.row.diagnostic,
      parts: JSON.parse(props.row.receipts) as PublicationReceipt[],
      ...(props.details ? { payload } : {}),
    },
  }
}
