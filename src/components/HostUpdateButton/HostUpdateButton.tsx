import { PromotionDialog, type PromotionReview } from '../PromotionDialog/PromotionDialog'
import type { PromotionSelection } from '../../core/git/previewPromotion/previewPromotion'
import { useEffect, useState } from 'react'
import { ArrowUpCircleIcon, CheckIcon } from 'lucide-react'

import { cn } from '../../lib/utils'

import { Button } from '../ui/button'
import { useHostView } from '../../hooks/useHostView/useHostView'
import { titleBarUpdate } from '../../lib/hostUpdate/titleBarUpdate/titleBarUpdate'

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

  // The menu bar Promote item asks for the same review this button opens.
  const [promotionRequested, setPromotionRequested] = useState(false)
  useEffect(
    () => window.agentCenterDesktop?.onOpenPromotion?.(() => setPromotionRequested(true)),
    [],
  )
  useEffect(() => {
    if (!promotionRequested || !data) return
    setPromotionRequested(false)
    void mutate().then((latest) => {
      const next = latest?.available ? latest.promotion : undefined
      const latestUpdate = titleBarUpdate(latest)
      if (next) {
        setError('')
        setReview(next)
      } else if (latestUpdate.visible && latestUpdate.canUpdate && !latestUpdate.upToDate)
        void run()
    })
  }, [promotionRequested, data])
  if (!update.visible) return null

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
          className='max-w-[min(15vw,20rem)] truncate max-sm:sr-only text-xs text-destructive [app-region:no-drag]'
          title={error || failure}
        >
          {error || failure}
        </span>
      ) : null}
      <Button
        type='button'
        variant='titlebar'
        size='xs'
        className={cn(
          '[app-region:no-drag] max-md:size-6 max-md:px-0!',
          !update.upToDate && 'text-info',
        )}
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
        <span className='max-md:sr-only'>
          {starting ? update.busyLabel : update.label}
        </span>
      </Button>
    </>
  )
}
