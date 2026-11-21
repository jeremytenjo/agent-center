import { useState } from 'react'
import {
  BrainIcon,
  ChevronRightIcon,
  CornerDownLeftIcon,
  SquareTerminalIcon,
} from 'lucide-react'
import { Button } from '../ui/button'
import { cn } from '../../lib/utils'
import type {
  ConversationApproval,
  ConversationQuestion,
} from '../../hooks/useConversation'

export function AgentQuestionCard(props: {
  question: ConversationQuestion
  busy: boolean
  error: string | null
  onAnswer: (answer: unknown) => void
}) {
  const [selected, setSelected] = useState<Record<string, string[]>>({})
  const [custom, setCustom] = useState<Record<string, string>>({})
  const toggle = (
    item: ConversationQuestion['questions'][number],
    label: string,
  ): void => {
    setSelected((current) => {
      const chosen = current[item.id] ?? []
      if (item.multiSelect)
        return {
          ...current,
          [item.id]: chosen.includes(label)
            ? chosen.filter((value) => value !== label)
            : [...chosen, label],
        }
      return { ...current, [item.id]: [label] }
    })
  }
  const submit = (skip: boolean): void => {
    const answers = props.question.questions.map((item) => {
      const text = custom[item.id]?.trim()
      const chosen = skip ? [] : (selected[item.id] ?? [])
      return {
        id: item.id,
        selected: text ? (item.multiSelect ? chosen : []) : chosen,
        ...(text ? { custom: text } : {}),
      }
    })
    props.onAnswer({ answers })
  }
  return (
    <div className='flex flex-col gap-2'>
      <div className='flex items-center gap-1.5 px-1 text-xs text-muted-foreground'>
        <BrainIcon aria-hidden='true' className='size-3.5 shrink-0' />
        <span>
          {props.question.questions.length === 1
            ? 'Question'
            : `${props.question.questions.length} questions`}
        </span>
      </div>
      <div className='flex flex-col gap-3 rounded-xl border border-border border-l-2 border-l-primary bg-card p-3 shadow-sm'>
        {props.question.questions.map((item) => {
          const chosen = selected[item.id] ?? []
          return (
            <div key={item.id} className='flex flex-col gap-2'>
              {item.header ? (
                <p className='text-xs font-medium text-muted-foreground'>{item.header}</p>
              ) : null}
              <p className='text-sm font-medium whitespace-pre-wrap'>{item.question}</p>
              {item.detail ? (
                <pre className='max-h-48 overflow-auto rounded-lg bg-muted/60 px-3 py-2 font-mono text-xs whitespace-pre-wrap break-words'>
                  {item.detail}
                </pre>
              ) : null}
              {item.options?.length ? (
                <div className='flex flex-col gap-1.5'>
                  {item.options.map((option) => (
                    <button
                      key={option.label}
                      type='button'
                      disabled={props.busy}
                      onClick={() => toggle(item, option.label)}
                      className={cn(
                        'flex flex-col items-start gap-0.5 rounded-lg border px-3 py-2 text-left text-sm transition-colors disabled:opacity-50',
                        chosen.includes(option.label)
                          ? 'border-primary bg-primary/10 text-foreground'
                          : 'border-border bg-background hover:bg-muted/60',
                      )}
                    >
                      <span>{option.label}</span>
                      {option.description ? (
                        <span className='text-xs text-muted-foreground'>
                          {option.description}
                        </span>
                      ) : null}
                    </button>
                  ))}
                </div>
              ) : null}
              <textarea
                value={custom[item.id] ?? ''}
                onChange={(event) =>
                  setCustom((current) => ({ ...current, [item.id]: event.target.value }))
                }
                disabled={props.busy}
                rows={1}
                placeholder='Or write your own answer…'
                className='min-h-8 resize-none rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-50'
              />
            </div>
          )
        })}
        <div className='flex flex-wrap items-center gap-2'>
          <Button
            type='button'
            size='sm'
            disabled={props.busy}
            onClick={() => submit(false)}
          >
            Submit answer
          </Button>
          <Button
            type='button'
            size='sm'
            variant='outline'
            disabled={props.busy}
            onClick={() => submit(true)}
          >
            Skip
          </Button>
        </div>
        {props.error ? (
          <p role='alert' className='text-xs text-destructive'>
            {props.error}
          </p>
        ) : null}
      </div>
    </div>
  )
}

export function AgentApprovalCard(props: {
  approval: ConversationApproval
  busy: 'accept' | 'acceptForSession' | 'decline' | null
  error: string | null
  onRespond: (decision: 'accept' | 'acceptForSession' | 'decline') => void
}) {
  const { approval, busy } = props
  return (
    <div className='flex flex-col gap-2'>
      <div className='flex items-center gap-1.5 px-1 text-xs text-muted-foreground'>
        <SquareTerminalIcon aria-hidden='true' className='size-3.5 shrink-0' />
        <span className='min-w-0 truncate'>{approval.title}</span>
        <ChevronRightIcon aria-hidden='true' className='size-3 shrink-0' />
      </div>
      <div className='flex flex-col gap-3 rounded-xl border border-border border-l-2 border-l-primary bg-card p-3 shadow-sm'>
        <p className='text-sm font-medium'>
          {approval.kind === 'command'
            ? 'Run this command?'
            : approval.kind === 'file'
              ? 'Approve these changes?'
              : 'Approve this request?'}
        </p>
        {approval.command ? (
          <pre className='max-h-48 overflow-auto rounded-lg bg-muted/60 px-3 py-2 font-mono text-xs leading-relaxed whitespace-pre-wrap break-words'>
            {approval.command}
          </pre>
        ) : null}
        {approval.cwd ? (
          <p className='text-[11px] text-muted-foreground'>
            In <span className='font-mono break-all'>{approval.cwd}</span>
          </p>
        ) : null}
        <div className='flex flex-wrap items-center gap-2'>
          <Button
            type='button'
            size='sm'
            disabled={Boolean(busy)}
            onClick={() => props.onRespond('accept')}
          >
            {busy === 'accept' ? 'Allowing…' : 'Allow'}
            <CornerDownLeftIcon data-icon='inline-end' />
          </Button>
          <Button
            type='button'
            size='sm'
            variant='outline'
            disabled={Boolean(busy)}
            onClick={() => props.onRespond('acceptForSession')}
          >
            {busy === 'acceptForSession' ? 'Allowing…' : 'Always allow'}
          </Button>
          <Button
            type='button'
            size='sm'
            variant='outline'
            disabled={Boolean(busy)}
            onClick={() => props.onRespond('decline')}
          >
            {busy === 'decline' ? 'Denying…' : 'Deny'}
          </Button>
        </div>
        {props.error ? (
          <p role='alert' className='text-xs text-destructive'>
            {props.error}
          </p>
        ) : null}
      </div>
    </div>
  )
}
