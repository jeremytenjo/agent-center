import type { ContentGenerationProps } from '../../ContentGeneration'
import {
  generationFormats,
  generationInput,
} from '../../../../../../schemas/contentGeneration.schema'

export const presetGuidance: Record<string, { structure: string[]; length: string }> = {
  'x-post': {
    structure: ['One useful, specific observation.'],
    length: 'Aim for 280 characters.',
  },
  'x-thread': {
    structure: ['Opening observation', 'Development evidence', 'Practical takeaway'],
    length: 'Three to seven short posts.',
  },
  article: {
    structure: ['Problem', 'Evidence and decisions', 'Outcome and limitations'],
    length: 'Use the space needed to explain the technique.',
  },
  'development-update': {
    structure: ['Meaningful progress', 'Evidence', 'Open work'],
    length: 'A few concise paragraphs.',
  },
  'linkedin-post': {
    structure: ['Concrete development problem', 'Useful takeaway'],
    length: 'A short post with readable paragraphs.',
  },
  announcement: {
    structure: ['What changed', 'Who benefits', 'Availability supported by evidence'],
    length: 'A short, specific announcement.',
  },
  'feature-showcase': {
    structure: ['User problem', 'What the feature changes', 'Demonstration or evidence'],
    length: 'A concise walkthrough.',
  },
  'technical-discovery': {
    structure: ['Observation', 'How it was investigated', 'Implications'],
    length: 'Use enough detail to make the discovery useful.',
  },
  tutorial: {
    structure: [
      'Prerequisites',
      'Steps grounded in evidence',
      'Ways to verify the outcome',
    ],
    length: 'Use short, practical steps.',
  },
  'development-recap': {
    structure: ['Themes', 'Notable outcomes', 'Unresolved work'],
    length: 'Group related work without listing routine activity.',
  },
}

const split = (text: string) => text.split(/[\s,]+/).filter(Boolean)

type GenerationTarget = ContentGenerationProps['target']
type GenerationSources = ReturnType<typeof initialSources>

export function initialSources(initial: GenerationTarget['sources']) {
  return {
    contexts: initial.contextIds?.join(', ') ?? '',
    records: initial.recordIds?.join(', ') ?? '',
    features: initial.featureIds?.join(', ') ?? '',
    revisions: initial.revisions?.join(', ') ?? '',
    conversation: initial.conversationId ?? '',
    existing: initial.contentId ?? '',
    review: initial.mergeReview ?? '',
    topic: initial.topic ?? '',
    from: initial.range?.from ?? '',
    to: initial.range?.to ?? '',
    release: initial.release?.identifier ?? '',
    releaseUrl: initial.release?.releaseEvidence ?? '',
    deploymentUrl: initial.release?.deploymentEvidence ?? '',
  }
}

/** The generation request from the form, validated against the schema. */
export function buildGenerationInput(props: {
  initial: GenerationTarget['sources']
  sources: GenerationSources
  format: string
  recap: boolean
  selectedProfile: string
  selectedStrategy: string
  profileVersion: string
  strategyVersion: string
  model: string
  instructions: string
  revise?: string
  body: string
}) {
  const {
    initial,
    sources,
    format,
    recap,
    selectedProfile,
    selectedStrategy,
    profileVersion,
    strategyVersion,
    model,
    instructions,
    revise,
    body,
  } = props
  return generationInput.parse({
    category: 'posts',
    sources: {
      opportunityIds: initial.opportunityIds,
      contextIds: split(sources.contexts),
      recordIds: split(sources.records),
      featureIds: split(sources.features),
      revisions: split(sources.revisions),
      conversationId: sources.conversation.trim() || undefined,
      contentId: sources.existing.trim() || undefined,
      mergeReviews: split(sources.review),
      recap: format === 'development-recap' && recap,
      topic: sources.topic.trim() || undefined,
      range:
        sources.from || sources.to
          ? { from: sources.from.trim(), to: sources.to.trim() }
          : undefined,
      release:
        sources.release || sources.releaseUrl || sources.deploymentUrl
          ? {
              identifier: sources.release.trim() || undefined,
              releaseEvidence: sources.releaseUrl.trim() || undefined,
              deploymentEvidence: sources.deploymentUrl.trim() || undefined,
            }
          : undefined,
    },
    writing: {
      profileId: selectedProfile,
      strategyId: selectedStrategy,
      format,
      profileVersion: profileVersion ? Number(profileVersion) : undefined,
      strategyVersion: strategyVersion ? Number(strategyVersion) : undefined,
    },
    modelId: model,
    instructions,
    revise,
    revisionText: revise ? body.slice(0, 16000) : undefined,
  })
}

/** A strategy built from the format's preset guidance, or nothing without one. */
export function presetStrategyInput(format: string) {
  const config = presetGuidance[format]
  if (!config) return null
  return {
    name: generationFormats.find(([id]) => id === format)?.[1] ?? format,
    format,
    ...config,
    destination: format.startsWith('x-')
      ? 'X'
      : format === 'linkedin-post'
        ? 'LinkedIn'
        : undefined,
  }
}
