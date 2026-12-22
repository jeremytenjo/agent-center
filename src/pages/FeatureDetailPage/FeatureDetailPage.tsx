import {
  BotIcon,
  CheckIcon,
  ChevronRightIcon,
  HistoryIcon,
  PencilIcon,
  PlayIcon,
} from 'lucide-react'
import { Button } from '../../components/ui/button'
import { Badge, ErrorState, StatusBadge } from '../../components/ui/Ui'
import { SectionApprovalBar } from '@agent-center/components/plan/SectionApprovalBar/SectionApprovalBar'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs'
import type { FeatureTab } from '@agent-center/utils/navigation/useHashRoute/useHashRoute'
import { featureTabView } from './featureTabView/featureTabView'
import { writeAgentCenterParams } from '@agent-center/utils/navigation/agentFeatureUrl/agentFeatureUrl'
import { FeatureDetailSkeleton } from './FeatureDetailSkeleton/FeatureDetailSkeleton'
import { FeaturePlanAlerts } from './FeaturePlanAlerts/FeaturePlanAlerts'
import { FeatureSettingsDialog } from './FeatureSettingsDialog/FeatureSettingsDialog'
import { FeatureTabContent } from './FeatureTabContent/FeatureTabContent'
import { RemoveFeatureDialog } from './RemoveFeatureDialog/RemoveFeatureDialog'
import { RenameFeatureDialog } from './RenameFeatureDialog/RenameFeatureDialog'
import { useFeatureDetail } from './useFeatureDetail/useFeatureDetail'

export type FeatureDetailPageProps = {
  featureId: string
  tab: FeatureTab
  taskFilter?: 'ready' | 'blocked'
  taskId?: string
  refreshKey: number
  agentsOpen?: boolean
  embedded?: boolean
  onRefresh: () => void
  onBack: () => void
  onAgents: () => void
  onRemoved: () => void
  onTabChange: (tab: FeatureTab) => void
  onOpenTasks: (query?: string) => void
  onReviewTaskChange: (taskId: string) => void
  onHistory: (tab: FeatureTab) => void
}

export function FeatureDetailPage(props: FeatureDetailPageProps) {
  const {
    resource,
    agentsView,
    mutateAgents,
    implementation,
    settingsOpen,
    setSettingsOpen,
    removeOpen,
    setRemoveOpen,
    renameOpen,
    setRenameOpen,
  } = useFeatureDetail(props)

  if (resource.loading && !resource.data) return <FeatureDetailSkeleton tab={props.tab} />
  if (resource.error && !resource.data)
    return <ErrorState message={resource.error} onRetry={resource.refresh} />
  if (!resource.data)
    return <ErrorState message='No feature data returned.' onRetry={resource.refresh} />

  const detail = resource.data.feature
  const featureAgents = agentsView?.agents ?? []
  const hasAgent = featureAgents.some(
    (agent) =>
      agent.id !== 'agent-1' ||
      Boolean(
        agent.startedAt ||
        agent.threadId ||
        agent.worktreeBranch ||
        agent.lastActivityAt ||
        agent.lastAgentActivityAt,
      ),
  )
  const canStartImplementation =
    Boolean(agentsView) &&
    detail.summary.status === 'ready' &&
    !hasAgent &&
    detail.feature.tasks.length > 0

  const feature = detail.feature
  const reviewApproval = (): void => {
    props.onTabChange('summary')
    window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent('ac:open-details'))
      window.setTimeout(() => {
        document.getElementById('human-approval')?.scrollIntoView({ block: 'start' })
      }, 150)
    }, 100)
  }

  const {
    rubricComplete,
    proposedDecisions,
    decisionComplete,
    pendingRubrics,
    tabStatus,
    completedSections,
    activeFooter,
    visibleTabs,
    isDraft,
  } = featureTabView({ detail, tab: props.tab })

  return (
    <div className='flex flex-col gap-6 pb-24'>
      <header className='flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between'>
        <div>
          <div className='mb-3 flex items-center gap-1.5 text-xs text-muted-foreground'>
            <button
              type='button'
              className='rounded-sm hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none'
              onClick={props.onBack}
            >
              Features
            </button>
            <ChevronRightIcon className='size-3' />
            <span className='font-mono text-muted-foreground/80'>{feature.id}</span>
          </div>
          <div className='flex items-start gap-1.5'>
            <h1 className='text-2xl font-medium tracking-tight text-balance sm:text-3xl'>
              {feature.title}
            </h1>
            <Button
              variant='ghost'
              size='icon-sm'
              className='mt-1 shrink-0'
              aria-label='Rename feature'
              title='Rename feature'
              onClick={() => setRenameOpen(true)}
            >
              <PencilIcon aria-hidden='true' />
            </Button>
          </div>
          <p className='mt-1 max-w-3xl text-sm text-pretty text-muted-foreground'>
            {feature.description}
          </p>
          {implementation.error ? (
            <p
              role='alert'
              className='mt-2 max-w-3xl text-sm text-pretty text-destructive'
            >
              Could not start implementation: {implementation.error}
            </p>
          ) : null}
        </div>
        <div className='flex w-fit shrink-0 flex-wrap items-center gap-2'>
          {canStartImplementation ? (
            <Button
              size='sm'
              className='h-7 gap-1.5 px-2.5 text-[0.8rem]'
              disabled={implementation.starting}
              onClick={() =>
                void implementation.start(() => {
                  props.onAgents()
                  resource.refresh()
                  void mutateAgents()
                })
              }
            >
              <PlayIcon aria-hidden='true' className='size-3.5' />
              {implementation.starting ? 'Starting…' : 'Start Implementation'}
            </Button>
          ) : null}
          <StatusBadge
            status={detail.summary.status}
            className='h-7 px-2.5 text-[0.8rem]'
          />
          <Badge className='h-7 px-2.5 text-[0.8rem]'>
            {completedSections} of {visibleTabs.length} sections complete
          </Badge>
          <Button
            variant='outline'
            size='sm'
            className='h-7 px-2.5 text-[0.8rem]'
            onClick={() => {
              writeAgentCenterParams(
                { featureId: props.featureId, agentId: null },
                { replace: true },
              )
              window.dispatchEvent(new HashChangeEvent('hashchange'))
              props.onAgents()
            }}
          >
            <BotIcon data-icon='inline-start' />
            Agents
          </Button>
          <Button
            variant='outline'
            size='sm'
            className='h-7 px-2.5 text-[0.8rem]'
            onClick={() => props.onHistory(props.tab)}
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
              props.onRefresh()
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
              props.onRemoved()
            }}
          />
        </div>
      </header>

      <FeaturePlanAlerts
        detail={detail}
        onReviewApproval={reviewApproval}
        onReviewSummary={() => props.onTabChange('summary')}
      />

      {resource.error ? (
        <div className='rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning'>
          {resource.error}
        </div>
      ) : null}

      <Tabs
        value={props.tab}
        onValueChange={(value) => props.onTabChange(value as FeatureTab)}
      >
        <div className='flex flex-col overflow-hidden'>
          <div>
            <TabsList variant='pill' className='h-auto w-max min-w-full justify-start'>
              {visibleTabs.map((tab) => (
                <TabsTrigger
                  key={tab.id}
                  value={tab.id}
                  className='h-auto min-h-12 min-w-max flex-1 rounded-lg px-3 py-2'
                >
                  <span className='flex flex-col items-start gap-0.5'>
                    <span>{tab.label}</span>
                    <span className='flex items-center gap-1 text-[10px] font-normal text-muted-foreground'>
                      {tabStatus[tab.id].complete ? (
                        <CheckIcon className='size-3 text-success' />
                      ) : null}
                      {tabStatus[tab.id].detail}
                    </span>
                  </span>
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
        </div>
        <TabsContent value={props.tab} className='mt-6'>
          <FeatureTabContent
            tab={props.tab}
            detail={detail}
            isDraft={isDraft}
            taskFilter={props.taskFilter}
            taskId={props.taskId}
            onRefresh={resource.refresh}
            onTabChange={props.onTabChange}
            onOpenTasks={props.onOpenTasks}
            onReviewTaskChange={props.onReviewTaskChange}
            onAgents={props.onAgents}
          />
        </TabsContent>
      </Tabs>

      <SectionApprovalBar
        detail={detail}
        sidebarOpen={props.agentsOpen}
        embedded={props.embedded}
        prompt={activeFooter.prompt}
        {...(activeFooter.section ? { section: activeFooter.section } : {})}
        {...(activeFooter.label ? { label: activeFooter.label } : {})}
        {...(activeFooter.status ? { status: activeFooter.status } : {})}
        onRefresh={resource.refresh}
        {...(activeFooter.next
          ? { onNext: () => props.onTabChange(activeFooter.next!) }
          : {})}
        {...(activeFooter.previous
          ? { onPrevious: () => props.onTabChange(activeFooter.previous!) }
          : {})}
        {...(props.tab === 'decisions' && detail.decisions.length > 0
          ? {
              approveAll: {
                label: decisionComplete
                  ? 'Approved'
                  : `Approve all (${proposedDecisions.length})`,
                disabled: decisionComplete,
                onClick: () => {
                  window.dispatchEvent(new CustomEvent('ac:approve-all-decisions'))
                },
              },
            }
          : props.tab === 'rubrics' && detail.rubrics.length > 0
            ? {
                approveAll: {
                  label: rubricComplete
                    ? 'Approved'
                    : `Approve all (${pendingRubrics.length})`,
                  disabled: rubricComplete,
                  undoRubrics: true,
                  onClick: () => {
                    window.dispatchEvent(new CustomEvent('ac:approve-all-rubrics'))
                  },
                },
              }
            : {})}
      />
    </div>
  )
}
