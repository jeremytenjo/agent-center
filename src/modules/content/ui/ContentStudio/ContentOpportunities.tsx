import { StudioError } from './StudioControls'
import type { GenerationTarget } from './ContentGeneration'
import {
  OpportunityDetail,
  type OpenStudioEntry,
} from './OpportunityDetail/OpportunityDetail'
import { useOpportunitySelection } from './useOpportunitySelection/useOpportunitySelection'
import { useOpportunityList } from './useOpportunityList/useOpportunityList'
import {
  OpportunitiesEmpty,
  OpportunitiesSkeleton,
  OpportunityPager,
  OpportunityFilters,
  OpportunityListHeader,
  OpportunityRow,
} from './OpportunitiesParts/OpportunitiesParts'

export function ContentOpportunities(props: {
  active: boolean
  projectId?: string
  featureId?: string
  conversationId?: string
  onGenerate: (target: GenerationTarget) => void
  onOpen: OpenStudioEntry
  onOpenFile?: (path: string) => void
  onBack?: () => void
}) {
  const model = useOpportunityList({
    active: props.active,
    projectId: props.projectId,
    featureId: props.featureId,
    conversationId: props.conversationId,
  })
  const { offset, setOffset, list, rows, hasFilters } = model
  const {
    setSelectedId,
    selecting,
    setSelecting,
    stories,
    setStories,
    error,
    busy,
    item,
    changeStatus,
    toggleStory,
  } = useOpportunitySelection({ rows, refresh: list.mutate })
  const projectId = props.projectId
  const manual = () => {
    if (!projectId) return
    props.onGenerate({
      projectId,
      sources: {
        featureIds: props.featureId ? [props.featureId] : [],
        conversationId: props.conversationId,
      },
    })
  }
  return (
    <div className='mx-auto flex w-full max-w-6xl flex-col gap-3 px-4 py-3 @xl:px-6'>
      <OpportunityFilters
        model={model}
        featureId={props.featureId}
        onBack={props.onBack}
        onManual={manual}
      />
      <StudioError error={error ?? list.error} />
      {list.isLoading && <OpportunitiesSkeleton />}
      {list.data && rows.length === 0 && (
        <OpportunitiesEmpty
          hasFilters={hasFilters}
          refreshing={list.isValidating}
          onRefresh={() => void list.mutate()}
        />
      )}
      {(rows.length > 0 || selecting) && (
        <div className='grid min-w-0 items-start gap-3 @3xl:grid-cols-[minmax(18rem,2fr)_minmax(0,3fr)]'>
          <section
            className='min-w-0 overflow-hidden rounded-xl border bg-card'
            aria-label='Opportunity list'
          >
            <OpportunityListHeader
              selecting={selecting}
              selectedCount={stories?.ids.length ?? 0}
              summary={`${rows.length} ${rows.length === 1 ? 'opportunity' : 'opportunities'}${
                offset || list.data?.nextOffset !== undefined ? ' on this page' : ''
              }`}
              canGenerate={Boolean(stories && stories.ids.length >= 2)}
              onToggleSelecting={() => {
                setSelecting(!selecting)
                setStories(undefined)
              }}
              onGenerateCombined={() => {
                if (stories)
                  props.onGenerate({
                    projectId: stories.projectId,
                    sources: { opportunityIds: stories.ids },
                  })
              }}
            />
            <ul className='max-h-[min(42vh,24rem)] divide-y overflow-y-auto @3xl:max-h-none'>
              {rows.map((row) => {
                const checked = stories?.ids.includes(row.id) ?? false
                return (
                  <OpportunityRow
                    key={row.id}
                    row={row}
                    selected={item?.id === row.id}
                    selecting={selecting}
                    checked={checked}
                    checkDisabled={
                      !checked &&
                      Boolean(
                        stories &&
                        (stories.projectId !== row.projectId || stories.ids.length >= 8),
                      )
                    }
                    onToggle={() => toggleStory(row)}
                    onSelect={() => setSelectedId(row.id)}
                  />
                )
              })}
            </ul>
          </section>
          {item && (
            <OpportunityDetail
              key={item.id}
              item={item}
              busy={busy}
              onChangeStatus={(next) => void changeStatus(next)}
              onGenerate={
                selecting
                  ? undefined
                  : () =>
                      props.onGenerate({
                        projectId: item.projectId,
                        sources: { opportunityIds: [item.id] },
                      })
              }
              onOpen={props.onOpen}
              onOpenSource={props.onOpenFile}
            />
          )}
        </div>
      )}
      <OpportunityPager
        offset={offset}
        nextOffset={list.data?.nextOffset}
        setOffset={setOffset}
      />
    </div>
  )
}
