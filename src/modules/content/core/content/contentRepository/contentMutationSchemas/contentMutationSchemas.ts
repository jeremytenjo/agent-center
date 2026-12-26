import {
  contentFieldsSchema,
  contentCategorySchema,
  editorialStatusSchema,
  mediaNameSchema,
  contentIdSchema,
} from '../../../../../../schemas/content.schema'
import { featureIdSchema } from '../../../../../../schemas/ids'
import { markdownLimit } from '../utils/contentMarkdown'
import { z } from 'zod'

export const editToken = z.string().regex(/^[a-f0-9]{64}$/)

export const entryNameSchema = z
  .string()
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,179}$/)
  .and(mediaNameSchema)

export const existing = { id: contentIdSchema, expected: editToken }

export const contentEditFieldsSchema = contentFieldsSchema
  .extend({
    status: contentFieldsSchema.shape.status.unwrap(),
    tags: contentFieldsSchema.shape.tags.unwrap(),
    audience: contentFieldsSchema.shape.audience.unwrap(),
    destinations: contentFieldsSchema.shape.destinations.unwrap(),
    contexts: contentFieldsSchema.shape.contexts.unwrap(),
    knowledgeRecords: contentFieldsSchema.shape.knowledgeRecords.unwrap(),
    conversations: contentFieldsSchema.shape.conversations.unwrap(),
    revisions: contentFieldsSchema.shape.revisions.unwrap(),
    features: contentFieldsSchema.shape.features.unwrap(),
    relatedPosts: contentFieldsSchema.shape.relatedPosts.unwrap(),
    media: contentFieldsSchema.shape.media.unwrap(),
    publications: contentFieldsSchema.shape.publications.unwrap(),
    description: contentFieldsSchema.shape.description.nullable(),
    shortVersion: contentFieldsSchema.shape.shortVersion.nullable(),
    writingProfile: contentFieldsSchema.shape.writingProfile.nullable(),
    writingProfileVersion: contentFieldsSchema.shape.writingProfileVersion.nullable(),
    contentStrategy: contentFieldsSchema.shape.contentStrategy.nullable(),
    contentStrategyVersion: contentFieldsSchema.shape.contentStrategyVersion.nullable(),
  })
  .partial()

export const contentMutationSchema = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('create'),
    category: contentCategorySchema,
    featureId: featureIdSchema.optional(),
    fields: contentFieldsSchema,
    body: z.string().max(markdownLimit).default(''),
    slug: entryNameSchema.optional(),
  }),
  z.strictObject({
    action: z.literal('update'),
    ...existing,
    fields: contentEditFieldsSchema.optional(),
    body: z.string().max(markdownLimit).optional(),
  }),
  z.strictObject({ action: z.literal('rename'), ...existing, slug: entryNameSchema }),
  z.strictObject({ action: z.literal('archive'), ...existing }),
  z.strictObject({
    action: z.literal('restore'),
    ...existing,
    status: editorialStatusSchema.exclude(['archived']).default('draft'),
  }),
  z.strictObject({
    action: z.literal('reassociate'),
    ...existing,
    featureId: featureIdSchema.nullable(),
  }),
  z.strictObject({ action: z.literal('remove'), ...existing, confirm: z.literal(true) }),
  z.strictObject({ action: z.literal('attach'), ...existing, name: mediaNameSchema }),
  z.strictObject({
    action: z.literal('rename-media'),
    ...existing,
    name: mediaNameSchema,
    to: mediaNameSchema,
  }),
  z.strictObject({
    action: z.literal('remove-media'),
    ...existing,
    name: mediaNameSchema,
    confirm: z.literal(true),
  }),
])
