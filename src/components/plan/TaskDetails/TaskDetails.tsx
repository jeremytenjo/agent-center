import type { FeatureDetailView } from '@agent-center/core/presentation/buildFeatureViews/buildFeatureViews'
import { Button } from '@agent-center/components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@agent-center/components/ui/collapsible'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@agent-center/components/ui/table'
import { Badge, Section, TaskStatusBadge } from '@agent-center/components/ui/Ui'

export function TaskDetails(props: {
  data: FeatureDetailView
  filter?: 'ready' | 'blocked'
  taskId?: string
  onClearFilter: () => void
}) {
  const tasks = props.data.tasks.filter((task) =>
    props.taskId
      ? task.task.id === props.taskId
      : props.filter === 'ready'
        ? task.ready
        : props.filter === 'blocked'
          ? task.effectiveStatus === 'blocked'
          : true,
  )
  const contracts = tasks
    .map((task) => ({ task, policy: props.data.taskStopPolicies[task.task.id] }))
    .filter(
      (
        item,
      ): item is {
        task: (typeof tasks)[number]
        policy: NonNullable<typeof item.policy>
      } => item.policy !== undefined,
    )

  return (
    <div className='flex flex-col gap-4'>
      <Section
        title={
          props.taskId
            ? `Task ${props.taskId}`
            : props.filter
              ? `${props.filter === 'ready' ? 'Ready' : 'Blocked'} tasks`
              : 'Task execution state'
        }
        action={
          props.taskId || props.filter ? (
            <Button variant='ghost' size='sm' onClick={props.onClearFilter}>
              Show all tasks
            </Button>
          ) : undefined
        }
      >
        <p className='mb-3 text-sm text-muted-foreground'>
          Completion and verification compare the changed files against each task&apos;s
          writable scope.
        </p>
        {tasks.length === 0 ? (
          <p className='text-sm text-muted-foreground'>No tasks match this view.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Task</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Risk</TableHead>
                <TableHead>Ready</TableHead>
                <TableHead>Parallel</TableHead>
                <TableHead>Owner</TableHead>
                <TableHead>Dependencies</TableHead>
                <TableHead>Files</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tasks.map((task) => (
                <TableRow key={task.task.id}>
                  <TableCell>
                    <span className='font-mono text-xs'>{task.task.id}</span>
                    <div className='text-xs text-muted-foreground'>{task.task.title}</div>
                  </TableCell>
                  <TableCell>
                    <TaskStatusBadge status={task.effectiveStatus} />
                  </TableCell>
                  <TableCell>
                    <Badge
                      tone={
                        props.data.taskStopPolicies[task.task.id]?.risk.level === 'high'
                          ? 'bad'
                          : props.data.taskStopPolicies[task.task.id]?.risk.level ===
                              'medium'
                            ? 'warn'
                            : 'neutral'
                      }
                    >
                      {props.data.taskStopPolicies[task.task.id]?.risk.level ?? '—'}
                    </Badge>
                  </TableCell>
                  <TableCell>{task.ready ? 'yes' : 'no'}</TableCell>
                  <TableCell>{task.parallelizable ? 'yes' : 'no'}</TableCell>
                  <TableCell>{task.state.claimedBy ?? '—'}</TableCell>
                  <TableCell className='font-mono text-xs'>
                    {task.dependencies.map((dependency) => dependency.id).join(', ') ||
                      '—'}
                  </TableCell>
                  <TableCell>{task.task.files.length}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Section>

      {props.data.summary.status !== 'draft' && contracts.length > 0 ? (
        <Section
          title='Task execution contracts'
          action={<Badge>{contracts.length} task(s)</Badge>}
        >
          <p className='mb-3 text-sm text-muted-foreground'>
            Each contract states what ends the task, what evidence is required, and when
            the agent must stop and ask a human.
          </p>
          <div className='flex flex-col gap-2'>
            {contracts.map(({ task, policy }) => (
              <Collapsible key={task.task.id} className='rounded-lg border border-border'>
                <CollapsibleTrigger asChild>
                  <Button
                    variant='ghost'
                    className='h-auto w-full justify-start px-3 py-2 text-left'
                  >
                    <span className='font-mono text-xs'>{task.task.id}</span>
                    <span className='truncate text-sm font-medium'>
                      {task.task.title}
                    </span>
                    <span className='ml-auto flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground'>
                      <Badge
                        tone={
                          policy.risk.level === 'high'
                            ? 'bad'
                            : policy.risk.level === 'medium'
                              ? 'warn'
                              : 'neutral'
                        }
                      >
                        {policy.risk.level} risk
                      </Badge>
                      {policy.requiredEvaluationIds.length} eval(s)
                    </span>
                  </Button>
                </CollapsibleTrigger>
                <CollapsibleContent className='border-t border-border px-3 py-3'>
                  <div className='grid gap-4 lg:grid-cols-2'>
                    <div>
                      <h3 className='mb-1 text-xs font-medium text-muted-foreground'>
                        Finish when
                      </h3>
                      <ul className='flex list-disc flex-col gap-1 pl-4 text-xs'>
                        {policy.finishWhen.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                      <h3 className='mt-3 mb-1 text-xs font-medium text-muted-foreground'>
                        Ask a human when
                      </h3>
                      <ul className='flex list-disc flex-col gap-1 pl-4 text-xs'>
                        {policy.askHumanWhen.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <div className='flex flex-wrap gap-1.5'>
                        <Badge tone='neutral'>plan {policy.planVersion}</Badge>
                        <Badge tone='neutral'>independent review</Badge>
                        {task.state.implementationModel ? (
                          <Badge tone='neutral'>
                            impl {task.state.implementationModel}
                          </Badge>
                        ) : null}
                        {task.state.reviewModel ? (
                          <Badge tone='neutral'>review {task.state.reviewModel}</Badge>
                        ) : null}
                        {policy.risk.requiresModelInversion ? (
                          <Badge tone='bad'>model inversion required</Badge>
                        ) : null}
                      </div>
                      {policy.risk.reasons.length > 0 ? (
                        <div className='mt-2 text-xs text-muted-foreground'>
                          {policy.risk.reasons.join(' ')}
                        </div>
                      ) : null}
                      <h3 className='mt-3 mb-1 text-xs font-medium text-muted-foreground'>
                        Required evaluations
                      </h3>
                      <p className='font-mono text-xs'>
                        {policy.requiredEvaluationIds.join(', ') || 'None declared'}
                      </p>
                      <h3 className='mt-3 mb-1 text-xs font-medium text-muted-foreground'>
                        Required evidence
                      </h3>
                      <p className='text-xs'>
                        {policy.requiredEvidence.join(', ') || 'None declared'}
                      </p>
                      <pre className='mt-3 overflow-x-auto rounded-lg border border-border bg-muted/30 p-2 font-mono text-xs'>
                        {Object.values(policy.commands).join('\n')}
                      </pre>
                    </div>
                  </div>
                </CollapsibleContent>
              </Collapsible>
            ))}
          </div>
        </Section>
      ) : null}
    </div>
  )
}
