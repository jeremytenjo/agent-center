import type { HostView } from '../../../components/PreviewWorkspace/NativePreview'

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
  const preparing = view.preparing || view.update?.phase === 'preparing'
  if (!dev) {
    if (view.build !== 'everyday' || preparing || !view.current || !view.restartPending)
      return { visible: false }
    const busyLabel = 'Updating…'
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
  }
  const busyLabel = 'Promoting…'
  if (preparing)
    return {
      visible: true,
      label: busyLabel,
      title:
        'Building Agent Center in the background. Click Update in Agent Center when ready.',
      canUpdate: false,
      busyLabel,
    }
  const pending = view.promotion?.candidates.length ?? 0
  if (pending || view.updateAvailable || !view.current)
    return {
      visible: true,
      label: pending ? 'Promote (' + pending + ')' : 'Promote',
      title: view.promotion
        ? 'Review changes before building Agent Center.'
        : view.current
          ? `Agent Center runs ${short(view.current.commit)}; local main is at ${short(view.latestCommit)}. Promoting prepares an update in the background.`
          : 'Create the first Agent Center build from local main.',
      canUpdate: Boolean(view.latestCommit),
      busyLabel,
    }
  return {
    visible: true,
    label: 'Promoted',
    upToDate: true,
    title: `Agent Center runs ${short(view.current.commit)}, the latest local main. No pending agent changes.`,
    canUpdate: false,
    busyLabel,
  }
}
