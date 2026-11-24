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
      'Help me set up or fix this project’s agent-center.config.ts. Inspect the existing project and configuration first. Prefer preview: { npmScript: \'dev\' } when the dev npm script is appropriate; command and args are available for advanced configurations. Ask for any settings you need and verify the result.',
  },
  {
    id: 'dev',
    label: 'Dev or preview command',
    message:
      'Help me set up a dev or preview command for this project. Inspect the project first, prefer preview.npmScript for an npm script, determine what is needed, and verify the configuration.',
  },
] as const

export function SetupProgress(props: {
  issues: ProjectSetupIssue[]
  providerReady: boolean
  canSend: boolean
  onStart: (message: string) => void
}) {
  const completed = checks.filter(
    (check) => !props.issues.some((issue) => issue.id === check.id),
  ).length
  return (
    <section
      aria-label='Setup progress'
      className='flex shrink-0 flex-col gap-3 border-b border-border pb-3'
    >
      <div className='flex items-center justify-between gap-2 text-xs'>
        <h3 className='font-medium'>Setup progress</h3>
        <span className='text-muted-foreground'>
          {completed} of {checks.length} complete
        </span>
      </div>
      <Progress
        value={(completed / checks.length) * 100}
        aria-label='Setup progress'
        aria-valuetext={`${completed} of ${checks.length} complete`}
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
      </ul>
    </section>
  )
}
