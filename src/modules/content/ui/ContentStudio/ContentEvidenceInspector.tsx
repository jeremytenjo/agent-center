import { useState } from 'react'
import useSWR from 'swr'
import { Button } from '../../../../components/ui/button'
import { Badge } from '../../../../components/ui/badge'
import { Skeleton } from '../../../../components/ui/skeleton'
import { openAgentRail } from '@agent-center/modules/conversations/lib/useAgentRailOpen/useAgentRailOpen'
import { writeAgentConversationParam } from '@agent-center/utils/navigation/agentFeatureUrl/agentFeatureUrl'
import type { ContentMetadata } from '../../../../schemas/content.schema'
import type { resolveWritingContext } from '../../core/writing/writingContext/writingContext'
import {
  contentApi,
  writingApi,
  type ContentReference,
  type StudioEvidence,
} from './studioApi'
import { StudioError, StudioSection, StudioSelect } from './StudioControls'

export function KnowledgeRecords(props: { records: StudioEvidence['records'] }) {
  return (
    <div className='flex flex-col gap-2'>
      {props.records.map((record) => (
        <StudioSection key={record.contextId + record.id} title={record.title}>
          <p className='whitespace-pre-wrap break-words'>{record.description}</p>
          <div className='flex flex-wrap gap-1'>
            <Badge variant='outline'>{record.provenance}</Badge>
            <Badge variant='outline'>{record.confidence} confidence</Badge>
            <Badge variant='outline'>{record.type}</Badge>
            {record.status === 'superseded' && (
              <Badge variant='outline'>Superseded</Badge>
            )}
          </div>
          {record.sources.map((source, index) => (
            <div key={index} className='break-words text-xs text-muted-foreground'>
              {source.kind} · {source.reference} ·{' '}
              {source.currentCompleteness ?? source.completeness}
              {source.association ? ' · ' + source.association : ''}
              {'quotation' in source && typeof source.quotation === 'string' && (
                <blockquote className='mt-1 border-l pl-2'>{source.quotation}</blockquote>
              )}
            </div>
          ))}
          {record.processing.operation !== 'projection' && (
            <p className='text-xs text-muted-foreground'>
              Model {record.processing.operation} ·{' '}
              {record.processing.model ?? 'model unavailable'}
            </p>
          )}
          {record.provenance === 'inferred' && (
            <p className='text-xs text-muted-foreground'>
              Inferred claim. A source quotation establishes what was said. Review the
              source before relying on the interpretation.
            </p>
          )}
        </StudioSection>
      ))}
    </div>
  )
}

export function ContentEvidenceInspector(props: {
  reference: ContentReference
  active: boolean
  localProject: boolean
  entry: { category: string; metadata: ContentMetadata }
}) {
  const { data, error, isLoading } = useSWR<{ evidence: StudioEvidence }>(
    props.active
      ? ['studio-evidence', props.reference.projectId, props.reference.id]
      : null,
    () =>
      contentApi({
        body: {
          operation: 'evidence',
          projectId: props.reference.projectId,
          id: props.reference.id,
        },
      }),
  )
  const evidence = data?.evidence
  return (
    <>
      <p className='text-xs text-muted-foreground'>
        Evidence for the saved entry. Review source confidence and completeness before
        using claims.
      </p>
      <StudioError error={error} />
      {isLoading && (
        <div className='flex flex-col gap-2' aria-label='Loading evidence'>
          {[0, 1, 2].map((item) => (
            <div key={item} className='flex items-center gap-2'>
              <Skeleton className='h-4 w-16 rounded-full' />
              <Skeleton className='h-3.5 w-36' />
            </div>
          ))}
        </div>
      )}
      {evidence && (
        <>
          {evidence.contexts.map((context) => (
            <div key={context.id}>
              {context.title}{' '}
              <code className='text-xs text-muted-foreground'>{context.id}</code>
            </div>
          ))}
          {evidence.milestones.map((item, index) => (
            <div key={index} className='flex flex-col gap-1 text-xs'>
              <div>
                <Badge variant='outline'>{String(item.kind).replaceAll('-', ' ')}</Badge>{' '}
                {props.localProject && item.featureId ? (
                  <a
                    href={
                      '#/features/' +
                      encodeURIComponent(String(item.featureId)) +
                      '/summary'
                    }
                    className='underline'
                  >
                    {String(item.featureId)}
                  </a>
                ) : (
                  String(item.featureId ?? '')
                )}
              </div>
              <code className='break-all'>{String(item.revision ?? '')}</code>
            </div>
          ))}
          {evidence.revisions.map((item) => (
            <div key={String(item.revision)} className='break-all text-xs'>
              <code>{String(item.revision)}</code> · {String(item.classification)}
            </div>
          ))}
          {evidence.conversations.map((item) => (
            <div
              key={(item.featureId ?? '') + item.id}
              className='flex flex-wrap items-center gap-1 text-xs'
            >
              {props.localProject && !item.featureId && !item.completeness.deleted ? (
                <Button
                  size='xs'
                  variant='link'
                  onClick={() => {
                    writeAgentConversationParam({ conversationId: item.id })
                    openAgentRail()
                  }}
                >
                  {item.id}
                </Button>
              ) : (
                item.id
              )}
              <Badge variant='outline'>{item.completeness.sourceStatus}</Badge>
            </div>
          ))}
          <KnowledgeRecords records={evidence.records} />
          {evidence.unavailable.map((item) => (
            <p
              key={item.kind + item.id + item.reason}
              className='break-words text-xs text-muted-foreground'
            >
              {item.kind} · {item.id} · {item.reason}
            </p>
          ))}
          {evidence.truncated && (
            <p className='text-xs text-muted-foreground'>
              Evidence package reached its display limit.
            </p>
          )}
          {!evidence.contexts.length &&
            !evidence.records.length &&
            !evidence.revisions.length &&
            !evidence.milestones.length &&
            !evidence.conversations.length &&
            !evidence.unavailable.length && (
              <p className='text-xs text-muted-foreground'>
                No attached development evidence. Add a context or feature in Metadata.
              </p>
            )}
        </>
      )}
    </>
  )
}

type References = {
  [
    Key in keyof Pick<
      ContentMetadata,
      | 'writingProfile'
      | 'writingProfileVersion'
      | 'contentStrategy'
      | 'contentStrategyVersion'
    >
  ]: string | null | undefined
}
export function WritingReferences(props: {
  projectId: string
  active: boolean
  disabled: boolean
  metadata: References
  onChange: (key: keyof References, value: string | null) => void
}) {
  const profiles = useSWR<{
    profiles: { id: string; name: string; scope: string; archived: boolean }[]
  }>(props.active ? ['studio-writing', props.projectId, 'profile.list'] : null, () =>
    writingApi({
      projectId: props.projectId,
      body: { operation: 'profile.list', archived: true, limit: 50 },
    }),
  )
  const strategies = useSWR<{
    strategies: { id: string; config: { name: string }; archived: boolean }[]
  }>(props.active ? ['studio-writing', props.projectId, 'strategy.list'] : null, () =>
    writingApi({
      projectId: props.projectId,
      body: { operation: 'strategy.list', archived: true, limit: 50 },
    }),
  )
  const profileVersions = useSWR<{ versions: { version: number }[] }>(
    props.active && props.metadata.writingProfile
      ? [
          'studio-writing',
          props.projectId,
          'profile.versions',
          props.metadata.writingProfile,
        ]
      : null,
    () =>
      writingApi({
        projectId: props.projectId,
        body: {
          operation: 'profile.versions',
          id: props.metadata.writingProfile,
          limit: 50,
        },
      }),
  )
  const strategyVersions = useSWR<{ versions: { version: number }[] }>(
    props.active && props.metadata.contentStrategy
      ? [
          'studio-writing',
          props.projectId,
          'strategy.versions',
          props.metadata.contentStrategy,
        ]
      : null,
    () =>
      writingApi({
        projectId: props.projectId,
        body: {
          operation: 'strategy.versions',
          id: props.metadata.contentStrategy,
          limit: 50,
        },
      }),
  )
  const options = (
    items: { value: string; label: string }[],
    current?: string | null,
    first = 'None',
  ) => [
    { value: 'none', label: first },
    ...items,
    ...(current && !items.some((item) => item.value === current)
      ? [{ value: current, label: current + ' · unavailable in list' }]
      : []),
  ]
  return (
    <>
      <StudioError
        error={
          profiles.error ??
          strategies.error ??
          profileVersions.error ??
          strategyVersions.error
        }
      />
      <StudioSelect
        label='Writing profile'
        value={props.metadata.writingProfile ?? 'none'}
        disabled={props.disabled}
        options={options(
          profiles.data?.profiles.map((item) => ({
            value: item.id,
            label:
              item.name +
              (item.scope === 'personal' ? ' · Personal' : ' · Project brand') +
              (item.archived ? ' · Archived' : ''),
          })) ?? [],
          props.metadata.writingProfile,
        )}
        onChange={(value) => {
          props.onChange('writingProfile', value === 'none' ? null : value)
          props.onChange('writingProfileVersion', null)
        }}
      />
      {props.metadata.writingProfile && (
        <StudioSelect
          label='Profile version'
          value={props.metadata.writingProfileVersion ?? 'none'}
          disabled={props.disabled}
          options={options(
            profileVersions.data?.versions.map((item) => ({
              value: String(item.version),
              label: String(item.version),
            })) ?? [],
            props.metadata.writingProfileVersion,
            'Active version',
          )}
          onChange={(value) =>
            props.onChange('writingProfileVersion', value === 'none' ? null : value)
          }
        />
      )}
      <StudioSelect
        label='Content strategy'
        value={props.metadata.contentStrategy ?? 'none'}
        disabled={props.disabled}
        options={options(
          strategies.data?.strategies.map((item) => ({
            value: item.id,
            label: item.config.name + (item.archived ? ' · Archived' : ''),
          })) ?? [],
          props.metadata.contentStrategy,
        )}
        onChange={(value) => {
          props.onChange('contentStrategy', value === 'none' ? null : value)
          props.onChange('contentStrategyVersion', null)
        }}
      />
      {props.metadata.contentStrategy && (
        <StudioSelect
          label='Strategy version'
          value={props.metadata.contentStrategyVersion ?? 'none'}
          disabled={props.disabled}
          options={options(
            strategyVersions.data?.versions.map((item) => ({
              value: String(item.version),
              label: String(item.version),
            })) ?? [],
            props.metadata.contentStrategyVersion,
            'Active version',
          )}
          onChange={(value) =>
            props.onChange('contentStrategyVersion', value === 'none' ? null : value)
          }
        />
      )}
    </>
  )
}

export function WritingContextInspector(props: {
  active: boolean
  projectId: string
  metadata: References & { type: string; audience: string[] }
}) {
  const [inspect, setInspect] = useState(false)
  const profileId = props.metadata.writingProfile
  const strategyId = props.metadata.contentStrategy
  const body = {
    profileId,
    strategyId,
    format: props.metadata.type,
    audience: props.metadata.audience,
    profileVersion: props.metadata.writingProfileVersion
      ? Number(props.metadata.writingProfileVersion)
      : undefined,
    strategyVersion: props.metadata.contentStrategyVersion
      ? Number(props.metadata.contentStrategyVersion)
      : undefined,
  }
  const result = useSWR<ReturnType<typeof resolveWritingContext>>(
    props.active && inspect && profileId && strategyId
      ? ['studio-writing-context', props.projectId, body]
      : null,
    () =>
      writingApi({
        projectId: props.projectId,
        body: { operation: 'context.resolve', input: body },
      }),
    { revalidateOnFocus: false },
  )
  const context = result.data?.context
  return (
    <>
      <Button
        size='sm'
        variant='outline'
        onClick={() => setInspect(!inspect)}
        disabled={!profileId || !strategyId}
      >
        {inspect ? 'Hide effective context' : 'Inspect effective context'}
      </Button>
      {inspect && <StudioError error={result.error} />}
      {inspect && context && (
        <>
          <p>
            {context.profile.name} · v{context.profile.version}
          </p>
          <p>
            {context.strategy.name} · v{context.strategy.version}
          </p>
          <p className='text-xs text-muted-foreground'>
            Audience · {context.audience.join(', ') || 'Unspecified'}
          </p>
          <StudioSection title='Voice and preferences'>
            {Object.entries(context.voice).map(([key, value]) => (
              <p key={key}>
                {key} · {value}
              </p>
            ))}
            <p>
              Preferred expressions · {context.preferredExpressions.join(', ') || 'None'}
            </p>
            <p>
              Discouraged expressions ·{' '}
              {context.discouragedExpressions.join(', ') || 'None'}
            </p>
            <pre className='whitespace-pre-wrap break-words text-xs'>
              {JSON.stringify(context.preferences, null, 2)}
            </pre>
          </StudioSection>
          <StudioSection title='Mandatory restrictions'>
            <pre className='whitespace-pre-wrap break-words text-xs'>
              {JSON.stringify(context.restrictions, null, 2)}
            </pre>
          </StudioSection>
          <StudioSection title='Relevant writing examples'>
            {context.examples.map((example) => (
              <div key={example.id} className='border-b pb-2'>
                <p className='font-medium'>{example.title}</p>
                <p className='text-xs text-muted-foreground'>
                  {example.classification} {example.originalAuthor}
                </p>
                <p className='whitespace-pre-wrap break-words'>{example.text}</p>
              </div>
            ))}
          </StudioSection>
          {context.requiresReview && (
            <StudioSection title='Structured conflicts' open>
              <pre className='whitespace-pre-wrap break-words text-xs'>
                {JSON.stringify(context.conflicts, null, 2)}
              </pre>
            </StudioSection>
          )}
        </>
      )}
    </>
  )
}
