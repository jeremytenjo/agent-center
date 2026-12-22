import { useState, type ReactNode } from 'react'

import { useProviderOwner } from '@agent-center/modules/providers/lib/useProviderOwner/useProviderOwner'
import type { QuestionAnswerRecord } from '@agent-center/schemas/agentType.schema'
import { Button } from '@agent-center/components/ui/button'
import {
  SetupProviderConnect,
  type SetupProviderChoice,
} from '../SetupProviderConnect/SetupProviderConnect'
import { SetupStepCard, type SetupStepOption } from '../SetupStepCard/SetupStepCard'

type Way = 'subscription' | 'api-key' | 'agent-cli'

const HOW = 'How should your agents run?'
const WHICH = 'Which subscription?'

/** Grouped by how people pay, not by vendor: what someone already has decides it. */
const ways: (SetupStepOption & { id: Way; providers: SetupProviderChoice[] })[] = [
  {
    id: 'subscription',
    label: 'A subscription',
    description:
      'Claude or ChatGPT, if you already pay for one. You sign in in your browser, with no key to copy.',
    recommended: true,
    providers: ['claude', 'openai'],
  },
  {
    id: 'api-key',
    label: 'An API key',
    description: 'A DeepSeek key. You pay for what your agents use.',
    providers: ['deepseek'],
  },
  {
    id: 'agent-cli',
    label: 'An agent CLI',
    description: 'Antigravity, using the sign-in of its CLI on this computer.',
    providers: ['antigravity'],
  },
]

const providers: Record<SetupProviderChoice, { label: string; description: string }> = {
  claude: { label: 'Claude', description: 'Sign in with your Claude Pro or Max plan.' },
  openai: {
    label: 'ChatGPT',
    description: 'Sign in with your ChatGPT plan through Codex.',
  },
  deepseek: { label: 'DeepSeek', description: 'Paste an API key from DeepSeek.' },
  antigravity: { label: 'Antigravity', description: 'Use the Antigravity CLI sign-in.' },
}

export const providerLabel = (choice: SetupProviderChoice): string =>
  providers[choice].label

/** What connecting a provider does, worded for whoever the connection is saved for. */
export function providerConnectDescription(props: {
  provider: SetupProviderChoice
  owner: string
  target: string
}): string {
  if (props.provider === 'deepseek')
    return `Add a DeepSeek API key for ${props.owner}. It stays local and is never returned to the browser.`
  if (props.provider === 'claude')
    return `Choose a signed-in Claude account or sign in to a new one. Claude becomes the ${props.target} default.`
  if (props.provider === 'antigravity')
    return `Use your Antigravity CLI sign-in to load your models. Antigravity becomes the ${props.target} default.`
  return `Choose a signed-in Codex account or sign in to a new one. ChatGPT becomes the ${props.target} default.`
}

type Step =
  | { kind: 'how' }
  | { kind: 'which'; way: Way }
  | { kind: 'connect'; way: Way; provider: SetupProviderChoice }

/**
 * Connecting an AI provider as a few steps Agent Center asks itself: how the
 * person pays, which subscription if there is a choice, then the sign-in or
 * key. Back returns one step. Used on the Projects page, in the Project setup
 * conversation, and in the provider picker.
 */
export function ProviderSetupSteps(props: {
  onChanged: () => void
  /** Called once connected, with the answers that led there for the record. */
  onConnected: (provider: SetupProviderChoice, answers: QuestionAnswerRecord[]) => void
  autoFocus?: boolean
  /** Extra actions beside Back, such as Set up later. */
  actions?: ReactNode
}) {
  const { owner, target } = useProviderOwner()
  const [step, setStep] = useState<Step>({ kind: 'how' })

  const chooseWay = (id: string): void => {
    const way = ways.find((candidate) => candidate.id === id)
    if (!way) return
    const [only] = way.providers
    if (way.providers.length === 1 && only)
      setStep({ kind: 'connect', way: way.id, provider: only })
    else setStep({ kind: 'which', way: way.id })
  }

  if (step.kind === 'how')
    return (
      <SetupStepCard
        question={HOW}
        options={ways}
        onPick={chooseWay}
        autoFocus={props.autoFocus}
        actions={props.actions}
      />
    )

  const way = ways.find((candidate) => candidate.id === step.way)!
  if (step.kind === 'which')
    return (
      <SetupStepCard
        question={WHICH}
        options={way.providers.map((id) => ({ id, ...providers[id] }))}
        onPick={(id) =>
          setStep({ kind: 'connect', way: way.id, provider: id as SetupProviderChoice })
        }
        onBack={() => setStep({ kind: 'how' })}
        autoFocus
        actions={props.actions}
      />
    )

  const answers: QuestionAnswerRecord[] = [
    { question: HOW, answer: way.label },
    ...(way.providers.length > 1
      ? [{ question: WHICH, answer: providerLabel(step.provider) }]
      : []),
  ]
  return (
    <section
      aria-label={`Connect ${providerLabel(step.provider)}`}
      className='flex flex-col gap-3'
    >
      <div className='flex flex-col gap-0.5'>
        <p className='text-sm font-medium'>Connect {providerLabel(step.provider)}</p>
        <p className='text-xs text-pretty text-muted-foreground'>
          {providerConnectDescription({ provider: step.provider, owner, target })}
        </p>
      </div>
      <SetupProviderConnect
        key={step.provider}
        provider={step.provider}
        owner={owner}
        onChanged={props.onChanged}
        onConnected={() => props.onConnected(step.provider, answers)}
      />
      <div className='flex flex-wrap items-center gap-2'>
        <Button
          type='button'
          size='sm'
          variant='ghost'
          onClick={() =>
            setStep(
              way.providers.length > 1 ? { kind: 'which', way: way.id } : { kind: 'how' },
            )
          }
        >
          Back
        </Button>
        {props.actions}
      </div>
    </section>
  )
}
