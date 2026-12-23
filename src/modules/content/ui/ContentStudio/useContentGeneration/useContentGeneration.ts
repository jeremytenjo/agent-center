import type { ContentGenerationProps } from '../ContentGeneration'
import { useEffect, useState } from 'react'
import useSWR from 'swr'
import {
  generationFormats,
  generationInput,
  type GenerationInput,
} from '../../../../../schemas/contentGeneration.schema'
import type { AgentModelSettingsView } from '../../../../../schemas/agentModel.schema'
import type { GeneratedDraft } from '../../../core/content/generateContentDraft/saveContentGeneration/saveContentGeneration'
import type { Profile } from '../../../core/writing/writingProfiles/writingProfiles'
import type { listStrategies } from '../../../core/writing/writingStrategies/writingStrategies'
import { generationApi, writingApi } from '../studioApi'
import type { previewContentGeneration } from '../../../core/content/generateContentDraft/prepareContentGeneration/prepareContentGeneration'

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

type Preview = Awaited<ReturnType<typeof previewContentGeneration>>['preview']

const split = (text: string) => text.split(/[\s,]+/).filter(Boolean)

export function useContentGeneration(props: ContentGenerationProps) {
  const projectId = props.target.projectId
  const initial = props.target.sources
  const [sources, setSources] = useState({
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
  })
  const [format, setFormat] = useState('article')
  const [profile, setProfile] = useState('')
  const [strategy, setStrategy] = useState('')
  const [profileVersion, setProfileVersion] = useState('')
  const [strategyVersion, setStrategyVersion] = useState('')
  const [model, setModel] = useState('')
  const [instructions, setInstructions] = useState('')
  const [preview, setPreview] = useState<{ report: Preview; input: GenerationInput }>()
  const [authorized, setAuthorized] = useState(false)
  const [recap, setRecap] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState<unknown>()
  const [generated, setGenerated] = useState<GeneratedDraft>()
  const [saved, setSaved] = useState<string>()
  const [proposedTitle, setProposedTitle] = useState<string>()
  const [proposedBody, setProposedBody] = useState<string>()
  const [reviewed, setReviewed] = useState(false)
  const [revise, setRevise] = useState<string>()
  const profiles = useSWR<{ profiles: Profile[] }>(
    ['generation-profiles', projectId],
    () =>
      writingApi({
        projectId,
        body: { operation: 'profile.list', limit: 50, archived: true },
      }),
  )
  const strategies = useSWR<ReturnType<typeof listStrategies>>(
    ['generation-strategies', projectId],
    () =>
      writingApi({
        projectId,
        body: { operation: 'strategy.list', limit: 50, archived: true },
      }),
  )
  const models = useSWR<AgentModelSettingsView>(['generation-models', projectId], () =>
    generationApi({ body: { operation: 'models', projectId } }),
  )
  const pending = useSWR<{
    draft: GeneratedDraft
    edits?: { title: string; body: string }
  }>(
    props.target.draftId ? ['generation-draft', projectId, props.target.draftId] : null,
    () =>
      generationApi({
        body: { operation: 'generation.get', projectId, id: props.target.draftId },
      }),
  )
  const draft = generated ?? pending.data?.draft
  const revisionMode = !draft || Boolean(revise)
  const selectedProfile =
    profile ||
    profiles.data?.profiles.find((item) => item.isDefault && item.scope === 'personal')
      ?.id ||
    ''
  const matchingStrategies =
    strategies.data?.strategies.filter((item) => item.config.format === format) ?? []
  const formats = new Map<string, string>(generationFormats)
  strategies.data?.strategies.forEach((item) => {
    if (!formats.has(item.config.format))
      formats.set(item.config.format, item.config.format.replaceAll('-', ' '))
  })
  const selectedStrategy =
    strategy || (matchingStrategies.length === 1 ? matchingStrategies[0].id : '')
  const modelOptions =
    models.data?.models.filter(
      (item) =>
        item.enabled && (item.auth.type === 'api-key' || item.runtime === 'claude'),
    ) ?? []
  const recoveredEdits = !generated ? pending.data?.edits : undefined
  const title = proposedTitle ?? recoveredEdits?.title ?? draft?.title ?? ''
  const body = proposedBody ?? recoveredEdits?.body ?? draft?.body ?? ''
  const draftId = draft?.id
  useEffect(() => {
    if (!draftId || saved || (proposedTitle === undefined && proposedBody === undefined))
      return
    const timer = window.setTimeout(() => {
      void generationApi({
        body: { operation: 'generation.edits', projectId, id: draftId, title, body },
      }).catch(setError)
    }, 500)
    return () => window.clearTimeout(timer)
  }, [draftId, projectId, title, body, saved, proposedTitle, proposedBody])
  const clearAuthorization = () => {
    setPreview(undefined)
    setAuthorized(false)
  }
  const run = async (label: string, action: () => Promise<void>) => {
    setBusy(label)
    setError(undefined)
    try {
      await action()
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy('')
    }
  }
  const inspect = () =>
    run('Preparing evidence…', async () => {
      clearAuthorization()
      const input = generationInput.parse({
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
      const { preview: report } = await generationApi<{ preview: Preview }>({
        body: { operation: 'preview', projectId, input },
      })
      setPreview({ report, input })
    })
  const generate = () =>
    run('Generating draft…', async () => {
      if (!preview || !authorized) return
      const result = await generationApi<{ draft: GeneratedDraft; contentId?: string }>({
        body: {
          operation: 'generate',
          projectId,
          input: preview.input,
          authorizeModelUse: true,
          authorizedKey: preview.report.authorizationKey,
        },
      })
      setGenerated(result.draft)
      setSaved(result.contentId)
      setProposedTitle(undefined)
      setProposedBody(undefined)
      setReviewed(false)
      setRevise(undefined)
      setAuthorized(false)
    })
  const save = (applyToExisting: boolean) =>
    run('Saving draft…', async () => {
      if (!draft || !reviewed) return
      const result = await generationApi<{
        contentId: string
        category: GenerationInput['category']
      }>({
        body: {
          operation: 'save',
          projectId,
          id: draft.id,
          title,
          body,
          applyToExisting,
          confirmEditorialReview: true,
        },
      })
      props.onSaved({ projectId, id: result.contentId, category: result.category })
    })
  const createStrategy = () =>
    run('Creating strategy…', async () => {
      const config = presetGuidance[format]
      if (!config) return
      const result = await writingApi<{ strategy: { id: string } }>({
        projectId,
        body: {
          operation: 'strategy.create',
          input: {
            name: generationFormats.find(([id]) => id === format)?.[1] ?? format,
            format,
            ...config,
            destination: format.startsWith('x-')
              ? 'X'
              : format === 'linkedin-post'
                ? 'LinkedIn'
                : undefined,
          },
        },
      })
      await strategies.mutate()
      setStrategy(result.strategy.id)
    })
  return {
    projectId,
    initial,
    sources,
    setSources,
    format,
    setFormat,
    profile,
    setProfile,
    strategy,
    setStrategy,
    profileVersion,
    setProfileVersion,
    strategyVersion,
    setStrategyVersion,
    model,
    setModel,
    instructions,
    setInstructions,
    preview,
    setPreview,
    authorized,
    setAuthorized,
    recap,
    setRecap,
    busy,
    setBusy,
    error,
    setError,
    generated,
    setGenerated,
    saved,
    setSaved,
    proposedTitle,
    setProposedTitle,
    proposedBody,
    setProposedBody,
    reviewed,
    setReviewed,
    revise,
    setRevise,
    profiles,
    strategies,
    models,
    pending,
    draft,
    revisionMode,
    selectedProfile,
    matchingStrategies,
    formats,
    selectedStrategy,
    modelOptions,
    recoveredEdits,
    title,
    body,
    draftId,
    clearAuthorization,
    run,
    inspect,
    generate,
    save,
    createStrategy,
  }
}

export type ContentGenerationState = ReturnType<typeof useContentGeneration>
