import { CheckCircle2Icon, CircleIcon } from 'lucide-react'

import type { ProjectSetupIssue } from '../../../lib/projectSetup/projectSetup'
import { Button } from '../../ui/button'
import { Progress } from '../../ui/progress'

const checks = [
  {
    id: 'git',
    label: 'Git repository',
    message:
      'Help me set up Git for this project. Inspect the project first, initialize a repository if needed, and explain what you did.',
  },
  {
    id: 'config',
    label: 'Project configuration',
    message:
      "Help me set up or fix this project’s agent-center.config.ts. Inspect the existing project and configuration first. Write the file with defineAgentCenterConfig from '@agent-center/schemas/define' so it gets types and editor support. A dev command is optional. Add preview settings only if I ask for a browser preview. Ask for any required settings and verify the result.",
  },
] as const

const providerCheck = { id: 'provider', label: 'AI provider' } as const

export function SetupProgress(props: {
  issues: ProjectSetupIssue[]
  providerReady: boolean
  canSend: boolean
  onStart: (message: string) => void
  onConnect?: () => void
}) {
  const completedChecks = checks.filter(
    (check) => !props.issues.some((issue) => issue.id === check.id),
  ).length
  const completed = completedChecks + (props.providerReady ? 1 : 0)
  const total = checks.length + 1
  return (
    <section
      aria-label='Setup progress'
      className='flex shrink-0 flex-col gap-3 border-b border-border pb-3'
    >
      <div className='flex items-center justify-between gap-2 text-xs'>
        <h3 className='font-medium'>Setup progress</h3>
        <span className='text-muted-foreground'>
          {completed} of {total} complete
        </span>
      </div>
      <Progress
        value={(completed / total) * 100}
        aria-label='Setup progress'
        aria-valuetext={`${completed} of ${total} complete`}
      />
      <ul className='flex flex-col gap-2'>
        {checks.map((check) => {
          const done = !props.issues.some((issue) => issue.id === check.id)
          return (
            <li key={check.id} className='flex items-center gap-2 text-xs'>
              {done ? (
                <CheckCircle2Icon
                  aria-hidden='true'
                  className='size-4 shrink-0 text-success'
                />
              ) : (
                <CircleIcon
                  aria-hidden='true'
                  className='size-4 shrink-0 text-muted-foreground'
                />
              )}
              <span className='min-w-0 flex-1'>{check.label}</span>
              <span className='sr-only'>{done ? 'Complete' : 'Incomplete'}</span>
              {!done && props.providerReady ? (
                <Button
                  type='button'
                  variant='outline'
                  size='sm'
                  aria-label={`Start ${check.label}`}
                  disabled={!props.canSend}
                  onClick={() => props.onStart(check.message)}
                >
                  Start
                </Button>
              ) : null}
            </li>
          )
        })}
        <li key={providerCheck.id} className='flex items-center gap-2 text-xs'>
          {props.providerReady ? (
            <CheckCircle2Icon
              aria-hidden='true'
              className='size-4 shrink-0 text-success'
            />
          ) : (
            <CircleIcon
              aria-hidden='true'
              className='size-4 shrink-0 text-muted-foreground'
            />
          )}
          <span className='min-w-0 flex-1'>{providerCheck.label}</span>
          <span className='sr-only'>
            {props.providerReady ? 'Complete' : 'Incomplete'}
          </span>
        </li>
      </ul>
      {props.onConnect && !props.providerReady ? (
        <div className='flex flex-wrap items-center gap-2'>
          <Button size='sm' onClick={props.onConnect}>
            Connect an AI provider
          </Button>
          <Button
            size='sm'
            variant='ghost'
            onClick={() =>
              window.dispatchEvent(
                new CustomEvent('workspace-show-panel', { detail: 'files' }),
              )
            }
          >
            Browse files
          </Button>
        </div>
      ) : null}
    </section>
  )
}
