import { Suspense, lazy, useEffect, useState } from 'react'
import useSWR from 'swr'
import {
  BotIcon,
  CheckIcon,
  ChevronRightIcon,
  HistoryIcon,
  PencilIcon,
  PlayIcon,
  SettingsIcon,
  Trash2Icon,
} from 'lucide-react'
import { LayoutGroup, MotionConfig, motion } from 'motion/react'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from '../../components/ui/alert-dialog'
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from '../../components/ui/alert'
import { Button } from '../../components/ui/button'
import { Card, CardContent, CardHeader } from '../../components/ui/card'
import { Skeleton } from '../../components/ui/skeleton'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../../components/ui/dialog'
import { Badge, ErrorState, StatusBadge } from '../../components/ui/Ui'
import { Field, FieldDescription, FieldLabel } from '../../components/ui/field'
import { Input } from '../../components/ui/input'
import { SectionApprovalBar } from '../../components/SectionApprovalBar/SectionApprovalBar'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs'
import type { FeatureDetailView } from '../../core/presentation/buildFeatureViews/buildFeatureViews'
import { useApiResource } from '../../hooks/useApiResource'
import { apiDelete, apiGet, apiPost } from '../../utils/api'
import { FEATURE_TABS, type FeatureTab } from '../../hooks/useHashRoute'
import { writeAgentCenterParams } from '../../lib/agentFeatureUrl'

import { DecisionsTab } from './tabs/DecisionsTab'
import { EvalsTab } from './tabs/EvalsTab'
import { ImplementTab } from './tabs/ImplementTab'
import { RubricsTab } from './tabs/RubricsTab'
import { SummaryTab } from './tabs/SummaryTab'

const FlowTab = lazy(() =>
  import('./tabs/FlowTab').then((module) => ({ default: module.FlowTab })),
)
const ArchitectureTab = lazy(() =>
  import('./tabs/ArchitectureTab').then((module) => ({
    default: module.ArchitectureTab,
  })),
)
const TasksTab = lazy(() =>
  import('./tabs/TasksTab').then((module) => ({ default: module.TasksTab })),
)

type FeatureResponse = { feature: FeatureDetailView }
type RemovalPreview = {
  revision: string
  branches: {
    name: string
    unmergedCommits: string[] | null
    changedFiles: string[] | null
  }[]
  worktrees: { path: string; branch: string | null; changes: string[] }[]
}

type AgentSummary = {
  id: string
  startedAt?: string
  threadId?: string
  worktreeBranch?: string
  lastActivityAt?: string
  lastAgentActivityAt?: string
}

type FeatureAgentsResponse = { agents: AgentSummary[] }

function TabLoadingSkeleton(props: { tab: FeatureTab }) {
  const rows = props.tab === 'architecture' || props.tab === 'tasks'
  return (
    <div
      role='status'
      aria-label={`Loading ${props.tab} tab`}
      className='flex flex-col gap-4'
    >
      <span className='sr-only'>Loading {props.tab} tab…</span>
      <div aria-hidden='true' className='flex flex-wrap gap-2'>
        {[0, 1, 2, 3].map((item) => (
          <Skeleton key={item} className='h-5 w-24' />
        ))}
      </div>
      <Card aria-hidden='true'>
        <CardHeader>
          <Skeleton className='h-4 w-40' />
        </CardHeader>
        <CardContent className='flex flex-col gap-3'>
          {rows ? (
            [0, 1, 2, 3, 4, 5].map((item) => (
              <div
                key={item}
                className='flex items-center gap-4 border-b border-border py-2'
              >
                <Skeleton className='h-4 min-w-0 flex-1' />
                <Skeleton className='h-4 w-20' />
                <Skeleton className='h-4 w-24' />
              </div>
            ))
          ) : (
            <Skeleton className='h-80 w-full' />
          )}
        </CardContent>
      </Card>
    </div>
  )
}

function FeatureDetailSkeleton(props: { tab: FeatureTab }) {
  return (
    <div role='status' aria-label='Loading feature' className='flex flex-col gap-6 pb-24'>
      <span className='sr-only'>Loading feature…</span>
      <div aria-hidden='true' className='flex flex-col gap-3'>
        <Skeleton className='h-3 w-44' />
        <Skeleton className='h-9 w-72 max-w-full' />
        <Skeleton className='h-4 w-full max-w-xl' />
      </div>
      <div
        aria-hidden='true'
        className='flex gap-2 overflow-hidden rounded-xl bg-muted p-2'
      >
        {[0, 1, 2, 3, 4, 5, 6, 7].map((item) => (
          <Skeleton key={item} className='h-12 min-w-24 flex-1' />
        ))}
      </div>
      <TabLoadingSkeleton tab={props.tab} />
    </div>
  )
}

const changedSectionDescriptions: Record<string, string> = {
  'Tasks and file scope': 'which files each task may create, modify, or reuse',
  Evaluations: 'what must be tested and what evidence the review must capture',
  Discovery: 'the problem, users, evidence, assumptions, or constraints',
  Requirements: 'what the feature must do',
  'Acceptance criteria': 'the concrete checks that prove the behavior',
  Screens: 'the planned pages and states',
  Rubric: 'the quality bar used during review',
  Decisions: 'the approved implementation choices',
}

function findingExplanation(finding: { code: string; message: string }): string {
  if (finding.code === 'AC211') {
    return 'This task was implemented against an earlier plan. The implementation is not automatically invalid, but it must be reworked or re-claimed and re-reviewed against the current plan before it can be verified.'
  }
  if (finding.code === 'AC242') {
    return 'This draft still has an unanswered planning question. Answer or remove it before requesting approval.'
  }
  if (finding.code === 'AC226') {
    return 'The plan changed after the last human approval. Review the changed sections and record a new approval.'
  }
  return finding.message
}

export function FeatureDetailPage(props: {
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
}) {
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [removeOpen, setRemoveOpen] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [removeError, setRemoveError] = useState<string | null>(null)
  const {
    data: removalPreview,
    error: previewError,
    isLoading: previewLoading,
    isValidating: previewRefreshing,
    mutate: refreshRemoval,
  } = useSWR<RemovalPreview>(
    removeOpen
      ? `/api/features/${encodeURIComponent(props.featureId)}/removal-preview`
      : null,
    (path: string) => apiGet<RemovalPreview>({ path }),
    { revalidateOnMount: true, revalidateOnFocus: false },
  )
  const [renameOpen, setRenameOpen] = useState(false)
  const [renameValue, setRenameValue] = useState('')
  const [renameBusy, setRenameBusy] = useState(false)
  const [renameError, setRenameError] = useState<string | null>(null)
  const [startingImplementation, setStartingImplementation] = useState(false)
  const [implementationError, setImplementationError] = useState<string | null>(null)
  const resource = useApiResource<FeatureResponse>({
    path: `/api/features/${encodeURIComponent(props.featureId)}`,
    refreshKey: props.refreshKey,
    events: {
      types: ['features-changed', 'project-file-changed'],
      featureId: props.featureId,
    },
  })
  const { data: agentsView, mutate: mutateAgents } = useSWR<FeatureAgentsResponse>(
    `/api/features/${encodeURIComponent(props.featureId)}/chat-agents`,
    (path: string) => apiGet<FeatureAgentsResponse>({ path }),
  )

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [props.featureId])

  useEffect(() => {
    if (resource.data?.feature.summary.status === 'draft' && props.tab === 'implement') {
      props.onTabChange('decisions')
    }
  }, [props, resource.data])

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

  const startImplementation = async (): Promise<void> => {
    setStartingImplementation(true)
    setImplementationError(null)
    try {
      const result = await apiPost<{ agentId: string; started: boolean; error?: string }>(
        {
          path: `/api/features/${encodeURIComponent(feature.id)}/start-implementation`,
          body: {},
        },
      )
      props.onAgents()
      writeAgentCenterParams(
        { featureId: feature.id, agentId: result.agentId },
        { replace: true },
      )
      window.dispatchEvent(new HashChangeEvent('hashchange'))
      resource.refresh()
      void mutateAgents()
      if (result.error) setImplementationError(result.error)
    } catch (cause) {
      setImplementationError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setStartingImplementation(false)
    }
  }
  const feature = detail.feature
  const isDraft = detail.summary.status === 'draft'
  const visibleTabs = FEATURE_TABS.filter((tab) => !(isDraft && tab.id === 'implement'))
  const reviewApproval = (): void => {
    props.onTabChange('summary')
    window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent('ac:open-details'))
      window.setTimeout(() => {
        document.getElementById('human-approval')?.scrollIntoView({ block: 'start' })
      }, 150)
    }, 100)
  }
  const blockingErrors = detail.validation.errors
  const removeFeature = async (): Promise<void> => {
    if (!removalPreview) return
    setRemoving(true)
    setRemoveError(null)
    try {
      await apiDelete<{ removedFeatureId: string }>({
        path: `/api/features/${encodeURIComponent(feature.id)}`,
        body: { confirm: true, featureId: feature.id, revision: removalPreview.revision },
      })
      setRemoveOpen(false)
      props.onRemoved()
    } catch (error) {
      setRemoveError(error instanceof Error ? error.message : String(error))
      void refreshRemoval()
    } finally {
      setRemoving(false)
    }
  }

  const rubricComplete =
    detail.rubrics.length === 0 || detail.rubrics.every((rubric) => rubric.approved)
  const proposedDecisions = detail.decisions.filter(
    (decision) => decision.effectiveStatus === 'proposed',
  )
  const decisionComplete = proposedDecisions.length === 0
  const pendingRubrics = detail.rubrics.filter((rubric) => !rubric.approved)
  const tasksComplete =
    detail.progress.total > 0 && detail.progress.verified === detail.progress.total
  const tabStatus: Record<FeatureTab, { detail: string; complete: boolean }> = {
    summary: {
      detail: detail.sectionApprovals.some(
        (approval) =>
          approval.section === 'summary' && approval.planVersion === detail.planVersion,
      )
        ? 'Approved'
        : 'Approval pending',
      complete: detail.sectionApprovals.some(
        (approval) =>
          approval.section === 'summary' && approval.planVersion === detail.planVersion,
      ),
    },
    flow: {
      detail: `${feature.flows.length} flow${feature.flows.length === 1 ? '' : 's'}`,
      complete: detail.sectionApprovals.some(
        (approval) =>
          approval.section === 'flow' && approval.planVersion === detail.planVersion,
      ),
    },
    architecture: {
      detail: `${detail.repository?.plannedFiles.length ?? 0} files`,
      complete: detail.sectionApprovals.some(
        (approval) =>
          approval.section === 'architecture' &&
          approval.planVersion === detail.planVersion,
      ),
    },
    tasks: {
      detail: `${detail.progress.total} task${detail.progress.total === 1 ? '' : 's'}`,
      complete: detail.sectionApprovals.some(
        (approval) =>
          approval.section === 'tasks' && approval.planVersion === detail.planVersion,
      ),
    },
    implement: {
      detail:
        detail.progress.total === 0
          ? 'No tasks'
          : `${detail.progress.verified}/${detail.progress.total} verified`,
      complete: tasksComplete,
    },
    rubrics: {
      detail:
        detail.rubrics.length === 0
          ? 'No rubrics'
          : `${detail.rubrics.filter((rubric) => rubric.approved).length}/${detail.rubrics.length} approved`,
      complete: rubricComplete,
    },
    evals: {
      detail:
        detail.evaluations.length + detail.productionEvaluations.length === 0
          ? 'No evaluations'
          : `${detail.evaluations.length + detail.productionEvaluations.length} planned`,
      complete: detail.sectionApprovals.some(
        (approval) =>
          approval.section === 'evals' && approval.planVersion === detail.planVersion,
      ),
    },
    decisions: {
      detail:
        detail.decisions.length === 0
          ? 'No decisions'
          : proposedDecisions.length === 0
            ? 'All approved'
            : `${proposedDecisions.length} proposed`,
      complete: decisionComplete,
    },
  }
  const completedSections = visibleTabs.filter((tab) => tabStatus[tab.id].complete).length

  const footer: Record<
    FeatureTab,
    {
      section?: 'summary' | 'flow' | 'architecture' | 'tasks' | 'evals'
      label?: string
      prompt: string
      status?: string
      previous?: FeatureTab
      next?: FeatureTab
    }
  > = {
    summary: {
      section: 'summary',
      label: 'Summary',
      prompt: 'Confirm the summary is correct for this plan.',
      next: 'flow',
    },
    flow: {
      section: 'flow',
      label: 'Flow',
      prompt: 'Confirm the flow is correct for this plan.',
      previous: 'summary',
      next: 'architecture',
    },
    architecture: {
      section: 'architecture',
      label: 'Architecture',
      prompt: 'Confirm the planned architecture is correct for this plan.',
      previous: 'flow',
      next: 'tasks',
    },
    tasks: {
      section: 'tasks',
      label: 'Tasks',
      prompt: 'Confirm the task plan is correct for this plan.',
      previous: 'architecture',
      next: 'rubrics',
    },
    rubrics: {
      prompt: rubricComplete ? '' : 'Review each rubric and record its human approval.',
      status: tabStatus.rubrics.detail,
      previous: 'tasks',
      next: 'evals',
    },
    evals: {
      section: 'evals',
      label: 'Evals',
      prompt: 'Approve the evaluation definitions for this plan.',
      previous: 'rubrics',
      next: 'decisions',
    },
    decisions: {
      prompt: decisionComplete
        ? ''
        : 'Approve each proposed decision before implementation.',
      status: tabStatus.decisions.detail,
      previous: 'evals',
      ...(isDraft ? {} : { next: 'implement' as const }),
    },
    implement: {
      prompt: 'Verify each task to complete the feature.',
      status: tabStatus.implement.detail,
      previous: 'decisions',
    },
  }
  const activeFooter = footer[props.tab]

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
              onClick={() => {
                setRenameValue(feature.title)
                setRenameError(null)
                setRenameOpen(true)
              }}
            >
              <PencilIcon aria-hidden='true' />
            </Button>
          </div>
          <p className='mt-1 max-w-3xl text-sm text-pretty text-muted-foreground'>
            {feature.description}
          </p>
        </div>
        <div className='flex w-fit shrink-0 flex-wrap items-center gap-2'>
          {canStartImplementation ? (
            <Button
              size='sm'
              className='h-7 gap-1.5 px-2.5 text-[0.8rem]'
              disabled={startingImplementation}
              onClick={() => void startImplementation()}
            >
              <PlayIcon aria-hidden='true' className='size-3.5' />
              {startingImplementation ? 'Starting…' : 'Start Implementation'}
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
          <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
            <DialogTrigger asChild>
              <Button variant='outline' size='sm'>
                <SettingsIcon data-icon='inline-start' />
                Settings
              </Button>
            </DialogTrigger>
            <DialogContent className='sm:max-w-md'>
              <DialogHeader>
                <DialogTitle>Feature settings</DialogTitle>
                <DialogDescription>
                  Inspect feature metadata, or remove the feature and its local state.
                </DialogDescription>
              </DialogHeader>

              <dl className='grid grid-cols-[110px_minmax(0,1fr)] gap-x-3 gap-y-2 border border-border bg-muted/20 p-3 text-xs'>
                <dt className='text-muted-foreground'>Feature</dt>
                <dd className='truncate font-mono'>{feature.id}</dd>
                <dt className='text-muted-foreground'>Status</dt>
                <dd>
                  <StatusBadge status={detail.summary.status} />
                </dd>
                <dt className='text-muted-foreground'>Plan</dt>
                <dd className='truncate font-mono'>{detail.planVersion}</dd>
                <dt className='text-muted-foreground'>State revision</dt>
                <dd className='font-mono'>{detail.stateRevision}</dd>
                <dt className='text-muted-foreground'>Owners</dt>
                <dd>{detail.summary.owners.join(', ') || '—'}</dd>
              </dl>

              <div className='border border-destructive/30 p-3'>
                <h3 className='text-sm font-medium text-destructive'>Danger zone</h3>
                <p className='mt-1 text-xs text-muted-foreground'>
                  Removing the feature deletes its definitions, local execution state,
                  branches, and worktrees. This cannot be undone from Agent Center.
                </p>
                <Button
                  variant='outline'
                  size='sm'
                  className='mt-3 text-destructive hover:bg-destructive/10 hover:text-destructive'
                  onClick={() => {
                    setSettingsOpen(false)
                    setRemoveOpen(true)
                  }}
                >
                  <Trash2Icon data-icon='inline-start' />
                  Remove feature
                </Button>
              </div>

              <DialogFooter>
                <DialogClose asChild>
                  <Button variant='outline'>Close</Button>
                </DialogClose>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <Dialog
            open={renameOpen}
            onOpenChange={(open) => {
              setRenameOpen(open)
              if (!open) setRenameError(null)
            }}
          >
            <DialogContent className='sm:max-w-md'>
              <DialogHeader>
                <DialogTitle>Rename feature</DialogTitle>
                <DialogDescription>
                  The name is stored in the feature definition. Renaming changes the plan
                  version, so any current approval becomes stale and must be renewed.
                </DialogDescription>
              </DialogHeader>
              <Field>
                <FieldLabel htmlFor='rename-feature-title'>Feature name</FieldLabel>
                <Input
                  id='rename-feature-title'
                  value={renameValue}
                  onChange={(event) => setRenameValue(event.target.value)}
                  maxLength={160}
                  autoFocus
                  disabled={renameBusy}
                />
                <FieldDescription>
                  Use the name the plan now describes, not the provisional name from the
                  brief.
                </FieldDescription>
              </Field>
              {renameError ? (
                <Alert variant='destructive'>
                  <AlertTitle>Rename failed</AlertTitle>
                  <AlertDescription>{renameError}</AlertDescription>
                </Alert>
              ) : null}
              <DialogFooter>
                <Button
                  type='button'
                  variant='ghost'
                  disabled={renameBusy}
                  onClick={() => setRenameOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  type='button'
                  disabled={
                    renameBusy ||
                    !renameValue.trim() ||
                    renameValue.trim() === feature.title
                  }
                  onClick={() => {
                    const title = renameValue.trim()
                    setRenameBusy(true)
                    setRenameError(null)
                    void apiPost({
                      path: `/api/features/${encodeURIComponent(feature.id)}/title`,
                      body: { title },
                    })
                      .then(() => {
                        setRenameOpen(false)
                        props.onRefresh()
                        resource.refresh()
                      })
                      .catch((cause: unknown) => {
                        setRenameError(
                          cause instanceof Error ? cause.message : String(cause),
                        )
                      })
                      .finally(() => setRenameBusy(false))
                  }}
                >
                  {renameBusy ? 'Saving…' : 'Save name'}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <AlertDialog
            open={removeOpen}
            onOpenChange={(open) => {
              setRemoveOpen(open)
              if (!open) {
                setRemoveError(null)
                setSettingsOpen(true)
              }
            }}
          >
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogMedia className='text-destructive'>
                  <Trash2Icon />
                </AlertDialogMedia>
                <AlertDialogTitle>Remove {feature.title}?</AlertDialogTitle>
                <AlertDialogDescription>
                  This permanently deletes{' '}
                  <span className='font-mono'>features/{feature.id}</span>, its local
                  state, the listed branches and worktrees, and all uncommitted work in
                  those worktrees. Commits listed below exist on these branches but not on
                  local main. They may become inaccessible after deletion.
                </AlertDialogDescription>
              </AlertDialogHeader>
              {previewLoading ? (
                <p role='status'>Checking branches and worktrees…</p>
              ) : previewError ? (
                <p role='alert' className='text-sm text-destructive'>
                  {previewError instanceof Error
                    ? previewError.message
                    : String(previewError)}
                </p>
              ) : removalPreview ? (
                <div className='flex max-h-64 flex-col gap-3 overflow-auto text-sm'>
                  <div>
                    <strong>Branches</strong>
                    {removalPreview.branches.length === 0 ? (
                      <p className='text-muted-foreground'>No local feature branches.</p>
                    ) : (
                      <ul className='flex flex-col gap-2'>
                        {removalPreview.branches.map((branch) => (
                          <li key={branch.name}>
                            <span className='break-all font-mono'>{branch.name}</span>
                            {branch.unmergedCommits === null ? (
                              <p className='text-destructive'>
                                Local main is unavailable; unmerged commits cannot be
                                determined.
                              </p>
                            ) : branch.unmergedCommits.length ? (
                              <>
                                <p>Unmerged commits:</p>
                                <ul className='pl-4 text-muted-foreground'>
                                  {branch.unmergedCommits.map((commit) => (
                                    <li key={commit}>{commit}</li>
                                  ))}
                                </ul>
                                <p>Changed files:</p>
                                <ul className='pl-4 text-muted-foreground'>
                                  {branch.changedFiles?.map((file) => (
                                    <li key={file} className='break-all font-mono'>
                                      {file}
                                    </li>
                                  ))}
                                </ul>
                              </>
                            ) : (
                              <p className='text-muted-foreground'>
                                No commits unique to this branch relative to local main.
                              </p>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div>
                    <strong>Worktrees</strong>
                    {removalPreview.worktrees.length === 0 ? (
                      <p className='text-muted-foreground'>No feature worktrees.</p>
                    ) : (
                      <ul className='flex flex-col gap-2'>
                        {removalPreview.worktrees.map((worktree) => (
                          <li key={worktree.path}>
                            <span className='break-all font-mono'>{worktree.path}</span>
                            {worktree.changes.length ? (
                              <ul className='pl-4 text-muted-foreground'>
                                {worktree.changes.map((change, index) => (
                                  <li
                                    key={`${index}-${change}`}
                                    className='break-all font-mono'
                                  >
                                    {change}
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <p className='text-muted-foreground'>
                                No tracked or untracked changes.
                              </p>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <p className='text-muted-foreground'>
                    Ignored files in these worktrees will also be deleted. Changes already
                    on local main are retained.
                  </p>
                </div>
              ) : null}
              {removeError ? (
                <p className='text-sm text-destructive' role='alert'>
                  {removeError}
                </p>
              ) : null}
              <AlertDialogFooter>
                <AlertDialogCancel disabled={removing}>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  variant='destructive'
                  disabled={
                    removing ||
                    previewLoading ||
                    previewRefreshing ||
                    Boolean(previewError) ||
                    !removalPreview
                  }
                  onClick={(event) => {
                    event.preventDefault()
                    void removeFeature()
                  }}
                >
                  {removing ? 'Removing…' : 'Remove feature'}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </header>

      {detail.summary.approval.stale || blockingErrors.length > 0 ? (
        <div className='flex flex-col gap-3'>
          {detail.summary.approval.stale ? (
            <Alert variant='destructive'>
              <AlertTitle>Plan changed after approval</AlertTitle>
              <AlertDescription>
                <p>
                  The current plan <span className='font-mono'>{detail.planVersion}</span>{' '}
                  is not approved. Approving it accepts the current planning record,
                  including:
                </p>
                {detail.summary.approval.changedSections.length > 0 ? (
                  <ul className='mt-2 list-disc pl-4'>
                    {detail.summary.approval.changedSections.map((section) => (
                      <li key={section}>
                        <strong>{section}</strong>
                        {changedSectionDescriptions[section]
                          ? ` — ${changedSectionDescriptions[section]}`
                          : ''}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className='mt-2'>
                    The plan content changed since the last approval. Review the whole
                    plan.
                  </p>
                )}
                <p className='mt-2'>
                  Approval does not approve the existing T-02 or T-03 implementation by
                  itself. Those tasks were claimed under an older plan and must be
                  reworked or re-claimed under the current plan before review.
                </p>
              </AlertDescription>
              <AlertAction>
                <Button variant='outline' size='sm' onClick={reviewApproval}>
                  Review approval
                </Button>
              </AlertAction>
            </Alert>
          ) : null}
          {blockingErrors.length > 0 ? (
            <Alert variant='destructive'>
              <AlertTitle>
                {blockingErrors.length} issue{blockingErrors.length === 1 ? '' : 's'}{' '}
                blocking verification
              </AlertTitle>
              <AlertDescription>
                <ul className='flex list-disc flex-col gap-2 pl-4'>
                  {blockingErrors.slice(0, 3).map((error) => (
                    <li key={`${error.code}-${error.entityId ?? error.message}`}>
                      <div>{findingExplanation(error)}</div>
                      <div className='mt-0.5 font-mono text-[11px] opacity-80'>
                        {error.code}
                      </div>
                    </li>
                  ))}
                </ul>
                <p className='mt-2'>
                  Next: approve the current plan, then rework or re-claim the affected
                  tasks and re-run verification against the new plan version.
                </p>
              </AlertDescription>
              <AlertAction>
                <Button
                  variant='outline'
                  size='sm'
                  onClick={() => props.onTabChange('summary')}
                >
                  Review in Summary
                </Button>
              </AlertAction>
            </Alert>
          ) : null}
        </div>
      ) : null}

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
            <MotionConfig reducedMotion='user'>
              <LayoutGroup id='feature-detail-tabs'>
                <div className='w-full overflow-x-auto overflow-y-hidden'>
                  <TabsList
                    variant='pill'
                    className='h-auto w-max min-w-full justify-start'
                  >
                    {visibleTabs.map((tab) => (
                      <TabsTrigger
                        key={tab.id}
                        value={tab.id}
                        className='group/tab relative h-auto min-h-12 min-w-max flex-1 rounded-lg border-transparent px-3 py-2 data-active:border-transparent data-active:bg-transparent focus-visible:border-transparent focus-visible:ring-0 focus-visible:outline-none dark:data-active:border-transparent dark:data-active:bg-transparent'
                      >
                        {props.tab === tab.id ? (
                          <motion.span
                            layoutId='selected-tab'
                            className='pointer-events-none absolute inset-0 rounded-lg bg-secondary shadow-sm'
                            initial={false}
                            transition={{ duration: 0.18, ease: 'easeInOut' }}
                            aria-hidden='true'
                          />
                        ) : null}
                        <span className='relative z-10 flex flex-col items-start gap-0.5'>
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
              </LayoutGroup>
            </MotionConfig>
          </div>
        </div>
        <TabsContent value={props.tab} className='mt-6'>
          <Suspense fallback={<TabLoadingSkeleton tab={props.tab} />}>
            {props.tab === 'summary' ? (
              <SummaryTab
                detail={detail}
                onRefresh={resource.refresh}
                onOpenTasks={props.onOpenTasks}
              />
            ) : null}
            {props.tab === 'flow' ? <FlowTab detail={detail} /> : null}
            {props.tab === 'architecture' ? (
              <ArchitectureTab detail={detail} onRefresh={resource.refresh} />
            ) : null}
            {props.tab === 'tasks' ? (
              <TasksTab
                detail={detail}
                filter={props.taskFilter}
                taskId={props.taskId}
                onClearFilter={() => props.onOpenTasks()}
                onRefresh={resource.refresh}
                onAgents={props.onAgents}
              />
            ) : null}
            {props.tab === 'rubrics' ? (
              <RubricsTab
                detail={detail}
                onRefresh={resource.refresh}
                onNext={() => props.onTabChange('evals')}
              />
            ) : null}
            {props.tab === 'evals' ? (
              <EvalsTab detail={detail} onRefresh={resource.refresh} />
            ) : null}
            {props.tab === 'decisions' ? (
              <DecisionsTab
                detail={detail}
                onRefresh={resource.refresh}
                onNext={() => {
                  if (!isDraft) props.onTabChange('implement')
                }}
              />
            ) : null}
            {props.tab === 'implement' && !isDraft ? (
              <ImplementTab
                detail={detail}
                taskId={props.taskId}
                onTaskChange={props.onReviewTaskChange}
                onOpenTask={(taskId) =>
                  props.onOpenTasks(`task=${encodeURIComponent(taskId)}`)
                }
                onOpenEvaluations={() => props.onTabChange('evals')}
              />
            ) : null}
          </Suspense>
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
