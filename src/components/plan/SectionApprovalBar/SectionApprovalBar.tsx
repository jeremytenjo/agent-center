import { useState, type ReactNode } from 'react'
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon, Undo2Icon } from 'lucide-react'

import type { FeatureDetailView } from '@agent-center/core/presentation/buildFeatureViews/buildFeatureViews'
import type { FeatureSection } from '@agent-center/schemas/state.schema'
import { Button } from '@agent-center/components/ui/button'
import { apiPost } from '@agent-center/utils/api/api/api'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@agent-center/components/ui/alert-dialog'
import { Separator } from '@agent-center/components/ui/separator'
import { Badge } from '@agent-center/components/ui/Ui'
import { SectionApprovalButton } from '../SectionApprovalButton/SectionApprovalButton'
import { cn } from 'cn'

export function SectionApprovalBar(props: {
  detail: FeatureDetailView
  sidebarOpen?: boolean
  embedded?: boolean
  section?: FeatureSection
  label?: string
  prompt: string
  status?: ReactNode
  onRefresh: () => void
  onNext?: () => void
  onPrevious?: () => void
  approveAll?: {
    label: string
    onClick: () => void
    disabled?: boolean
    undoRubrics?: boolean
  }
}) {
  const [undoOpen, setUndoOpen] = useState(false)
  const [undoing, setUndoing] = useState(false)
  const [undoError, setUndoError] = useState<string | null>(null)

  const undoRubrics = async (): Promise<void> => {
    setUndoing(true)
    setUndoError(null)
    try {
      await apiPost({
        path: `/api/features/${encodeURIComponent(props.detail.feature.id)}/rubrics/revoke`,
        body: { confirmHuman: true },
      })
      setUndoOpen(false)
      props.onRefresh()
    } catch (cause) {
      setUndoError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setUndoing(false)
    }
  }

  return (
    <div
      className={cn(
        'pointer-events-none bottom-4 z-30 flex justify-center px-4',
        props.embedded ? 'sticky' : 'fixed right-0',
        !props.embedded &&
          (props.sidebarOpen ? 'left-[var(--agent-sidebar-width,24rem)]' : 'left-0'),
      )}
    >
      <div className='pointer-events-auto flex w-full max-w-3xl items-center justify-between gap-3 overflow-x-auto rounded-xl border border-border bg-card/95 px-3 py-2 shadow-lg backdrop-blur-sm'>
        <div className='flex min-w-0 flex-1 flex-col gap-0.5'>
          <span className='flex items-center gap-2'>
            <span className='text-xs text-muted-foreground'>
              {props.status ?? props.prompt}
            </span>
          </span>
          {props.status && props.prompt ? (
            <span className='text-xs leading-snug text-muted-foreground'>
              {props.prompt}
            </span>
          ) : null}
        </div>
        <div className='flex shrink-0 items-center gap-2'>
          {props.onPrevious ? (
            <Button
              variant='outline'
              size='sm'
              title='Go to the previous section'
              onClick={() => props.onPrevious?.()}
            >
              <ChevronLeftIcon data-icon='inline-start' />
              Previous
            </Button>
          ) : null}
          <Button
            variant='default'
            size='sm'
            className='border-white bg-white text-black hover:bg-white/90 hover:text-black'
            disabled={!props.onNext}
            title={props.onNext ? 'Continue to the next section' : 'Last section'}
            onClick={() => props.onNext?.()}
          >
            Next
            <ChevronRightIcon data-icon='inline-end' />
          </Button>
          {props.approveAll || (props.section && props.label) ? (
            <Separator orientation='vertical' className='mx-1' />
          ) : null}
          {props.approveAll?.disabled ? (
            <Badge tone='good' className='h-7 px-2.5 text-sm'>
              <CheckIcon data-icon='inline-start' />
              {props.approveAll.label}
            </Badge>
          ) : props.approveAll ? (
            <Button variant='success' size='sm' onClick={props.approveAll.onClick}>
              <CheckIcon data-icon='inline-start' />
              {props.approveAll.label}
            </Button>
          ) : null}
          {props.approveAll?.disabled && props.approveAll.undoRubrics ? (
            <AlertDialog open={undoOpen} onOpenChange={setUndoOpen}>
              <AlertDialogTrigger asChild>
                <Button
                  variant='outline'
                  size='icon-sm'
                  aria-label='Undo rubric approvals'
                  title='Undo rubric approvals'
                >
                  <Undo2Icon />
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Undo rubric approvals?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This removes approvals for the current rubric versions. They will need
                    human approval again.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                {undoError ? (
                  <p className='text-sm text-destructive'>{undoError}</p>
                ) : null}
                <AlertDialogFooter>
                  <AlertDialogCancel disabled={undoing}>Cancel</AlertDialogCancel>
                  <AlertDialogAction
                    variant='destructive'
                    disabled={undoing}
                    onClick={(event) => {
                      event.preventDefault()
                      void undoRubrics()
                    }}
                  >
                    {undoing ? 'Undoing…' : 'Undo approvals'}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          ) : null}
          {props.section && props.label ? (
            <SectionApprovalButton
              detail={props.detail}
              section={props.section}
              label={props.label}
              onRefresh={props.onRefresh}
              onApproved={props.onNext}
            />
          ) : null}
        </div>
      </div>
    </div>
  )
}
