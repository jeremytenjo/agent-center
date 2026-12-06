import { useEffect, useState } from 'react'
import useSWR from 'swr'
import { Button } from '../../../../components/ui/button'
import { Badge } from '../../../../components/ui/badge'
import { Checkbox } from '../../../../components/ui/checkbox'
import { FieldGroup } from '../../../../components/ui/field'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../../../components/ui/dialog'
import {
  generationFormats,
  generationInput,
  type GenerationInput,
} from '../../../../schemas/contentGeneration.schema'
import type { AgentModelSettingsView } from '../../../../schemas/agentModel.schema'
import type {
  GeneratedDraft,
  previewContentGeneration,
} from '../../core/content/generateContentDraft/generateContentDraft'
import type { Profile } from '../../core/writing/writingProfiles/writingProfiles'
import type { listStrategies } from '../../core/writing/writingStrategies/writingStrategies'
import { generationApi, writingApi } from './studioApi'
import { ModelReviewAction } from './ModelReviewAction'
import { StudioError, StudioSection, StudioSelect, StudioText } from './StudioControls'

export type GenerationTarget = {
  projectId: string
  sources: Partial<GenerationInput['sources']>
  category?: GenerationInput['category']
  draftId?: string
}
type Preview = Awaited<ReturnType<typeof previewContentGeneration>>['preview']

export function GenerationValidation(props: { draft: GeneratedDraft }) {
  const flagged = props.draft.validation.claims.filter(
    (claim) => claim.status === 'unsupported' || claim.status === 'contradictory',
  ).length
  return (
    <div className='flex flex-col gap-2'>
      {flagged > 0 && (
        <StudioError
          error={
            flagged +
            (flagged === 1
              ? ' claim in the original draft needs correction.'
              : ' claims in the original draft need correction.')
          }
        />
      )}
      <StudioSection title='Claim review'>
        {props.draft.validation.claims.map((claim, index) => (
          <div key={index} className='flex flex-col gap-1 border-b pb-2'>
            <div>
              <Badge variant='outline'>{claim.status.replace('-', ' ')}</Badge>
            </div>
            <p className='whitespace-pre-wrap break-words'>{claim.text}</p>
            <p className='text-xs text-muted-foreground'>{claim.reason}</p>
            {(
              claim.citations ??
              claim.sources.map((source) => ({ source, quote: undefined }))
            ).map((citation, citationIndex) => (
              <p
                key={citationIndex}
                className='break-words text-xs text-muted-foreground'
              >
                {citation.source}
                {citation.quote ? ' · “' + citation.quote + '”' : ''}
              </p>
            ))}
          </div>
        ))}
      </StudioSection>
    </div>
  )
}

const split = (text: string) => text.split(/[\s,]+/).filter(Boolean)
const presetGuidance: Record<string, { structure: string[]; length: string }> = {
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
  'release-note': {
    structure: ['Customer-facing improvements', 'Relevant limitations or availability'],
    length: 'Use short entries grouped by impact.',
  },
}

export function ContentGeneration(props: {
  target: GenerationTarget
  onClose: () => void
  onSaved: (result: {
    projectId: string
    id: string
    category: GenerationInput['category']
  }) => void
}) {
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
  const [format, setFormat] = useState(
    props.target.category === 'changelog' ? 'release-note' : 'article',
  )
  const [category, setCategory] = useState<GenerationInput['category']>(
    props.target.category ?? 'posts',
  )
  const [profile, setProfile] = useState('')
  const [strategy, setStrategy] = useState('')
  const [profileVersion, setProfileVersion] = useState('')
  const [strategyVersion, setStrategyVersion] = useState('')
  const [model, setModel] = useState('')
  const [instructions, setInstructions] = useState('')
  const [preview, setPreview] = useState<{ report: Preview; input: GenerationInput }>()
  const [authorized, setAuthorized] = useState(false)
  const [automatic, setAutomatic] = useState(false)
  const [consolidate, setConsolidate] = useState(false)
  const [recap, setRecap] = useState(false)
  const [policyMessage, setPolicyMessage] = useState('')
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
    setAutomatic(false)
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
        category: format === 'release-note' ? 'changelog' : category,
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
  const option = { value: 'none', label: 'Select…' }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) props.onClose()
      }}
    >
      <DialogContent className='max-h-[85vh] overflow-y-auto sm:max-w-3xl'>
        <DialogHeader>
          <DialogTitle>
            {revisionMode ? 'Generate content' : 'Review generated draft'}
          </DialogTitle>
          <DialogDescription>
            Drafts require editorial review. Saved content is visible to anyone with
            repository access.
          </DialogDescription>
        </DialogHeader>
        <StudioError
          error={
            error ?? pending.error ?? profiles.error ?? strategies.error ?? models.error
          }
        />
        {revisionMode && (
          <fieldset disabled={Boolean(busy)} className='flex min-w-0 flex-col gap-3'>
            <StudioSection title='Development sources'>
              {initial.opportunityIds?.length ? (
                <p>{initial.opportunityIds.length} selected opportunities</p>
              ) : null}
              <FieldGroup className='grid grid-cols-2 gap-2'>
                {(
                  [
                    ['topic', 'Topic'],
                    ['contexts', 'Context IDs'],
                    ['records', 'Knowledge record IDs'],
                    ['features', 'Feature IDs'],
                    ['conversation', 'Conversation ID'],
                    ['existing', 'Existing content ID'],
                    ['revisions', 'Git revisions'],
                    ['review', 'Merge review IDs'],
                    ['from', 'Range start revision'],
                    ['to', 'Range end revision'],
                    ['release', 'Release identifier'],
                    ['releaseUrl', 'Release evidence URL'],
                    ['deploymentUrl', 'Deployment evidence URL'],
                  ] as const
                ).map(([key, label]) => (
                  <StudioText
                    key={key}
                    label={label}
                    value={sources[key]}
                    onChange={(value) => {
                      setSources((previous) => ({ ...previous, [key]: value }))
                      clearAuthorization()
                    }}
                  />
                ))}
              </FieldGroup>
            </StudioSection>
            <FieldGroup className='grid grid-cols-2 gap-2'>
              <StudioSelect
                label='Format'
                value={format}
                options={[...formats].map(([value, label]) => ({ value, label }))}
                onChange={(value) => {
                  setFormat(value)
                  setStrategy('')
                  setStrategyVersion('')
                  clearAuthorization()
                }}
              />
              {format !== 'release-note' && (
                <StudioSelect
                  label='Save under'
                  value={category}
                  options={[
                    { value: 'posts', label: 'Posts' },
                    { value: 'changelog', label: 'Changelog' },
                  ]}
                  onChange={(value) => {
                    setCategory(value === 'changelog' ? 'changelog' : 'posts')
                    clearAuthorization()
                  }}
                />
              )}
              <StudioSelect
                label='Writing profile'
                value={selectedProfile || 'none'}
                options={[
                  option,
                  ...(profiles.data?.profiles.map((item) => ({
                    value: item.id,
                    label:
                      item.name +
                      ' · ' +
                      item.scope +
                      (item.archived ? ' · archived' : ''),
                  })) ?? []),
                ]}
                onChange={(value) => {
                  setProfile(value)
                  setProfileVersion('')
                  clearAuthorization()
                }}
              />
              <StudioSelect
                label='Content strategy'
                value={selectedStrategy || 'none'}
                options={[
                  option,
                  ...matchingStrategies.map((item) => ({
                    value: item.id,
                    label: item.config.name + (item.archived ? ' · archived' : ''),
                  })),
                ]}
                onChange={(value) => {
                  setStrategy(value)
                  setStrategyVersion('')
                  clearAuthorization()
                }}
              />
              <StudioSelect
                label='Model'
                value={model || 'none'}
                options={[
                  option,
                  ...modelOptions.map((item) => ({
                    value: item.id,
                    label:
                      item.model +
                      (item.auth.type === 'api-key'
                        ? ' · API'
                        : ' · Claude Code sign-in'),
                  })),
                ]}
                onChange={(value) => {
                  setModel(value)
                  clearAuthorization()
                }}
              />
              <StudioText
                label='Profile version'
                placeholder='Current'
                value={profileVersion}
                onChange={(value) => {
                  setProfileVersion(value)
                  clearAuthorization()
                }}
              />
              <StudioText
                label='Strategy version'
                placeholder='Current'
                value={strategyVersion}
                onChange={(value) => {
                  setStrategyVersion(value)
                  clearAuthorization()
                }}
              />
            </FieldGroup>
            {!matchingStrategies.length && strategies.data && presetGuidance[format] && (
              <Button
                size='sm'
                variant='outline'
                className='self-start'
                onClick={() => void createStrategy()}
              >
                Add starter strategy for this format
              </Button>
            )}
            {format === 'development-recap' && (
              <label className='flex items-start gap-2'>
                <Checkbox
                  checked={recap}
                  onCheckedChange={(value) => {
                    setRecap(value === true)
                    clearAuthorization()
                  }}
                />
                Include recent opportunities in this project
              </label>
            )}
            <StudioText
              label='Additional editorial instructions'
              value={instructions}
              multiline
              onChange={(value) => {
                setInstructions(value)
                clearAuthorization()
              }}
            />
            <Button
              size='sm'
              variant='outline'
              className='self-start'
              disabled={[selectedProfile, selectedStrategy, model].some(
                (value) => !value || value === 'none',
              )}
              onClick={() => void inspect()}
            >
              Inspect evidence
            </Button>
            {preview && (
              <>
                <StudioSection title='Evidence for this generation'>
                  <p>
                    {preview.report.writing.profile.name} v
                    {preview.report.writing.profile.version} ·{' '}
                    {preview.report.writing.strategy.name} v
                    {preview.report.writing.strategy.version} ·{' '}
                    {preview.report.exampleCount} approved-for-project writing examples
                  </p>
                  {preview.report.evidence.limitations.map((text) => (
                    <p key={text} className='text-muted-foreground'>
                      {text}
                    </p>
                  ))}
                  {preview.report.evidence.facts.map((fact) => (
                    <div key={fact.id} className='border-b pb-2'>
                      <Badge variant='outline'>{fact.provenance}</Badge>
                      {fact.completeness && (
                        <span className='ml-2 text-xs'>{fact.completeness}</span>
                      )}
                      <p className='whitespace-pre-wrap break-words'>{fact.text}</p>
                    </div>
                  ))}
                </StudioSection>
                {preview.report.writing.conflicts.map((conflict, index) => (
                  <StudioError key={index} error={conflict.message} />
                ))}
                <label className='flex items-start gap-2'>
                  <Checkbox
                    checked={authorized}
                    onCheckedChange={(value) => setAuthorized(value === true)}
                  />
                  Authorize sending this evidence and the selected writing context to{' '}
                  {preview.report.model.name} (
                  {preview.report.model.mechanism === 'api'
                    ? 'API'
                    : 'Claude Code sign-in'}
                  ).
                </label>
                {format === 'release-note' && !preview.report.writing.requiresReview && (
                  <StudioSection title='Automatic changelog policy'>
                    <label className='flex items-start gap-2'>
                      <Checkbox
                        checked={automatic}
                        onCheckedChange={(value) => setAutomatic(value === true)}
                      />
                      Authorize this model and these profile and strategy versions for
                      private drafts after future approved merges. Automatic drafts omit
                      writing examples.
                    </label>
                    <label className='flex items-start gap-2'>
                      <Checkbox
                        checked={consolidate}
                        onCheckedChange={(value) => setConsolidate(value === true)}
                      />
                      Group approved merges into a project changelog draft
                    </label>
                    <Button
                      size='sm'
                      variant='outline'
                      className='self-start'
                      disabled={!automatic || Boolean(busy)}
                      onClick={() =>
                        void run('Saving policy…', async () => {
                          await generationApi({
                            body: {
                              operation: 'policy.set',
                              projectId,
                              policy: {
                                mode: 'prepare',
                                authorizeModelUse: true,
                                consolidate,
                                modelId: preview.report.model.id,
                                modelName: preview.report.model.name,
                                mechanism: preview.report.model.mechanism,
                                provider: preview.report.model.provider,
                                account: preview.report.model.account,
                                writing: {
                                  ...preview.input.writing,
                                  profileVersion: preview.report.writing.profile.version,
                                  strategyVersion:
                                    preview.report.writing.strategy.version,
                                },
                              },
                            },
                          })
                          setAutomatic(false)
                          setPolicyMessage(
                            'Automatic changelog preparation enabled for this project.',
                          )
                        })
                      }
                    >
                      Approve automatic preparation
                    </Button>
                    {policyMessage && <p role='status'>{policyMessage}</p>}
                  </StudioSection>
                )}
                <Button
                  size='sm'
                  className='self-start'
                  disabled={!authorized || preview.report.writing.requiresReview}
                  onClick={() => void generate()}
                >
                  {revise ? 'Generate revision' : 'Generate draft'}
                </Button>
              </>
            )}
          </fieldset>
        )}
        {draft && !revisionMode && (
          <FieldGroup className='gap-3'>
            <p className='text-xs text-muted-foreground'>
              {saved ? 'Saved generation' : 'Private draft'} · {draft.model.name} ·{' '}
              {draft.profile.name} v{draft.profile.version} · strategy v
              {draft.strategy.version}
            </p>
            <StudioText
              label='Draft title'
              value={title}
              onChange={(value) => {
                setProposedTitle(value)
                setReviewed(false)
              }}
              disabled={Boolean(busy || saved)}
            />
            <StudioText
              label='Draft Markdown'
              multiline
              value={body}
              onChange={(value) => {
                setProposedBody(value)
                setReviewed(false)
              }}
              disabled={Boolean(busy || saved)}
            />
            {preview?.report.related && (
              <StudioSection title='Compare with current repository content'>
                <p className='font-medium'>{preview.report.related.title}</p>
                <pre className='max-h-60 overflow-auto whitespace-pre-wrap'>
                  {preview.report.related.body}
                </pre>
              </StudioSection>
            )}
            <GenerationValidation draft={draft} />
            <ModelReviewAction key={draft.id} projectId={projectId} draft={draft} />
            {[
              ...draft.editorialNotes,
              ...draft.media.map((item) => 'Media suggestion · ' + item),
            ].map((text, index) => (
              <p key={index}>{text}</p>
            ))}
            {!saved && (
              <label className='flex items-start gap-2'>
                <Checkbox
                  checked={reviewed}
                  onCheckedChange={(value) => setReviewed(value === true)}
                />
                I reviewed the original claims and corrected any unsupported wording in
                this draft.
              </label>
            )}
            <div className='flex flex-wrap gap-2'>
              {saved ? (
                <Button
                  onClick={() =>
                    props.onSaved({ projectId, id: saved, category: draft.category })
                  }
                >
                  Open saved draft
                </Button>
              ) : (
                <Button
                  disabled={!reviewed || !title.trim() || !body.trim() || Boolean(busy)}
                  onClick={() => void save(false)}
                >
                  Save new draft
                </Button>
              )}
              {preview?.report.related &&
                draft.related?.category === draft.category &&
                !saved && (
                  <Button
                    variant='outline'
                    disabled={!reviewed || Boolean(busy)}
                    onClick={() => void save(true)}
                  >
                    Apply revision to entry
                  </Button>
                )}
              {generated && (
                <Button
                  variant='outline'
                  disabled={Boolean(busy)}
                  onClick={() => {
                    clearAuthorization()
                    setRevise(draft.id)
                  }}
                >
                  Revise draft
                </Button>
              )}
              {!saved && (
                <Button
                  variant='ghost'
                  disabled={Boolean(busy)}
                  onClick={() =>
                    void run('Discarding…', async () => {
                      await generationApi({
                        body: {
                          operation: 'generation.discard',
                          projectId,
                          id: draft.id,
                        },
                      })
                      props.onClose()
                    })
                  }
                >
                  Discard private draft
                </Button>
              )}
            </div>
          </FieldGroup>
        )}
        {revise && (
          <Button
            size='sm'
            variant='ghost'
            className='self-start'
            disabled={Boolean(busy)}
            onClick={() => setRevise(undefined)}
          >
            Return to draft
          </Button>
        )}
        {busy && (
          <p role='status' className='text-muted-foreground'>
            {busy}
          </p>
        )}
      </DialogContent>
    </Dialog>
  )
}
