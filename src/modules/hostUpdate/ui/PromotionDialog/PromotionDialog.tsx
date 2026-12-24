import { useEffect, useRef, useState } from 'react'
import { z } from 'zod'
import { apiPost } from '../../../../utils/api/api/api'
import type { PromotionSelection } from '../../../../core/git/previewPromotion/previewPromotion'
import type { HostView } from '../../../../utils/host/desktopBridgeTypes/desktopBridgeTypes'
import { Button } from '../../../../components/ui/button'
import { Input } from '../../../../components/ui/input'
import { Checkbox } from '../../../../components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../components/ui/dialog'

export type PromotionReview = NonNullable<
  Extract<HostView, { available: true }>['promotion']
>

type Candidate = PromotionReview['candidates'][number]

/**
 * Generates a commit message for each draft branch once. A message the person
 * already typed, even an empty one, is never replaced.
 */
function useDraftMessages(props: { candidates: Candidate[] }) {
  const { candidates } = props
  const [messages, setMessages] = useState<Record<string, string>>({})
  const started = useRef(new Set<string>())
  const [errors, setErrors] = useState<Record<string, string>>({})
  useEffect(() => {
    for (const { branch, head, draft, blocked } of candidates) {
      if (!draft || blocked || started.current.has(branch)) continue
      started.current.add(branch)
      void apiPost({
        path: '/api/source-control/promotion-message',
        body: { branch, head, draft },
        schema: z.object({ message: z.string().trim().min(1).max(200) }),
      })
        .then(({ message }) => {
          // Even clearing the field counts as an edit.
          setMessages((current) =>
            current[branch] === undefined ? { ...current, [branch]: message } : current,
          )
        })
        .catch((error: unknown) =>
          setErrors((current) => ({
            ...current,
            [branch]:
              error instanceof Error
                ? error.message.slice(0, 300)
                : 'Couldn’t generate a commit message.',
          })),
        )
    }
  }, [candidates])
  return { messages, setMessages, errors }
}

/** The branch, commits and files a candidate would bring in. */
function CandidateChanges(props: { item: Candidate }) {
  const { item } = props
  return (
    <details className='text-xs text-muted-foreground'>
      <summary className='cursor-pointer'>
        {item.commits.length} {item.commits.length === 1 ? 'commit' : 'commits'} ·{' '}
        {item.files.length} {item.files.length === 1 ? 'file' : 'files'}
      </summary>
      <p className='my-2 break-all'>{item.branch}</p>
      {item.commits.map((line) => (
        <p className='mb-1 break-words' key={line}>
          {line}
        </p>
      ))}
      {item.files.map((file) => (
        <p className='font-mono break-all' key={file}>
          {file}
        </p>
      ))}
    </details>
  )
}

function MainSummary(props: { main: string; summary: PromotionReview['summary'] }) {
  const { main, summary } = props
  return (
    <div className='rounded-lg bg-muted/50 p-3'>
      <p className='font-medium'>Local main · {main.slice(0, 7)}</p>
      {summary ? (
        <details className='mt-1 text-xs text-muted-foreground'>
          <summary className='cursor-pointer'>
            {summary.total} {summary.total === 1 ? 'commit' : 'commits'} included{' '}
            {summary.total > summary.changes.length ? '(showing latest 30)' : ''}
          </summary>
          {summary.changes.map((change) => (
            <p className='mt-1 break-words' key={change.commit}>
              {change.commit} {change.subject}
            </p>
          ))}
        </details>
      ) : (
        <p className='text-xs text-muted-foreground'>Already promoted</p>
      )}
    </div>
  )
}

export function PromotionDialog(props: {
  review: PromotionReview
  close: () => void
  promote: (selection: PromotionSelection) => Promise<void>
  busy: boolean
  error: string
}) {
  const { main, summary, candidates } = props.review
  const [branches, setBranches] = useState(() =>
    candidates.filter((item) => !item.blocked).map((item) => item.branch),
  )
  const { messages, setMessages, errors } = useDraftMessages({ candidates })
  const selected = candidates
    .filter((item) => branches.includes(item.branch))
    .map(({ branch, head, draft }) => ({
      branch,
      head,
      draft,
      message: draft ? messages[branch]?.trim() : undefined,
    }))
  const includesDraft = selected.some((item) => item.draft)
  const ready =
    Boolean(selected.length || summary) &&
    selected.every((item) => !item.draft || item.message)
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !props.busy) props.close()
      }}
    >
      <DialogContent className='max-h-[85dvh] grid-rows-[auto_minmax(0,1fr)_auto] sm:max-w-lg [app-region:no-drag]'>
        <DialogHeader>
          <DialogTitle>Promote to Agent Center</DialogTitle>
          <DialogDescription>
            Uncheck any changes you want to leave out. Preview will build the update
            before merging into local main. Click Update in Agent Center when you’re ready
            to switch.
          </DialogDescription>
        </DialogHeader>
        <div className='flex min-h-0 flex-col gap-3 overflow-y-auto p-1'>
          <MainSummary main={main} summary={summary} />
          {candidates.map((item) => (
            <div
              className='flex items-start gap-3 border-b pb-3 last:border-0'
              key={item.branch}
            >
              <Checkbox
                className='mt-0.5'
                checked={branches.includes(item.branch)}
                disabled={Boolean(item.blocked) || props.busy}
                id={item.branch}
                onCheckedChange={(checked) =>
                  setBranches((current) =>
                    checked
                      ? [...current, item.branch]
                      : current.filter((name) => name !== item.branch),
                  )
                }
              />
              <div className='flex min-w-0 flex-1 flex-col gap-1'>
                <label
                  htmlFor={item.branch}
                  className='text-pretty font-medium break-words'
                >
                  {item.commits[0]?.replace(/^[a-f0-9]+ /, '') || 'Uncommitted changes'}
                </label>
                {item.draft && branches.includes(item.branch) ? (
                  <label className='my-1 flex flex-col gap-1 text-xs text-muted-foreground'>
                    Commit message
                    <Input
                      className='text-foreground'
                      required
                      maxLength={200}
                      disabled={props.busy}
                      value={messages[item.branch] ?? ''}
                      placeholder={
                        messages[item.branch] === undefined && !errors[item.branch]
                          ? 'Generating commit message…'
                          : 'Describe what changed'
                      }
                      onChange={(event) => {
                        const value = event.currentTarget.value
                        setMessages((current) => ({ ...current, [item.branch]: value }))
                      }}
                    />
                    {errors[item.branch] && !messages[item.branch] ? (
                      <span role='status'>
                        {errors[item.branch]} You can enter a message manually.
                      </span>
                    ) : null}
                  </label>
                ) : null}
                {item.blocked ? (
                  <p className='text-xs text-muted-foreground'>{item.blocked}</p>
                ) : null}
                <CandidateChanges item={item} />
              </div>
            </div>
          ))}
          <p className='text-xs text-pretty text-muted-foreground'>
            Uncommitted checkout edits and unselected branches stay in Preview.
          </p>
          {props.error ? (
            <p role='alert' className='text-sm text-destructive'>
              {props.error}
            </p>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant='outline' disabled={props.busy} onClick={props.close}>
            Cancel
          </Button>
          <Button
            disabled={!ready || props.busy}
            onClick={() => void props.promote({ main, selected })}
          >
            {props.busy
              ? 'Promoting…'
              : includesDraft
                ? 'Commit and promote'
                : selected.length
                  ? 'Merge and promote'
                  : 'Promote main'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
