import { useState } from 'react'
import { Button } from '../../../../components/ui/button'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import { Section } from '../../../../components/ui/Ui'
import { apiPost } from '../../../../utils/api/api/api'
import { TaskDetails } from '../../../../components/plan/TaskDetails/TaskDetails'
import type { FeatureDetailView } from '../../../../core/presentation/buildFeatureViews/buildFeatureViews'

export function TasksTab(props: {
  detail: FeatureDetailView
  filter?: 'ready' | 'blocked'
  taskId?: string
  onClearFilter: () => void
  onRefresh: () => void
  onAgents: () => void
}) {
  const [starting, setStarting] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const launch = async (taskId: string): Promise<void> => {
    setStarting(taskId)
    setError(null)
    try {
      await apiPost({
        path: `/api/features/${encodeURIComponent(props.detail.feature.id)}/tasks/${encodeURIComponent(taskId)}/launch`,
        body: {},
      })
      props.onRefresh()
      props.onAgents()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
      props.onRefresh()
    } finally {
      setStarting(null)
    }
  }
  return (
    <div className='flex flex-col gap-4'>
      {props.detail.tasks.some((task) => task.ready) ? (
        <Section title='Start implementation'>
          <div className='flex flex-col gap-2'>
            {props.detail.tasks
              .filter((task) => task.ready)
              .map((task) => (
                <div
                  key={task.task.id}
                  className='flex items-center justify-between gap-3'
                >
                  <span>
                    {task.task.id} · {task.task.title}
                  </span>
                  <Button
                    size='sm'
                    disabled={starting !== null}
                    onClick={() => void launch(task.task.id)}
                  >
                    {starting === task.task.id ? 'Starting…' : 'Implement'}
                  </Button>
                </div>
              ))}
            {error ? <ErrorMessage message={error} /> : null}
          </div>
        </Section>
      ) : null}
      <TaskDetails
        data={props.detail}
        filter={props.filter}
        taskId={props.taskId}
        onClearFilter={props.onClearFilter}
      />
    </div>
  )
}
