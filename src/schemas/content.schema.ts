import { z } from 'zod'
import { featureIdSchema } from './ids'
import { knowledgeContextId } from './knowledge.schema'

export const contentCategorySchema = z.enum(['posts'])
export const editorialStatusSchema = z.enum([
  'draft',
  'in-review',
  'approved',
  'scheduled',
  'published',
  'archived',
])
export const contentIdSchema = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/)
export const mediaNameSchema = z
  .string()
  .max(160)
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9._ -]*$/)
  .refine(
    (name) =>
      !/[. ]$/.test(name) && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name),
  )
const name = z.string().trim().min(1).max(240)
const timestamp = z.iso.datetime({ offset: true })
const references = z.array(name).max(64).default([])
const revision = z.string().regex(/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/)
const link = z.url({ protocol: /^https?$/ })

export const contentFieldsSchema = z
  .object({
    title: name,
    type: z
      .string()
      .regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/)
      .max(100),
    status: editorialStatusSchema.default('draft'),
    tags: references,
    description: z.string().max(2000).optional(),
    audience: references,
    destinations: references,
    contexts: z.array(knowledgeContextId).max(64).default([]),
    knowledgeRecords: z
      .array(z.string().regex(/^[a-f0-9]{64}$/))
      .max(64)
      .default([]),
    conversations: z
      .array(z.object({ id: name, featureId: featureIdSchema.optional() }))
      .max(64)
      .default([]),
    revisions: z.array(revision).max(64).default([]),
    features: z.array(featureIdSchema).max(64).default([]),
    relatedPosts: z.array(contentIdSchema).max(64).default([]),
    media: z
      .array(
        z.object({
          path: mediaNameSchema,
          alt: z.string().max(500).optional(),
        }),
      )
      .max(128)
      .default([]),
    publications: z
      .array(
        z
          .object({
            destination: name,
            id: z.uuid().optional(),
            accountId: z.uuid().optional(),
            fingerprint: z
              .string()
              .regex(/^[a-f0-9]{64}$/)
              .optional(),
            payloadFingerprint: z
              .string()
              .regex(/^[a-f0-9]{64}$/)
              .optional(),
            verification: z
              .enum(['user-confirmed', 'provider-confirmed', 'verified'])
              .optional(),
            parts: z
              .array(z.object({ externalId: name.optional(), url: link.optional() }))
              .max(25)
              .optional(),
            status: z.enum(['draft', 'scheduled', 'published', 'withdrawn']),
            scheduledAt: timestamp.optional(),
            publishedAt: timestamp.optional(),
            url: link.optional(),
            externalId: name.optional(),
          })
          .refine(
            (item) =>
              item.status !== 'published' ||
              Boolean(item.publishedAt && (item.url || item.externalId)),
            'Published destinations require a publication timestamp and a URL or external ID.',
          ),
      )
      .max(32)
      .default([]),
    /**
     * Sends planned for this post, committed with it so every Mac sees them.
     * `account` names the account as `destination:handle` (`x:@SocialSeedHQ`),
     * never a local id. The Mac chosen to publish the project schedules each
     * one and removes it once the publication is recorded.
     */
    schedule: z
      .array(
        z.strictObject({
          destination: name,
          account: z.string().trim().min(3).max(240).optional(),
          scheduledAt: timestamp,
          timeZone: z.string().max(100).optional(),
          media: z.array(mediaNameSchema).max(32).optional(),
        }),
      )
      .max(32)
      .default([]),
    generation: z
      .strictObject({
        id: z.uuid(),
        opportunities: z
          .array(z.string().regex(/^[a-f0-9]{64}$/))
          .max(8)
          .default([]),
      })
      .optional(),
    writingProfile: name.optional(),
    writingProfileVersion: name.optional(),
    contentStrategy: name.optional(),
    contentStrategyVersion: name.optional(),
  })
  .strict()

export const contentMetadataSchema = contentFieldsSchema
  .extend({
    id: contentIdSchema,
    schemaVersion: z.literal(1),
    createdAt: timestamp,
    updatedAt: timestamp,
  })
  .superRefine((metadata, context) => {
    if (Date.parse(metadata.updatedAt) < Date.parse(metadata.createdAt))
      context.addIssue({
        code: 'custom',
        path: ['updatedAt'],
        message: 'Must be at or after createdAt.',
      })
    // `status: published` needs no destination record: a person may confirm a
    // post they published outside Agent Center.
    if (
      new Set(metadata.publications.map((item) => item.id ?? item.destination)).size !==
      metadata.publications.length
    )
      context.addIssue({
        code: 'custom',
        path: ['publications'],
        message: 'Publication identities must be unique.',
      })
    if (
      new Set(metadata.media.map((item) => item.path.toLowerCase())).size !==
      metadata.media.length
    )
      context.addIssue({
        code: 'custom',
        path: ['media'],
        message: 'Use one record per media file.',
      })
  })

/** Release and deployment links a generation request can cite as evidence. */
export const releaseEvidenceSchema = z.strictObject({
  identifier: name.optional(),
  releaseEvidence: link.optional(),
  deploymentEvidence: link.optional(),
})

export type ContentCategory = z.infer<typeof contentCategorySchema>
export type ContentMetadata = z.infer<typeof contentMetadataSchema>
export type ContentDiagnostic = {
  path: string
  message: string
  severity: 'error' | 'warning'
}
