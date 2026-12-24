import { Button } from '../../../../../components/ui/button'
import { Badge } from '../../../../../components/ui/badge'
import { Checkbox } from '../../../../../components/ui/checkbox'
import { FieldGroup } from '../../../../../components/ui/field'
import { StudioError, StudioSection, StudioSelect, StudioText } from '../StudioControls'
import { presetGuidance } from '../utils/generationRequest/generationRequest'
import type { ContentGenerationState } from '../useContentGeneration/useContentGeneration'

const option = { value: 'none', label: 'Select…' }

type Preview = NonNullable<ContentGenerationState['preview']>

/** The development sources a draft is written from. */
function GenerationSources(props: { generation: ContentGenerationState }) {
  const { initial, sources, setSources, clearAuthorization } = props.generation
  return (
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
  )
}

/**
 * The evidence and writing context a generation would send, and the
 * authorization to send it to the model.
 */
function GenerationEvidence(props: {
  generation: ContentGenerationState
  preview: Preview
}) {
  const { preview } = props
  const { authorized, setAuthorized, revise, generate } = props.generation
  return (
    <>
      <StudioSection title='Evidence for this generation'>
        <p>
          {preview.report.writing.profile.name} v{preview.report.writing.profile.version}{' '}
          · {preview.report.writing.strategy.name} v
          {preview.report.writing.strategy.version} · {preview.report.exampleCount}{' '}
          approved-for-project writing examples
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
        {preview.report.model.mechanism === 'api' ? 'API' : 'Claude Code sign-in'}
        ).
      </label>
      <Button
        size='sm'
        className='self-start'
        disabled={!authorized || preview.report.writing.requiresReview}
        onClick={() => void generate()}
      >
        {revise ? 'Generate revision' : 'Generate draft'}
      </Button>
    </>
  )
}

/** The format, writing profile, strategy, model and their versions. */
function GenerationChoices(props: { generation: ContentGenerationState }) {
  const {
    formats,
    format,
    setFormat,
    setProfile,
    setStrategy,
    profileVersion,
    setProfileVersion,
    strategyVersion,
    setStrategyVersion,
    model,
    setModel,
    modelOptions,
    profiles,
    selectedProfile,
    matchingStrategies,
    selectedStrategy,
    clearAuthorization,
  } = props.generation
  return (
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
      <StudioSelect
        label='Writing profile'
        value={selectedProfile || 'none'}
        options={[
          option,
          ...(profiles.data?.profiles.map((item) => ({
            value: item.id,
            label: item.name + ' · ' + item.scope + (item.archived ? ' · archived' : ''),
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
              (item.auth.type === 'api-key' ? ' · API' : ' · Claude Code sign-in'),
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
  )
}

/** The generation request: sources, format, profile, strategy, model and instructions, with the evidence preview. */
export function GenerationRequestForm(props: { generation: ContentGenerationState }) {
  const {
    format,
    model,
    instructions,
    setInstructions,
    preview,
    recap,
    setRecap,
    busy,
    strategies,
    selectedProfile,
    matchingStrategies,
    selectedStrategy,
    clearAuthorization,
    inspect,
    createStrategy,
  } = props.generation
  return (
    <fieldset disabled={Boolean(busy)} className='flex min-w-0 flex-col gap-3'>
      <GenerationSources generation={props.generation} />
      <GenerationChoices generation={props.generation} />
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
      {preview && <GenerationEvidence generation={props.generation} preview={preview} />}
    </fieldset>
  )
}
