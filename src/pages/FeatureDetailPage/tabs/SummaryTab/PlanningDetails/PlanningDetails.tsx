import { ChevronDownIcon } from 'lucide-react'
import { Badge, Section } from '../../../../../components/ui/Ui'
import { Alert, AlertDescription, AlertTitle } from '../../../../../components/ui/alert'
import { Button } from '../../../../../components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../../../../../components/ui/collapsible'
import { Separator } from '../../../../../components/ui/separator'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../../../components/ui/table'
import { BulletList } from '../utils/summaryDetails/summaryDetails'
import type { SummaryReview } from '../useSummaryReview/useSummaryReview'

/** The feature's planning record: users, needs, evidence, requirements, criteria and constraints. */
export function PlanningDetails(props: { review: SummaryReview }) {
  const { feature, taskByCriterion } = props.review
  return (
    <Collapsible>
      <CollapsibleTrigger asChild>
        <Button
          variant='ghost'
          className='group h-auto min-h-12 w-full justify-between gap-3 py-3 text-left whitespace-normal'
        >
          <span>Planning details</span>
          <span className='flex min-w-0 max-w-[60%] items-center gap-3'>
            <span className='text-right text-xs font-normal text-pretty text-muted-foreground'>
              {feature.discovery.targetUsers.length} target users ·{' '}
              {feature.requirements.length} requirements ·{' '}
              {feature.discovery.evidence.length} evidence items
            </span>
            <ChevronDownIcon className='shrink-0 transition-transform group-data-[state=open]:rotate-180' />
          </span>
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className='mb-4 mt-2 flex flex-col gap-4'>
        <div className='grid gap-4 lg:grid-cols-2'>
          <Section title='Target users'>
            <BulletList
              items={feature.discovery.targetUsers}
              empty='No target users recorded.'
            />
          </Section>

          <Section title='User needs'>
            {feature.discovery.userNeeds.length === 0 ? (
              <p className='text-sm text-muted-foreground'>No user needs recorded.</p>
            ) : (
              <ul className='flex flex-col gap-2'>
                {feature.discovery.userNeeds.map((need) => (
                  <li
                    key={need.id}
                    className='rounded-lg border border-border bg-muted/20 px-3 py-2'
                  >
                    <div className='text-sm font-medium'>
                      {need.id} · {need.role ?? 'user'}
                    </div>
                    <div className='text-sm text-muted-foreground'>
                      {need.description}
                    </div>
                    {need.painPoint ? (
                      <div className='mt-1 text-xs text-muted-foreground'>
                        Pain: {need.painPoint}
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>

        <div className='grid gap-4 lg:grid-cols-2'>
          <Section
            title='Evidence'
            action={
              <Badge tone={feature.discovery.evidence.length ? 'good' : 'warn'}>
                {feature.discovery.evidence.length} item(s)
              </Badge>
            }
          >
            <p className='mb-3 text-xs text-muted-foreground'>
              Evidence is what was actually observed. Technical repository observations
              are not customer research.
            </p>
            {feature.discovery.evidence.length === 0 ? (
              <Alert className='border-warning/30 bg-warning/10'>
                <AlertTitle>No evidence recorded</AlertTitle>
                <AlertDescription>
                  Do not present assumptions as validated facts.
                </AlertDescription>
              </Alert>
            ) : (
              <ul className='flex flex-col gap-2'>
                {feature.discovery.evidence.map((evidence) => (
                  <li
                    key={evidence.id}
                    className='rounded-lg border border-border bg-muted/20 px-3 py-2'
                  >
                    <div className='text-sm font-medium'>
                      {evidence.id} · {evidence.type}
                    </div>
                    <div className='text-sm text-muted-foreground'>
                      {evidence.description}
                    </div>
                    <div className='mt-1 text-xs text-muted-foreground/70'>
                      {evidence.source}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section
            title='Other assumptions'
            action={
              <Badge
                tone={
                  feature.discovery.assumptions.some(
                    (assumption) =>
                      assumption.status === 'unvalidated' &&
                      assumption.impact !== 'critical',
                  )
                    ? 'warn'
                    : 'neutral'
                }
              >
                {
                  feature.discovery.assumptions.filter(
                    (assumption) => assumption.impact !== 'critical',
                  ).length
                }{' '}
                item(s)
              </Badge>
            }
          >
            {feature.discovery.assumptions.every(
              (assumption) => assumption.impact === 'critical',
            ) ? (
              <p className='text-sm text-muted-foreground'>
                All critical assumptions are shown in Attention needed.
              </p>
            ) : (
              <ul className='flex flex-col gap-2'>
                {feature.discovery.assumptions
                  .filter((assumption) => assumption.impact !== 'critical')
                  .map((assumption) => (
                    <li
                      key={assumption.id}
                      className='flex items-start justify-between gap-3 rounded-lg border border-border bg-muted/20 px-3 py-2'
                    >
                      <div>
                        <div className='text-sm font-medium'>
                          {assumption.id} · {assumption.impact}
                        </div>
                        <div className='text-sm text-muted-foreground'>
                          {assumption.description}
                        </div>
                      </div>
                      <Badge
                        tone={
                          assumption.status === 'validated'
                            ? 'good'
                            : assumption.status === 'invalidated'
                              ? 'bad'
                              : assumption.impact === 'critical'
                                ? 'warn'
                                : 'neutral'
                        }
                      >
                        {assumption.status}
                      </Badge>
                    </li>
                  ))}
              </ul>
            )}
          </Section>
        </div>

        <Section
          title='Requirements'
          action={<Badge>{feature.requirements.length}</Badge>}
        >
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>ID</TableHead>
                <TableHead>Requirement</TableHead>
                <TableHead>Priority</TableHead>
                <TableHead>User needs</TableHead>
                <TableHead>Acceptance criteria</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {feature.requirements.map((requirement) => {
                const criteria = feature.acceptanceCriteria.filter((criterion) =>
                  criterion.requirementIds.includes(requirement.id),
                )
                return (
                  <TableRow key={requirement.id}>
                    <TableCell className='font-mono text-xs'>{requirement.id}</TableCell>
                    <TableCell className='whitespace-normal'>
                      <div className='font-medium'>{requirement.title}</div>
                      <div className='text-xs text-muted-foreground'>
                        {requirement.description}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge tone={requirement.priority === 'must' ? 'warn' : 'neutral'}>
                        {requirement.priority}
                      </Badge>
                    </TableCell>
                    <TableCell className='font-mono text-xs'>
                      {requirement.userNeedIds.join(', ') || '—'}
                    </TableCell>
                    <TableCell className='font-mono text-xs'>
                      {criteria.map((criterion) => criterion.id).join(', ') || '—'}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </Section>

        <Section
          title='Acceptance criteria'
          action={<Badge>{feature.acceptanceCriteria.length}</Badge>}
        >
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>ID</TableHead>
                <TableHead>Criterion</TableHead>
                <TableHead>Requirements</TableHead>
                <TableHead>Tasks</TableHead>
                <TableHead>Verification</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {feature.acceptanceCriteria.map((criterion) => (
                <TableRow key={criterion.id}>
                  <TableCell className='font-mono text-xs'>{criterion.id}</TableCell>
                  <TableCell className='whitespace-normal'>
                    {criterion.description}
                  </TableCell>
                  <TableCell className='font-mono text-xs'>
                    {criterion.requirementIds.join(', ') || '—'}
                  </TableCell>
                  <TableCell className='font-mono text-xs'>
                    {taskByCriterion.get(criterion.id)?.join(', ') || 'unassigned'}
                  </TableCell>
                  <TableCell className='whitespace-normal text-xs text-muted-foreground'>
                    {criterion.verification?.method ??
                      criterion.verification?.type ??
                      '—'}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Section>

        <div className='grid gap-4 lg:grid-cols-2'>
          <Section
            title='Success metrics'
            action={<Badge>{feature.discovery.successMetrics.length}</Badge>}
          >
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>ID</TableHead>
                  <TableHead>Metric</TableHead>
                  <TableHead>Target</TableHead>
                  <TableHead>Measurement</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {feature.discovery.successMetrics.map((metric) => (
                  <TableRow key={metric.id}>
                    <TableCell className='font-mono text-xs'>{metric.id}</TableCell>
                    <TableCell className='whitespace-normal'>
                      <div className='font-medium'>{metric.name}</div>
                      <div className='text-xs text-muted-foreground'>
                        {metric.description}
                      </div>
                    </TableCell>
                    <TableCell>{metric.target ?? '—'}</TableCell>
                    <TableCell className='whitespace-normal text-xs text-muted-foreground'>
                      {metric.measurement ?? '—'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Section>

          <Section title='Non-goals and constraints'>
            <h3 className='mb-2 text-xs font-medium text-muted-foreground'>
              Explicit non-goals
            </h3>
            <BulletList items={feature.discovery.nonGoals} />
            <Separator className='my-4' />
            <h3 className='mb-2 text-xs font-medium text-muted-foreground'>
              Constraints
            </h3>
            <BulletList
              items={[
                ...new Set([
                  ...feature.discovery.constraints,
                  ...feature.repositoryConstraints,
                ]),
              ]}
            />
          </Section>
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
