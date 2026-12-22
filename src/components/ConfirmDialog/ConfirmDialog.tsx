import type { ComponentProps, ReactNode } from 'react'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from '../ui/alert-dialog'

export type ConfirmDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  description: ReactNode
  confirmLabel: ReactNode
  onConfirm: () => void
  /** Disables both buttons while the confirmed action runs. */
  busy?: boolean
  /** Disables only the confirm button, such as while a preview loads. */
  confirmDisabled?: boolean
  destructive?: boolean
  /** Keeps the dialog open after confirming so the caller closes it when the action settles. */
  keepOpenOnConfirm?: boolean
  media?: ReactNode
  /** Extra content between the description and the buttons. */
  children?: ReactNode
  contentProps?: ComponentProps<typeof AlertDialogContent> & {
    [attribute: `data-${string}`]: string | boolean | undefined
  }
}

/** A confirmation step for one action: a title, a description, Cancel and the action. */
export function ConfirmDialog(props: ConfirmDialogProps) {
  return (
    <AlertDialog open={props.open} onOpenChange={props.onOpenChange}>
      <AlertDialogContent {...props.contentProps}>
        <AlertDialogHeader>
          {props.media ? (
            <AlertDialogMedia
              className={props.destructive ? 'text-destructive' : undefined}
            >
              {props.media}
            </AlertDialogMedia>
          ) : null}
          <AlertDialogTitle>{props.title}</AlertDialogTitle>
          <AlertDialogDescription>{props.description}</AlertDialogDescription>
        </AlertDialogHeader>
        {props.children}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={props.busy}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant={props.destructive ? 'destructive' : 'default'}
            disabled={props.busy || props.confirmDisabled}
            onClick={(event) => {
              if (props.keepOpenOnConfirm) event.preventDefault()
              props.onConfirm()
            }}
          >
            {props.confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
