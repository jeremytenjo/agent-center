import { ExternalLinkIcon, ListChecksIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { LayoutGroup, MotionConfig, motion } from 'motion/react'

import type { FeatureDetailView } from '../../../core/presentation/buildFeatureViews/buildFeatureViews'
import { Button } from '../../../components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../components/ui/tabs'
import {
  EmptyState,
  EvaluationStatusBadge,
  Section,
  TaskStatusBadge,
} from '../../../components/ui/Ui'
import { EvidenceLink } from './EvalsTab'
import { apiPost } from '../../../utils/api'

export function ImplementTab(props: {
  detail: FeatureDetailView
  onOpenTask: (taskId: string) => void
  onOpenEvaluations: () => void
  taskId?: string
  onTaskChange: (taskId: string) => void
}) {
  const [opening, setOpening] = useState<string | null>(null)
  const [openError, setOpenError] = useState<string | null>(null)
  const openPage = async (route: string): Promise<void> => {
    setOpenError(null)
    if (
      !route.startsWith('/') ||
      route.startsWith('//') ||
      /[\\\u0000-\u001f]/.test(route)
    ) {
      setOpenError('This page route is invalid.')
      return
    }
    const page = window.open('', '_blank')
    if (!page) {
      setOpenError('The browser blocked the new tab. Allow popups and try again.')
      return
    }
    page.opener = null
    setOpening(route)
    try {
      if (route.startsWith('/#/')) {
        page.location.href = `${window.location.origin}${route}`
      } else {
        const result = await apiPost<{ origin: string }>({
          path: '/api/review-pages/prepare',
          body: { target: 'expo' },
        })
        const target = new URL(result.origin)
        if (
          !['localhost', '127.0.0.1', '[::1]'].includes(target.hostname) ||
          target.protocol !== 'http:'
        )
          throw new Error('The review server returned an invalid local address.')
        if (page.closed)
          throw new Error('The new tab was closed before the page was ready.')
        page.location.href = `${target.origin}${route}`
      }
    } catch (error) {
      page.close()
      setOpenError(error instanceof Error ? error.message : String(error))
    } finally {
      setOpening(null)
    }
  }
  const tasks = props.detail.tasks
  const reviewTasks = [...tasks].sort((first, second) =>
    first.task.id.localeCompare(second.task.id, undefined, { numeric: true }),
  )
  const selectedTaskId = reviewTasks.some((task) => task.task.id === props.taskId)
    ? props.taskId
    : reviewTasks[0]?.task.id
  const selectedTask = reviewTasks.find((task) => task.task.id === selectedTaskId)

  useEffect(() => {
    if (selectedTaskId && selectedTaskId !== props.taskId)
      props.onTaskChange(selectedTaskId)
  }, [selectedTaskId, props.taskId, props.onTaskChange])

  return (
    <div className='flex flex-col gap-4'>
      {reviewTasks.length === 0 ? (
        <EmptyState
          icon={<ListChecksIcon />}
          title='No tasks to review'
          body='Tasks appear here once an agent submits them for review.'
        />
      ) : (
        <Tabs value={selectedTaskId} onValueChange={props.onTaskChange} className='gap-4'>
          <MotionConfig reducedMotion='user'>
            <LayoutGroup id='review-task-tabs'>
              <TabsList
                variant='pill'
                aria-label='Review tasks'
                className='h-auto w-full flex-wrap justify-start gap-1 bg-muted'
              >
                {reviewTasks.map((task) => (
                  <TabsTrigger
                    key={task.task.id}
                    value={task.task.id}
                    title={`${task.task.id}: ${task.task.title}`}
                    className='relative min-w-0 max-w-[16rem] justify-start gap-2 rounded-lg border-transparent px-3 py-2 text-left data-active:border-transparent data-active:bg-transparent focus-visible:border-transparent focus-visible:ring-0 focus-visible:outline-none dark:data-active:border-transparent dark:data-active:bg-transparent'
                  >
                    {selectedTaskId === task.task.id ? (
                      <motion.span
                        layoutId='selected-review-task'
                        className='pointer-events-none absolute inset-0 rounded-lg bg-secondary shadow-sm'
                        initial={false}
                        transition={{ duration: 0.18, ease: 'easeInOut' }}
                        aria-hidden='true'
                      />
                    ) : null}
                    <span className='relative z-10 min-w-0 truncate'>
                      {task.task.id}: {task.task.title}
                    </span>
                    <span className='relative z-10 shrink-0'>
                      <TaskStatusBadge status={task.effectiveStatus} />
                    </span>
                  </TabsTrigger>
                ))}
              </TabsList>
            </LayoutGroup>
          </MotionConfig>
          <Section
            title={
              selectedTask
                ? `${selectedTask.task.id}: ${selectedTask.task.title}`
                : 'Task review'
            }
          >
            <p className='mb-3 text-sm text-muted-foreground'>
              {selectedTask?.task.description}
            </p>
            {selectedTask &&
            props.detail.feature.screens.some(
              (screen) =>
                selectedTask.task.screenIds.includes(screen.id) &&
                screen.route &&
                !screen.route.startsWith('/#/'),
            ) ? (
              <div className='mb-3 border border-border bg-muted/20 px-3 py-2 text-xs'>
                <p className='text-muted-foreground'>
                  These pages are auth-guarded. Sign in to the app as a seeded user first;
                  without a session, protected routes redirect to the homepage.
                </p>
                <Button
                  variant='link'
                  size='sm'
                  className='mt-2'
                  disabled={opening !== null}
                  onClick={() => void openPage('/sign-in')}
                >
                  {opening === '/sign-in' ? 'Starting server…' : 'Open app sign-in'}
                  <ExternalLinkIcon data-icon='inline-end' />
                </Button>
              </div>
            ) : null}
            {openError ? (
              <p role='alert' className='mb-3 text-xs text-destructive'>
                {openError}
              </p>
            ) : null}
            {reviewTasks.map((task) => {
              const definition = props.detail.feature.tasks.find(
                (candidate) => candidate.id === task.task.id,
              )
              const acceptanceCriteria = props.detail.feature.acceptanceCriteria.filter(
                (criterion) => definition?.acceptanceCriteria.includes(criterion.id),
              )
              const screens = props.detail.feature.screens.filter((screen) =>
                definition?.screenIds.includes(screen.id),
              )
              const stopPolicy = props.detail.taskStopPolicies[task.task.id]
              const evaluations = props.detail.feature.evaluations.filter((evaluation) =>
                stopPolicy?.requiredEvaluationIds.includes(evaluation.id),
              )
              const evaluationRuns = props.detail.evaluationRuns.filter((run) =>
                evaluations.some((evaluation) => evaluation.id === run.evaluationId),
              )

              return (
                <TabsContent key={task.task.id} value={task.task.id}>
                  <article className='border border-border bg-card'>
                    {task.state.blockedReason ? (
                      <div className='border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-xs text-destructive'>
                        Blocked: {task.state.blockedReason}
                      </div>
                    ) : null}

                    <div className='grid gap-4 p-4'>
                      <div className='flex flex-col gap-2'>
                        <h4 className='text-sm font-medium'>
                          1. Open the page and try the feature
                        </h4>
                        {screens.length === 0 ? (
                          <p className='text-xs text-muted-foreground'>
                            No screens linked.
                          </p>
                        ) : (
                          <ul className='flex flex-col gap-2'>
                            {screens.map((screen) => (
                              <li
                                key={screen.id}
                                className='flex items-center justify-between gap-2'
                              >
                                <span className='text-xs'>
                                  <span className='font-mono text-muted-foreground'>
                                    {screen.id}
                                  </span>{' '}
                                  {screen.title}
                                </span>
                                {screen.route ? (
                                  <Button
                                    variant='outline'
                                    size='sm'
                                    disabled={opening !== null}
                                    onClick={() => void openPage(screen.route!)}
                                  >
                                    {opening === screen.route
                                      ? 'Starting server…'
                                      : `Open ${screen.title}`}
                                    <ExternalLinkIcon data-icon='inline-end' />
                                  </Button>
                                ) : (
                                  <span className='text-xs text-muted-foreground'>
                                    No page link
                                  </span>
                                )}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>

                      <div className='flex flex-col gap-2'>
                        <h4 className='text-sm font-medium'>
                          2. Check these acceptance criteria
                        </h4>
                        {acceptanceCriteria.length === 0 ? (
                          <p className='text-xs text-muted-foreground'>
                            No acceptance criteria linked.
                          </p>
                        ) : (
                          <ul className='flex flex-col gap-2'>
                            {acceptanceCriteria.map((criterion) => (
                              <li key={criterion.id} className='text-xs'>
                                <span className='font-mono text-muted-foreground'>
                                  {criterion.id}
                                </span>{' '}
                                {criterion.description}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>

                    <div className='grid gap-4 p-4'>
                      <div className='flex flex-col gap-2'>
                        <h4 className='text-sm font-medium'>
                          3. Run and record these evaluations
                        </h4>
                        {evaluations.length === 0 ? (
                          <p className='text-xs text-muted-foreground'>
                            No evaluations required.
                          </p>
                        ) : (
                          <ul className='flex flex-col gap-2'>
                            {evaluations.map((evaluation) => (
                              <li key={evaluation.id} className='text-xs'>
                                <span className='font-mono text-muted-foreground'>
                                  {evaluation.id}
                                </span>{' '}
                                {evaluation.title}
                              </li>
                            ))}
                          </ul>
                        )}
                        {evaluations.length > 0 ? (
                          <Button
                            variant='outline'
                            size='sm'
                            className='self-start'
                            onClick={props.onOpenEvaluations}
                          >
                            Open evaluation instructions
                          </Button>
                        ) : null}
                      </div>
                      <div className='flex flex-col gap-2'>
                        <h4 className='text-sm font-medium'>4. Review evidence</h4>
                        {stopPolicy && stopPolicy.requiredEvidence.length > 0 ? (
                          <ul className='flex flex-col gap-1 text-xs text-muted-foreground'>
                            {stopPolicy.requiredEvidence.map((evidence) => (
                              <li key={evidence}>• {evidence}</li>
                            ))}
                          </ul>
                        ) : (
                          <p className='text-xs text-muted-foreground'>
                            No evidence listed.
                          </p>
                        )}
                        {evaluationRuns.length === 0 ? (
                          <p className='text-xs text-muted-foreground'>
                            No evaluation runs recorded yet.
                          </p>
                        ) : (
                          <div className='flex flex-col gap-3'>
                            {evaluationRuns.map((run) => (
                              <div
                                key={run.runId}
                                className='flex flex-col gap-2 rounded-lg border border-border bg-muted/20 p-3'
                              >
                                <div className='flex flex-wrap items-center gap-2'>
                                  <span className='text-xs font-medium'>
                                    {run.evaluationId} ·{' '}
                                    {
                                      evaluations.find(
                                        (evaluation) =>
                                          evaluation.id === run.evaluationId,
                                      )?.title
                                    }
                                  </span>
                                  <EvaluationStatusBadge status={run.result} />
                                  {run.planVersion !== props.detail.planVersion ? (
                                    <span className='text-xs text-muted-foreground'>
                                      Earlier plan: {run.planVersion}
                                    </span>
                                  ) : null}
                                </div>
                                <p className='text-xs text-muted-foreground'>
                                  {run.runId} · {run.evaluatedBy} ·{' '}
                                  {new Date(run.recordedAt).toLocaleString()}
                                </p>
                                {run.evidence.length > 0 ? (
                                  <ul className='flex flex-col gap-1'>
                                    {run.evidence.map((evidence) => (
                                      <li key={evidence.id}>
                                        <EvidenceLink
                                          evidence={evidence}
                                          featureId={props.detail.feature.id}
                                          runId={run.runId}
                                          preview
                                        />
                                      </li>
                                    ))}
                                  </ul>
                                ) : (
                                  <p className='text-xs text-muted-foreground'>
                                    No evidence recorded for this run.
                                  </p>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className='flex flex-wrap items-center justify-between gap-2 px-4 py-3'>
                      <p className='text-sm font-medium'>
                        5. Open the task to review its details and verification status.
                      </p>
                      <Button
                        variant='outline'
                        size='sm'
                        onClick={() => props.onOpenTask(task.task.id)}
                      >
                        Open task {task.task.id}
                      </Button>
                    </div>
                  </article>
                </TabsContent>
              )
            })}
          </Section>
        </Tabs>
      )}
    </div>
  )
}
