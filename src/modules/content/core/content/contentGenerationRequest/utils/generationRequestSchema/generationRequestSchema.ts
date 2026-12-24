import { z } from 'zod'
import {
  contentIdSchema,
  contentFieldsSchema,
} from '../../../../../../../schemas/content.schema'
import {
  generationDigest,
  generationInput,
  opportunityStatus,
} from '../../../../../../../schemas/contentGeneration.schema'
import { featureIdSchema } from '../../../../../../../schemas/ids'
import { recoveryRequest } from '../../../contentDraftRecovery/contentDraftRecovery'

export const generationRequestSchema = z.discriminatedUnion('operation', [
  z.strictObject({
    operation: z.literal('opportunities'),
    all: z.boolean().default(false),
    featureId: featureIdSchema.optional(),
    conversationId: z.string().max(240).optional(),
    since: z.iso.datetime().optional(),
    until: z.iso.datetime().optional(),
    format: contentFieldsSchema.shape.type.optional(),
    status: opportunityStatus.optional(),
    offset: z.number().int().min(0).max(10000).default(0),
  }),
  z.strictObject({
    operation: z.literal('conversations'),
    offset: z.number().int().min(0).max(10000).default(0),
  }),
  z.strictObject({
    operation: z.literal('conversation.brief'),
    conversationId: z.string().trim().min(1).max(240),
    featureId: featureIdSchema.optional(),
  }),
  z.strictObject({
    operation: z.literal('opportunity.status'),
    id: generationDigest,
    status: opportunityStatus.exclude(['converted']),
  }),
  z.strictObject({ operation: z.literal('opportunity.related'), id: generationDigest }),
  z.strictObject({ operation: z.literal('opportunity.evidence'), id: generationDigest }),
  z.strictObject({ operation: z.literal('preview'), input: generationInput }),
  z.strictObject({
    operation: z.literal('generate'),
    input: generationInput,
    authorizedKey: generationDigest,
    authorizeModelUse: z.literal(true),
  }),
  z.strictObject({
    operation: z.literal('save'),
    id: z.uuid(),
    title: z.string().trim().min(1).max(240),
    body: z.string().max(512 * 1024),
    confirmEditorialReview: z.literal(true),
    applyToExisting: z.boolean().default(false),
  }),
  z.strictObject({ operation: z.literal('generation.get'), id: z.uuid() }),
  z.strictObject({ operation: z.literal('generation.pending') }),
  z.strictObject({ operation: z.literal('recovery.list') }),
  z.strictObject({
    operation: z.literal('generation.review'),
    id: z.uuid(),
    modelId: z.string().min(1).max(160),
    task: z.enum(['claims', 'stylistic-feedback']),
    authorizeModelUse: z.literal(true),
    contentId: contentIdSchema.optional(),
    expected: generationDigest.optional(),
  }),
  z.strictObject({
    operation: z.literal('generation.edits'),
    id: z.uuid(),
    title: z.string().max(240),
    body: z.string().max(512 * 1024),
  }),
  z.strictObject({ operation: z.literal('generation.discard'), id: z.uuid() }),
  z.strictObject({ operation: z.literal('models') }),
  recoveryRequest,
])

export type GenerationRequest = z.output<typeof generationRequestSchema>
