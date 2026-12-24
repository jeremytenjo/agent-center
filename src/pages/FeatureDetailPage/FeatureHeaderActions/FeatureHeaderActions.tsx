import { BotIcon, HistoryIcon, PlayIcon } from 'lucide-react'

import { Button } from '../../../components/ui/button'
import { Badge, StatusBadge } from '../../../components/ui/Ui'
import { writeAgentCenterParams } from '../../../utils/navigation/agentFeatureUrl/agentFeatureUrl'
import { FeatureSettingsDialog } from '../FeatureSettingsDialog/FeatureSettingsDialog'
import { RemoveFeatureDialog } from '../RemoveFeatureDialog/RemoveFeatureDialog'
import { RenameFeatureDialog } from '../RenameFeatureDialog/RenameFeatureDialog'
import type { useFeatureDetail } from '../useFeatureDetail/useFeatureDetail'
import type { FeatureDetailPageProps } from '../FeatureDetailPage'

export type FeatureDetailState = ReturnType<typeof useFeatureDetail>
export type FeatureDetailData = NonNullable<
  FeatureDetailState['resource']['data']
>['feature']

/** Start implementation, status, agents, history, settings and the feature dialogs. */
export function FeatureHeaderActions(props: {
  page: FeatureDetailPageProps
  state: FeatureDetailState
  detail: FeatureDetailData
  canStartImplementation: boolean
  sectionsLabel: string
}) {
  const {
    resource,
    mutateAgents,
    implementation,
    settingsOpen,
    setSettingsOpen,
    removeOpen,
    setRemoveOpen,
    renameOpen,
    setRenameOpen,
  } = props.state
  const { detail, canStartImplementation } = props
  const feature = detail.feature
  return (
    <div className='flex w-fit shrink-0 flex-wrap items-center gap-2'>
      {canStartImplementation ? (
        <Button
          size='sm'
          className='h-7 gap-1.5 px-2.5 text-[0.8rem]'
          disabled={implementation.starting}
          onClick={() =>
            void implementation.start(() => {
              props.page.onAgents()
              resource.refresh()
              void mutateAgents()
            })
          }
        >
          <PlayIcon aria-hidden='true' className='size-3.5' />
          {implementation.starting ? 'Starting…' : 'Start Implementation'}
        </Button>
      ) : null}
      <StatusBadge status={detail.summary.status} className='h-7 px-2.5 text-[0.8rem]' />
      <Badge className='h-7 px-2.5 text-[0.8rem]'>{props.sectionsLabel}</Badge>
      <Button
        variant='outline'
        size='sm'
        className='h-7 px-2.5 text-[0.8rem]'
        onClick={() => {
          writeAgentCenterParams(
            { featureId: props.page.featureId, agentId: null },
            { replace: true },
          )
          window.dispatchEvent(new HashChangeEvent('hashchange'))
          props.page.onAgents()
        }}
      >
        <BotIcon data-icon='inline-start' />
        Agents
      </Button>
      <Button
        variant='outline'
        size='sm'
        className='h-7 px-2.5 text-[0.8rem]'
        onClick={() => props.page.onHistory(props.page.tab)}
      >
        <HistoryIcon data-icon='inline-start' />
        History
      </Button>
      <FeatureSettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        detail={detail}
        onRemove={() => {
          setSettingsOpen(false)
          setRemoveOpen(true)
        }}
      />
      <RenameFeatureDialog
        open={renameOpen}
        onOpenChange={setRenameOpen}
        featureId={feature.id}
        currentTitle={feature.title}
        onRenamed={() => {
          props.page.onRefresh()
          resource.refresh()
        }}
      />
      <RemoveFeatureDialog
        open={removeOpen}
        featureId={feature.id}
        featureTitle={feature.title}
        onCancel={() => {
          setRemoveOpen(false)
          setSettingsOpen(true)
        }}
        onRemoved={() => {
          setRemoveOpen(false)
          props.page.onRemoved()
        }}
      />
    </div>
  )
}
