import { ExternalLinkIcon, ListChecksIcon } from 'lucide-react'
import { useEffect, useState } from 'react'

import type { FeatureDetailView } from '../../../../core/presentation/buildFeatureViews/buildFeatureViews'
import { Button } from '../../../../components/ui/button'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../../components/ui/tabs'
import { EmptyState, Section, TaskStatusBadge } from '../../../../components/ui/Ui'
import { TaskReviewSteps } from './TaskReviewSteps/TaskReviewSteps'
import { apiPost } from '../../../../utils/api/api/api'

/**
 * Opens a review page in a new tab: Agent Center routes directly, app routes
 * on the local review server once it is ready. Only local addresses are opened.
 */
function useReviewPageOpener() {
  const [opening, setOpening] = useState<string | null>(null)
  const [openError, setOpenError] = useState<string | null>(null)
  const openPage = async (route: string): Promise<void> => {
    setOpenError(null)
    if (
      !route.startsWith('/') ||
      route.startsWith('//') ||
      // Control characters in a route are rejected on purpose.
      // oxlint-disable-next-line no-control-regex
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
  return { opening, openError, openPage }
}

export function ImplementTab(props: {
  detail: FeatureDetailView
  onOpenTask: (taskId: string) => void
  onOpenEvaluations: () => void
  taskId?: string
  onTaskChange: (taskId: string) => void
}) {
  const { opening, openError, openPage } = useReviewPageOpener()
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
                className='min-w-0 max-w-[16rem] justify-start gap-2 rounded-lg px-3 py-2 text-left'
              >
                <span className='min-w-0 truncate'>
                  {task.task.id}: {task.task.title}
                </span>
                <span className='shrink-0'>
                  <TaskStatusBadge status={task.effectiveStatus} />
                </span>
              </TabsTrigger>
            ))}
          </TabsList>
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
              <ErrorMessage size='sm' className='mb-3' message={openError} />
            ) : null}
            {reviewTasks.map((task) => (
              <TabsContent key={task.task.id} value={task.task.id}>
                <TaskReviewSteps
                  detail={props.detail}
                  task={task}
                  opening={opening}
                  onOpenPage={(route) => void openPage(route)}
                  onOpenEvaluations={props.onOpenEvaluations}
                  onOpenTask={props.onOpenTask}
                />
              </TabsContent>
            ))}
          </Section>
        </Tabs>
      )}
    </div>
  )
}
