import type { ReactNode } from 'react'
import { PlayIcon } from 'lucide-react'

import { BackTitleButton } from '../../../../components/ui/BackTitleButton/BackTitleButton'
import { Button } from '../../../../components/ui/button'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import { Skeleton } from '../../../../components/ui/skeleton'
import { Switch } from '../../../../components/ui/switch'
import { Section } from '../../../../components/ui/Ui'
import { MarkdownView } from '../../../../components/markdown/MarkdownView/MarkdownView'
import type { ScheduledAgentView } from '../../../../schemas/scheduledAgent.schema'
import { formatNextRun } from '../../../jobs/core/formatNextRun/formatNextRun'
import { openConversation } from '../../../conversations/lib/openConversation/openConversation'
import { DEFAULT_SCHEDULED_RUN_MESSAGE } from '../../core/scheduledAgentType/scheduledAgentType'
import { useScheduledAgent } from '../../lib/useScheduledAgent/useScheduledAgent'
import { useScheduledAgentTask } from '../../lib/useScheduledAgents/useScheduledAgents'
import { ScheduledAgentStateBadge } from '../ScheduledAgentStateBadge/ScheduledAgentStateBadge'

const RUN_OUTCOMES = { started: 'Started', skipped: 'Skipped', failed: 'Failed to start' }

const formatAt = (at: string): string =>
  new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

function SettingRow(props: { label: string; children: ReactNode }) {
  return (
    <div className='grid grid-cols-[9rem_1fr] gap-3 py-2 text-sm'>
      <dt className='text-muted-foreground'>{props.label}</dt>
      <dd className='min-w-0 break-words'>{props.children}</dd>
    </div>
  )
}

function ScheduledAgentSettings(props: { view: ScheduledAgentView }) {
  const { view } = props
  return (
    <Section title='Settings'>
      <dl className='flex flex-col divide-y'>
        <SettingRow label='Status'>
          <ScheduledAgentStateBadge state={view.state} />
        </SettingRow>
        <SettingRow label='Schedule'>{view.schedule?.title ?? 'None'}</SettingRow>
        <SettingRow label='Cron'>
          {view.schedule ? <code>{view.schedule.cron}</code> : 'None'}
        </SettingRow>
        <SettingRow label='Next run'>
          {view.state === 'paused'
            ? 'Paused'
            : view.nextAt
              ? formatNextRun({ at: view.nextAt }).text
              : 'No upcoming run'}
        </SettingRow>
        <SettingRow label='First message'>
          {view.schedule?.message ?? DEFAULT_SCHEDULED_RUN_MESSAGE}
        </SettingRow>
        <SettingRow label='Folder'>
          <code>{view.folder}</code>
        </SettingRow>
      </dl>
      {view.problem ? <ErrorMessage size='sm' message={view.problem} /> : null}
    </Section>
  )
}

function ScheduledAgentPrompt(props: { agentId: string }) {
  const { task, loaded, error } = useScheduledAgentTask(props)
  return (
    <Section title='Prompt'>
      {error ? (
        <ErrorMessage size='sm' message={error} />
      ) : !loaded ? (
        <Skeleton className='h-24 w-full' />
      ) : task?.trim() ? (
        <MarkdownView markdown={task} />
      ) : (
        <p className='text-sm text-muted-foreground'>This agent has no TASK.md yet.</p>
      )}
    </Section>
  )
}

function ScheduledAgentRuns(props: { view: ScheduledAgentView }) {
  if (!props.view.runs.length) return null
  return (
    <Section title='Recent runs'>
      <ul className='flex flex-col divide-y'>
        {props.view.runs.map((run) => (
          <li
            key={`${run.at}-${run.outcome}`}
            className='flex items-center gap-3 py-2 text-sm'
          >
            <span className='min-w-0 flex-1 truncate'>{formatAt(run.at)}</span>
            <span className='text-muted-foreground'>{RUN_OUTCOMES[run.outcome]}</span>
            {run.conversationId ? (
              <Button
                variant='link'
                size='xs'
                className='h-auto p-0'
                onClick={() =>
                  openConversation({ conversationId: run.conversationId ?? '' })
                }
              >
                Open
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </Section>
  )
}

/** One Scheduled agent's page in the Scheduled tab: its prompt, settings and runs. */
export function ScheduledAgentDetail(props: { agentId: string; onBack: () => void }) {
  const agent = useScheduledAgent({ agentId: props.agentId })
  const { view } = agent
  const runnable = view?.state === 'on' || view?.state === 'paused'
  return (
    <div className='flex flex-col gap-4'>
      <div className='flex flex-wrap items-center gap-3'>
        <BackTitleButton
          backLabel='Back to scheduled agents'
          title={props.agentId}
          heading='h1'
          onBack={props.onBack}
          titleClassName='font-heading text-lg font-medium'
        />
        <div className='ml-auto flex items-center gap-2'>
          {runnable ? (
            <>
              <Switch
                checked={view.state === 'on'}
                disabled={agent.busy}
                onCheckedChange={(on) => void agent.setPaused(!on)}
                aria-label='Schedule on'
              />
              <Button
                variant='outline'
                size='sm'
                disabled={agent.busy}
                onClick={() =>
                  void agent.runNow().then((conversationId) => {
                    if (conversationId) openConversation({ conversationId })
                  })
                }
              >
                <PlayIcon data-icon='inline-start' />
                Run now
              </Button>
            </>
          ) : null}
        </div>
      </div>
      {agent.error ? <ErrorMessage size='sm' message={agent.error} /> : null}
      {view ? (
        <>
          <ScheduledAgentPrompt agentId={props.agentId} />
          <ScheduledAgentSettings view={view} />
          <ScheduledAgentRuns view={view} />
        </>
      ) : agent.error ? null : (
        <Skeleton className='h-48 w-full rounded-xl' />
      )}
    </div>
  )
}
