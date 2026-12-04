import { z } from 'zod'
import { contentIdSchema, contentFieldsSchema } from './content.schema'

export const writingId = contentIdSchema
export const writingVersion = z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
export const writingName = z.string().trim().min(1).max(240)
const guidance = z.string().trim().min(1).max(1200)
const description = z.string().max(2000)
const labels = z.array(writingName).max(24)
const format = contentFieldsSchema.shape.type
export const writingTextLimit = 64 * 1024
export const writingText = z
  .string()
  .min(1)
  .max(writingTextLimit)
  .refine(
    (text) =>
      text.trim().length > 0 &&
      !text.includes('\0') &&
      new TextEncoder().encode(text).length <= writingTextLimit,
    'Use nonempty UTF-8 writing text of at most 64 KiB.',
  )
const timestamp = z.iso.datetime({ offset: true })
export const writingScope = z.enum(['personal', 'project-brand'])
export const writingQualities = labels
const dimensions = z.enum([
  'directness',
  'formality',
  'conciseness',
  'technicalSpecificity',
  'personalPerspective',
  'storytelling',
  'firstPerson',
  'sentenceLength',
  'paragraphLength',
  'punctuation',
  'humour',
  'emotionalTone',
  'promotionalLanguage',
  'examples',
  'technicalTerminology',
  'callsToAction',
  'vocabulary',
  'sentenceStructure',
  'paragraphStructure',
  'formatting',
  'technicalDepth',
  'tone',
  'structure',
  'length',
  'discoverability',
  'media',
])
export const writingPosition = z.strictObject({ dimension: dimensions, choice: format })
export const writingRule = z.strictObject({
  instruction: guidance,
  position: writingPosition.extend({ stance: z.enum(['require', 'avoid']) }).optional(),
})
export const writingInstructions = z.strictObject({
  voice: z.partialRecord(dimensions, guidance).default({}),
  audience: labels.default([]),
  preferredExpressions: labels.default([]),
  discouragedExpressions: labels.default([]),
  restrictions: z.array(writingRule).max(32).default([]),
})
export const writingProfileInput = z.strictObject({
  name: writingName,
  description: description.default(''),
  instructions: writingInstructions.default(() => writingInstructions.parse({})),
  useBrandGuidelines: z.boolean().default(false),
})
export const writingExampleInput = z.strictObject({
  title: writingName,
  text: writingText,
  format,
  platform: writingName.optional(),
  originalAuthor: writingName.optional(),
  sourceUrl: z
    .url({ protocol: /^https?$/, normalize: false })
    .max(2000)
    .refine((url) => {
      if (!URL.canParse(url)) return false
      const parsed = new URL(url)
      return (
        !parsed.username &&
        !parsed.password &&
        ![...parsed.searchParams.keys()].some((key) =>
          /^(?:access_token|auth_token|api[_-]?key|password|x-amz-signature|x-goog-signature)$/i.test(
            key,
          ),
        )
      )
    }, 'Source URLs must not contain credentials.')
    .optional(),
  classification: z.enum(['user-authored', 'external-inspiration']),
  audience: labels.default([]),
  tags: labels.default([]),
  notes: description.default(''),
  likes: writingQualities.default([]),
  dislikes: writingQualities.default([]),
  allowedProjectIds: z.array(writingId).max(64).optional(),
})
export const editorialIntent = z.enum(['flexible', 'mandatory'])
export const writingPreferenceInput = z.strictObject({
  rule: writingRule,
  intent: editorialIntent,
  formats: z.array(format).max(24).default([]),
  enabled: z.boolean().default(true),
})
export const writingStrategyInput = z.strictObject({
  name: writingName,
  description: description.default(''),
  format,
  destination: writingName.optional(),
  audience: labels.default([]),
  objective: guidance.optional(),
  structure: z.array(guidance).max(12).default([]),
  opening: guidance.optional(),
  length: guidance.optional(),
  formatting: guidance.optional(),
  technicalDepth: guidance.optional(),
  media: guidance.optional(),
  discoverability: guidance.optional(),
  callsToAction: guidance.optional(),
  qualityCriteria: labels.default([]),
  recommendations: z.array(writingPosition).max(32).default([]),
})
export const writingFeedbackInput = z.strictObject({
  contentId: contentIdSchema,
  profileId: writingId,
  profileVersion: writingVersion,
  strategyId: writingId,
  strategyVersion: writingVersion,
  model: writingName.optional(),
  executionReference: writingName.optional(),
  generated: z
    .strictObject({ reference: writingName })
    .or(z.strictObject({ text: writingText })),
  edited: z
    .strictObject({ reference: writingName })
    .or(z.strictObject({ text: writingText })),
  kind: z.enum(['stylistic', 'factual', 'requirements', 'platform', 'mixed', 'other']),
  feedback: description,
  suggestions: z.array(writingPreferenceInput).max(16).default([]),
})
export const writingPortable = z.strictObject({
  schemaVersion: z.literal(1),
  profile: writingProfileInput.omit({ useBrandGuidelines: true }).extend({
    id: writingId,
    scope: writingScope,
  }),
  preferences: z.array(writingPreferenceInput).max(64),
  examples: z
    .array(
      writingExampleInput.extend({
        id: writingId,
        createdAt: timestamp,
        updatedAt: timestamp,
      }),
    )
    .max(24),
})
export const writingContextInput = z.strictObject({
  profileId: writingId,
  profileVersion: writingVersion.optional(),
  strategyId: writingId,
  strategyVersion: writingVersion.optional(),
  format,
  audience: labels.default([]),
  qualities: writingQualities.default([]),
  maxExamples: z.number().int().min(0).max(20).default(5),
  maxReferenceBytes: z.number().int().min(0).max(writingTextLimit).default(12000),
})

export type WritingRule = z.output<typeof writingRule>
export type WritingProfileInput = z.output<typeof writingProfileInput>
export type WritingInstructions = z.output<typeof writingInstructions>
export type WritingExampleInput = z.output<typeof writingExampleInput>
export type WritingExampleMetadata = Omit<WritingExampleInput, 'text'>
export type WritingPreferenceInput = z.output<typeof writingPreferenceInput>
export type WritingStrategyInput = z.output<typeof writingStrategyInput>
export type WritingFeedbackInput = z.output<typeof writingFeedbackInput>
export type WritingContextInput = z.output<typeof writingContextInput>
export type WritingPortable = z.output<typeof writingPortable>
export type WritingScope = z.output<typeof writingScope>
