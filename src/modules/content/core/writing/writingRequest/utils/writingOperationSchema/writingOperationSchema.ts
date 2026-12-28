import { z } from 'zod'
import {
  writingContextInput,
  writingExampleInput,
  writingFeedbackInput,
  writingId,
  writingPortable,
  writingPreferenceInput,
  writingProfileInput,
  writingScope,
  writingStrategyInput,
  writingTextLimit,
  writingVersion,
} from '../../../../../../../schemas/writing.schema'

const page = {
  limit: z.number().int().min(1).max(50).default(20),
  offset: z.number().int().min(0).max(1_000_000).default(0),
}
const archived = z.boolean().default(false)
const version = writingVersion.optional()
const expectedVersion = writingVersion.optional()
const confirm = z.literal(true)
const id = writingId
const profileId = writingId

export const writingOperationSchema = z.discriminatedUnion('operation', [
  z.strictObject({
    operation: z.literal('profile.create'),
    scope: writingScope,
    input: writingProfileInput,
  }),
  z.strictObject({ operation: z.literal('profile.list'), archived, ...page }),
  z.strictObject({ operation: z.literal('profile.get'), id, version }),
  z.strictObject({
    operation: z.literal('profile.update'),
    id,
    expectedVersion,
    input: writingProfileInput,
  }),
  z.strictObject({ operation: z.literal('profile.default'), id }),
  z.strictObject({ operation: z.enum(['profile.archive', 'profile.restore']), id }),
  z.strictObject({ operation: z.literal('profile.delete'), id, confirm }),
  z.strictObject({ operation: z.literal('profile.versions'), id, ...page }),
  z.strictObject({
    operation: z.literal('profile.derive'),
    id,
    version: writingVersion,
    expectedVersion,
  }),
  z.strictObject({
    operation: z.literal('profile.export'),
    id,
    version,
    exampleIds: z.array(id).max(24).default([]),
  }),
  z.strictObject({ operation: z.literal('profile.import'), input: writingPortable }),
  z.strictObject({ operation: z.literal('example.list'), profileId, version, ...page }),
  z.strictObject({ operation: z.literal('example.get'), profileId, id, version }),
  z.strictObject({
    operation: z.literal('example.create'),
    profileId,
    input: writingExampleInput,
  }),
  z.strictObject({
    operation: z.literal('example.update'),
    profileId,
    id,
    expectedVersion,
    input: writingExampleInput,
  }),
  z.strictObject({ operation: z.literal('example.delete'), profileId, id, confirm }),
  z.strictObject({
    operation: z.literal('preference.list'),
    archived,
    profileId: profileId.optional(),
    ...page,
  }),
  z.strictObject({ operation: z.literal('preference.get'), id }),
  z.strictObject({
    operation: z.literal('preference.create'),
    scope: writingScope,
    input: writingPreferenceInput,
  }),
  z.strictObject({
    operation: z.literal('preference.update'),
    id,
    input: writingPreferenceInput,
  }),
  z.strictObject({ operation: z.enum(['preference.archive', 'preference.restore']), id }),
  z.strictObject({
    operation: z.literal('preference.assign'),
    profileId,
    id,
    assigned: z.boolean(),
  }),
  z.strictObject({ operation: z.literal('strategy.list'), archived, ...page }),
  z.strictObject({ operation: z.literal('strategy.get'), id, version }),
  z.strictObject({ operation: z.literal('strategy.versions'), id, ...page }),
  z.strictObject({
    operation: z.literal('strategy.create'),
    input: writingStrategyInput,
  }),
  z.strictObject({
    operation: z.literal('strategy.update'),
    id,
    input: writingStrategyInput,
  }),
  z.strictObject({ operation: z.enum(['strategy.archive', 'strategy.restore']), id }),
  z.strictObject({
    operation: z.literal('feedback.list'),
    contentId: id.optional(),
    ...page,
  }),
  z.strictObject({ operation: z.literal('feedback.get'), id }),
  z.strictObject({
    operation: z.literal('feedback.record'),
    input: writingFeedbackInput,
  }),
  z.strictObject({ operation: z.literal('feedback.delete'), id, confirm }),
  z.strictObject({
    operation: z.literal('suggestion.review'),
    feedbackId: id,
    id,
    decision: z.enum(['approved', 'rejected']),
    confirm,
  }),
  z.strictObject({ operation: z.literal('context.resolve'), input: writingContextInput }),
  z.strictObject({ operation: z.literal('brand.inspect') }),
  z.strictObject({ operation: z.literal('style.get') }),
  z.strictObject({
    operation: z.literal('style.save'),
    scope: z.enum(['global', 'project']),
    prompt: z.string().max(writingTextLimit),
    override: z.boolean().optional(),
  }),
  z.strictObject({ operation: z.literal('videoStyle.get') }),
  z.strictObject({
    operation: z.literal('videoStyle.save'),
    scope: z.enum(['global', 'project']),
    prompt: z.string().max(writingTextLimit),
    override: z.boolean().optional(),
  }),
])
export type WritingOperation = z.output<typeof writingOperationSchema>
