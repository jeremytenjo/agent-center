import { contentSchedulingOverridesSchema } from './contentScheduling.schema'
import { z } from 'zod'
import { contentIdSchema, mediaNameSchema } from './content.schema'

export const destinationId = z.string().regex(/^[a-z][a-z0-9-]{0,79}$/)
const projectId = z.string().min(1).max(256)
const fingerprint = z.string().regex(/^[a-f0-9]{64}$/)
const publicUrl = z.url({ protocol: /^https?$/ }).refine((value) => {
  const url = new URL(value)
  return !url.username && !url.password
})
const options = z.record(z.string().max(80), z.union([z.string().max(400), z.boolean()]))
const scope = { projectId: projectId.optional() }
export const publicationSelection = z.strictObject({
  ...scope,
  contentId: contentIdSchema,
  destination: destinationId,
  accountId: z.uuid().optional(),
  media: z.array(mediaNameSchema).max(32).default([]),
  segments: z.array(z.string().min(1).max(10_000)).min(1).max(25).optional(),
  options: options.default({}),
  scheduledAt: z.iso.datetime({ offset: true }).optional(),
  timeZone: z.string().max(100).optional(),
})
export const manualEvidence = z
  .strictObject({
    url: publicUrl.optional(),
    externalId: z.string().trim().min(1).max(240).optional(),
    publishedAt: z.iso.datetime({ offset: true }),
  })
  .refine(
    (value) => Boolean(value.url || value.externalId),
    'Enter a publication URL or external identifier.',
  )
export const publishingRequestSchema = z.discriminatedUnion('operation', [
  z.strictObject({ operation: z.literal('scheduling-settings'), ...scope }),
  z.strictObject({
    operation: z.literal('set-scheduling-settings'),
    ...scope,
    settings: contentSchedulingOverridesSchema,
  }),
  z.strictObject({
    operation: z.literal('catalog'),
    ...scope,
    all: z.boolean().optional(),
    /** Only this post's jobs, for the post's own publishing section. */
    contentId: contentIdSchema.optional(),
  }),
  z.strictObject({ operation: z.literal('preview'), selection: publicationSelection }),
  z.strictObject({
    operation: z.literal('authorize'),
    selection: publicationSelection,
    fingerprint,
  }),
  z.strictObject({
    // One approval for the same entry on several connected accounts.
    operation: z.literal('authorize-all'),
    selections: z
      .array(z.strictObject({ selection: publicationSelection, fingerprint }))
      .min(1)
      .max(16)
      .refine(
        (items) =>
          new Set(items.map((item) => item.selection.contentId)).size === 1 &&
          new Set(items.map((item) => item.selection.projectId ?? '')).size === 1,
        'Publish one entry of one project at a time.',
      )
      .refine(
        (items) =>
          items.every((item) => item.selection.accountId) &&
          new Set(items.map((item) => item.selection.accountId)).size === items.length,
        'Choose each connected account once.',
      ),
  }),
  z.strictObject({
    // One approval for a schedule of several entries, such as an agent's plan.
    operation: z.literal('authorize-batch'),
    selections: z
      // Portfolio and computer-use (browser) sends run through an agent at send
      // time, so they have no API preview to fingerprint; API destinations need
      // their approved preview fingerprint.
      .array(
        z.strictObject({
          selection: publicationSelection,
          fingerprint: fingerprint.optional(),
          agent: z.boolean().optional(),
        }),
      )
      .min(1)
      .max(64)
      .refine(
        (items) =>
          items.every(
            (item) =>
              item.fingerprint ||
              item.agent ||
              item.selection.destination === 'portfolio',
          ),
        'Prepare a preview for every API destination.',
      )
      .refine(
        (items) => items.every((item) => item.selection.scheduledAt),
        'Give every post in a batch a scheduled time.',
      )
      .refine(
        (items) =>
          new Set(items.map((item) => item.selection.projectId ?? '')).size === 1,
        'Schedule one project at a time.',
      )
      .refine(
        (items) =>
          items.every((item) => item.selection.accountId) &&
          new Set(
            items.map(
              (item) => item.selection.contentId + '\n' + item.selection.accountId,
            ),
          ).size === items.length,
        'Choose a connected account for each post, once per post.',
      ),
  }),
  // The sends planned in posts' front matter `schedule` that this Mac has not scheduled yet.
  z.strictObject({ operation: z.literal('plan'), ...scope }),
  z.strictObject({ operation: z.literal('discard-plan'), ...scope }),
  // Whether agent plans are scheduled without a confirmation (app-wide).
  z.strictObject({
    operation: z.literal('set-auto-schedule'),
    ...scope,
    enabled: z.boolean(),
  }),
  // Whether this Mac publishes the project's scheduled posts (per project, local).
  z.strictObject({
    operation: z.literal('set-publisher'),
    ...scope,
    enabled: z.boolean(),
  }),
  z.strictObject({ operation: z.literal('cancel-portfolio'), ...scope, id: z.uuid() }),
  z.strictObject({
    operation: z.literal('reschedule'),
    jobId: z.uuid(),
    selection: publicationSelection,
    fingerprint,
  }),
  z.strictObject({
    operation: z.literal('update'),
    jobId: z.uuid(),
    selection: publicationSelection,
    fingerprint,
  }),
  z.strictObject({
    operation: z.literal('record'),
    selection: publicationSelection,
    fingerprint,
    evidence: manualEvidence,
  }),
  z.strictObject({
    operation: z.enum(['cancel', 'recover', 'verify', 'details', 'remove']),
    ...scope,
    jobId: z.uuid(),
  }),
  z.strictObject({
    operation: z.literal('reconcile'),
    ...scope,
    jobId: z.uuid(),
    evidence: manualEvidence,
  }),
  z.strictObject({
    operation: z.literal('connect'),
    ...scope,
    destination: destinationId,
    credential: z.string().regex(/^[a-zA-Z0-9._-]{1,80}$/),
    target: z.string().max(200).optional(),
    ownership: z.enum(['personal', 'project']),
  }),
  /**
   * Connects an API destination with a pasted secret, such as a Discord channel
   * webhook URL. The server saves it in macOS Keychain and stores only the
   * Keychain reference.
   */
  z.strictObject({
    operation: z.literal('connect-key'),
    ...scope,
    destination: destinationId,
    secret: z
      .string()
      .trim()
      .min(8)
      .max(8192)
      .regex(/^[!-~]+$/, 'Paste the key without spaces.'),
    target: z.string().trim().min(1).max(200).optional(),
    ownership: z.enum(['personal', 'project']),
  }),
  z.strictObject({
    operation: z.literal('connect-browser'),
    ...scope,
    destination: destinationId,
    username: z.string().trim().min(1).max(120),
    displayName: z.string().trim().min(1).max(120).optional(),
    profileUrl: publicUrl.optional(),
    channels: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
    ownership: z.enum(['personal', 'project']).default('personal'),
  }),
  z.strictObject({
    operation: z.literal('update-account-channels'),
    ...scope,
    accountId: z.uuid(),
    channels: z.array(z.string().trim().min(1).max(80)).max(30),
  }),
  z.strictObject({
    operation: z.literal('connect-portfolio'),
    ...scope,
    path: z.string().trim().min(1).max(1024),
    ownership: z.enum(['personal', 'project']).default('personal'),
  }),
  z.strictObject({
    operation: z.enum([
      'disconnect',
      'check-account',
      'select-for-project',
      'remove-from-project',
    ]),
    ...scope,
    accountId: z.uuid(),
  }),
])
/**
 * A proposed schedule. Agents write it; it publishes nothing until a person
 * reviews it in Content Studio and confirms the whole batch once.
 */
export const publishingPlanSchema = z.strictObject({
  schemaVersion: z.literal(1),
  items: z
    .array(
      z.strictObject({
        contentId: contentIdSchema,
        destination: destinationId,
        /** The account as `destination:handle`, as a post's committed schedule names it. */
        account: z.string().max(240).optional(),
        /** Optional when the destination has exactly one connected account. */
        accountId: z.uuid().optional(),
        scheduledAt: z.iso.datetime({ offset: true }),
        timeZone: z.string().max(100).optional(),
        /** Attachments to send; defaults to the post's media the destination accepts. */
        media: z.array(mediaNameSchema).max(32).optional(),
        options: options.optional(),
      }),
    )
    .max(64),
})
export type PublishingPlan = z.output<typeof publishingPlanSchema>
export type PublicationSelection = z.output<typeof publicationSelection>
export type PublishingRequest = z.output<typeof publishingRequestSchema>
