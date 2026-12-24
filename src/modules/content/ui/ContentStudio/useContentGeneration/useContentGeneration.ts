import type { ContentGenerationProps } from '../ContentGeneration'
import { useEffect, useState } from 'react'
import useSWR from 'swr'
import {
  generationFormats,
  type GenerationInput,
} from '../../../../../schemas/contentGeneration.schema'
import type { AgentModelSettingsView } from '../../../../../schemas/agentModel.schema'
import type { GeneratedDraft } from '../../../core/content/generateContentDraft/saveContentGeneration/saveContentGeneration'
import type { Profile } from '../../../core/writing/writingProfiles/writingProfiles'
import type { listStrategies } from '../../../core/writing/writingStrategies/writingStrategies'
import { generationApi, writingApi } from '../studioApi'
import {
  buildGenerationInput,
  initialSources,
  presetStrategyInput,
} from '../utils/generationRequest/generationRequest'
import type { previewContentGeneration } from '../../../core/content/generateContentDraft/prepareContentGeneration/prepareContentGeneration'

type Preview = Awaited<ReturnType<typeof previewContentGeneration>>['preview']

function useGenerationResources(props: { projectId: string; draftId?: string }) {
  const { projectId } = props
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
  }>(props.draftId ? ['generation-draft', projectId, props.draftId] : null, () =>
    generationApi({
      body: { operation: 'generation.get', projectId, id: props.draftId },
    }),
  )
  return { profiles, strategies, models, pending }
}

/** Saves edits to the generated draft half a second after they stop. */
function useDraftEditsAutosave(props: {
  projectId: string
  draftId?: string
  title: string
  body: string
  saved?: string
  edited: boolean
  onError: (error: unknown) => void
}) {
  const { projectId, draftId, title, body, saved, edited, onError } = props
  useEffect(() => {
    if (!draftId || saved || !edited) return
    const timer = window.setTimeout(() => {
      void generationApi({
        body: { operation: 'generation.edits', projectId, id: draftId, title, body },
      }).catch(onError)
    }, 500)
    return () => window.clearTimeout(timer)
  }, [draftId, projectId, title, body, saved, edited, onError])
}

/** The generation form's choices and the draft's review state. */
function useGenerationForm() {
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
  const clearAuthorization = () => {
    setPreview(undefined)
    setAuthorized(false)
  }
  /** Shows a new draft from scratch: no edits, review or revision carried over. */
  const acceptGenerated = (result: { draft: GeneratedDraft; contentId?: string }) => {
    setGenerated(result.draft)
    setSaved(result.contentId)
    setProposedTitle(undefined)
    setProposedBody(undefined)
    setReviewed(false)
    setRevise(undefined)
    setAuthorized(false)
  }
  return {
    clearAuthorization,
    acceptGenerated,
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
  }
}

type GenerationResources = ReturnType<typeof useGenerationResources>

/** The profile, strategy, formats and models the form offers or falls back to. */
function generationChoices(props: {
  profile: string
  strategy: string
  format: string
  profiles: GenerationResources['profiles']
  strategies: GenerationResources['strategies']
  models: GenerationResources['models']
}) {
  const { profile, strategy, format, profiles, strategies, models } = props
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
  return { selectedProfile, matchingStrategies, formats, selectedStrategy, modelOptions }
}

export function useContentGeneration(props: ContentGenerationProps) {
  const projectId = props.target.projectId
  const initial = props.target.sources
  const [sources, setSources] = useState(() => initialSources(initial))
  const form = useGenerationForm()
  const {
    clearAuthorization,
    acceptGenerated,
    format,
    profile,
    strategy,
    setStrategy,
    preview,
    setPreview,
    authorized,
    setBusy,
    setError,
    generated,
    saved,
    proposedTitle,
    proposedBody,
    reviewed,
    revise,
  } = form
  const { profiles, strategies, models, pending } = useGenerationResources({
    projectId,
    draftId: props.target.draftId,
  })
  const draft = generated ?? pending.data?.draft
  const revisionMode = !draft || Boolean(revise)
  const { selectedProfile, matchingStrategies, formats, selectedStrategy, modelOptions } =
    generationChoices({ profile, strategy, format, profiles, strategies, models })
  const recoveredEdits = !generated ? pending.data?.edits : undefined
  const title = proposedTitle ?? recoveredEdits?.title ?? draft?.title ?? ''
  const body = proposedBody ?? recoveredEdits?.body ?? draft?.body ?? ''
  const draftId = draft?.id
  useDraftEditsAutosave({
    projectId,
    draftId,
    title,
    body,
    saved,
    edited: proposedTitle !== undefined || proposedBody !== undefined,
    onError: setError,
  })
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
      const input = buildGenerationInput({
        ...form,
        initial,
        sources,
        selectedProfile,
        selectedStrategy,
        body,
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
      acceptGenerated({ draft: result.draft, contentId: result.contentId })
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
      const input = presetStrategyInput(format)
      if (!input) return
      const result = await writingApi<{ strategy: { id: string } }>({
        projectId,
        body: { operation: 'strategy.create', input },
      })
      await strategies.mutate()
      setStrategy(result.strategy.id)
    })
  return {
    ...form,
    projectId,
    initial,
    sources,
    setSources,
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
    run,
    inspect,
    generate,
    save,
    createStrategy,
  }
}

export type ContentGenerationState = ReturnType<typeof useContentGeneration>
