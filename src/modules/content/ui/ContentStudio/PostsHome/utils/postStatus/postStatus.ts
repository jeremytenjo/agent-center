import type { ComponentProps } from 'react'
import type { Badge } from '../../../../../../../components/ui/badge'
import type { z } from 'zod'
import { editorialStatusSchema } from '../../../../../../../schemas/content.schema'

export type EditorialStatus = z.infer<typeof editorialStatusSchema>

type BadgeVariant = NonNullable<ComponentProps<typeof Badge>['variant']>

const statuses: Record<EditorialStatus, { label: string; tone: BadgeVariant }> = {
  draft: { label: 'Draft', tone: 'secondary' },
  'in-review': { label: 'In review', tone: 'review' },
  approved: { label: 'Approved', tone: 'info' },
  scheduled: { label: 'Scheduled', tone: 'warning' },
  published: { label: 'Published', tone: 'success' },
  archived: { label: 'Archived', tone: 'outline' },
}

/** Statuses in board order. */
export const postStatuses = editorialStatusSchema.options

/** Statuses only publishing sets; a person can only archive a post from them. */
export const publishingStatuses: readonly EditorialStatus[] = ['scheduled', 'published']

export function isPostStatus(value: string | null | undefined): value is EditorialStatus {
  return editorialStatusSchema.safeParse(value).success
}

export function postStatus(props: { status: string | null | undefined }) {
  return isPostStatus(props.status)
    ? statuses[props.status]
    : { label: props.status ?? 'Unknown', tone: 'outline' as BadgeVariant }
}

/** The statuses a post may be moved to by hand from its current status. */
export function postMoveTargets(props: { status: EditorialStatus }): EditorialStatus[] {
  if (props.status === 'archived') return ['draft', 'in-review', 'approved']
  if (publishingStatuses.includes(props.status)) return ['archived']
  return postStatuses.filter(
    (status) => status !== props.status && !publishingStatuses.includes(status),
  )
}
