import { PromotionDialog, type PromotionReview } from '../PromotionDialog/PromotionDialog'
import type { PromotionSelection } from '../../core/git/previewPromotion/previewPromotion'
import { useState } from 'react'
import { ArrowUpCircleIcon, CheckIcon } from 'lucide-react'

import { cn } from '../../lib/utils'

import { Button } from '../ui/button'
import type { HostView } from '../PreviewWorkspace/NativePreview'
import { useHostView } from '../../hooks/useHostView/useHostView'

export type TitleBarUpdate =
  | { visible: false }
  | {
      visible: true
      label: string
      title: string
      canUpdate: boolean
      /** Shown while the click is being handed to the updater. */
      busyLabel: string
      /** Agent Center is up to date: the button is muted, with a check. */
      upToDate?: boolean
    }

const short = (commit: string | null | undefined): string => (commit ?? '').slice(0, 7)

// Preview uses one review button across projects. Older desktop hosts
// still provide their own update controls on the Agent Center project.
export function titleBarUpdate(view: HostView | undefined): TitleBarUpdate {
  if (!view?.available || (view.isHostProject && !view.promotion))
    return { visible: false }
  const dev = view.build === 'dev'
  if (!dev && view.build !== 'everyday') return { visible: false }
  if (dev && view.promotion && !view.preparing && view.update?.phase !== 'preparing') {
    const pending = view.promotion.candidates.length
    if (pending || view.updateAvailable || !view.current)
      return {
        visible: true,
        label: pending ? 'Promote (' + pending + ')' : 'Promote',
        title: 'Review changes before building Agent Center.',
        canUpdate: true,
        busyLabel: 'Promoting…',
      }
  }
  if (!view.current && !view.preparing && view.update?.phase !== 'preparing')
    // Without a snapshot there is no Agent Center to update; Promote creates it.
    return dev
      ? {
          visible: true,
          label: 'Promote',
          title: `There is no Agent Center build yet. Promoting builds it from local main (${short(view.latestCommit)}) in the background.`,
          canUpdate: Boolean(view.latestCommit),
          busyLabel: 'Promoting…',
        }
      : { visible: false }
  const busyLabel = dev ? 'Promoting…' : 'Updating…'
  if (view.preparing || view.update?.phase === 'preparing')
    return {
      visible: true,
      label: busyLabel,
      title: dev
        ? 'Building Agent Center in the background. Click Update in Agent Center when ready.'
        : 'Preparing the update in the background. Agent Center restarts into it once no agent is running, and your project windows reopen.',
      canUpdate: false,
      busyLabel,
    }
  if (!view.current) return { visible: false }
  // A snapshot promoted from Agent Center Preview waits until Update is clicked.
  if (!dev && view.restartPending)
    return view.update?.phase === 'waiting'
      ? {
          visible: true,
          label: 'Restarts when agents finish',
          title: `${view.update.reason} Agent Center restarts into the update when it finishes, and your project windows reopen.`,
          canUpdate: false,
          busyLabel,
        }
      : {
          visible: true,
          label: 'Update',
          title: `Agent Center ${short(view.current.commit)} is ready. Updating restarts Agent Center into it once no agent is running, and your project windows reopen.`,
          canUpdate: true,
          busyLabel,
        }
  if (!view.updateAvailable)
    return dev
      ? {
          visible: true,
          label: 'Promoted',
          upToDate: true,
          title: `Agent Center runs ${short(view.current.commit)}, the latest local main. No pending agent changes.`,
          canUpdate: false,
          busyLabel,
        }
      : { visible: false }
  return dev
    ? {
        visible: true,
        label: 'Promote',
        title: `Agent Center runs ${short(view.current.commit)}; local main is at ${short(view.latestCommit)}. Promoting prepares an update in the background.`,
        canUpdate: true,
        busyLabel,
      }
    : {
        visible: true,
        label: 'Update',
        title: `Agent Center runs ${short(view.current.commit)}; local main, which Agent Center Preview runs, is at ${short(view.latestCommit)}. Updating prepares it in the background and restarts once no agent is running.`,
        canUpdate: true,
        busyLabel,
      }
}

/** Updates or promotes Agent Center to local main. Renders nothing without an update. */
export function HostUpdateButton() {
  const { data, mutate } = useHostView()
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState('')
  const [review, setReview] = useState<PromotionReview>()
  const promotion = data?.available ? data.promotion : undefined
  const failure =
    data?.available && data.update?.phase === 'failed' ? data.update.message : ''
  const update = titleBarUpdate(data)
  if (!update.visible) return null

  const run = async (selection?: PromotionSelection): Promise<void> => {
    setStarting(true)
    setError('')
    try {
      await window.agentCenterDesktop?.updateHost?.(selection)
      setReview(undefined)
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message.replace(
              /^Error invoking remote method '[^']+': (Error: )?/,
              '',
            )
          : String(caught),
      )
    } finally {
      setStarting(false)
      void mutate()
    }
  }

  return (
    <>
      {review ? (
        <PromotionDialog
          review={review}
          close={() => setReview(undefined)}
          busy={starting}
          error={error}
          promote={run}
        />
      ) : null}
      {!review && (error || failure) ? (
        <span
          role='alert'
          className='max-w-80 truncate text-xs text-destructive [app-region:no-drag]'
          title={error || failure}
        >
          {error || failure}
        </span>
      ) : null}
      <Button
        type='button'
        variant='titlebar'
        size='xs'
        className={cn('[app-region:no-drag]', !update.upToDate && 'text-info')}
        title={update.title}
        disabled={!update.canUpdate || starting}
        onClick={() => {
          if (promotion) {
            setError('')
            setReview(promotion)
          } else void run()
        }}
      >
        {update.upToDate ? (
          <CheckIcon data-icon='inline-start' />
        ) : (
          <ArrowUpCircleIcon data-icon='inline-start' />
        )}
        {starting ? update.busyLabel : update.label}
      </Button>
    </>
  )
}
