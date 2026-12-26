import { ConfirmDialog } from '../../../../components/ui/ConfirmDialog/ConfirmDialog'

/** Asks before settling an agent or conversation that is still working. */
export function ConfirmSettleDialog(props: {
  /** The working item's title; the dialog is open while it is set. */
  title: string | null
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <ConfirmDialog
      open={props.title !== null}
      onOpenChange={(open) => {
        if (!open) props.onCancel()
      }}
      title='Settle a running agent?'
      description={`“${props.title ?? ''}” is still working. Settling moves it to Settled while its current turn finishes.`}
      confirmLabel='Settle'
      onConfirm={props.onConfirm}
    />
  )
}
