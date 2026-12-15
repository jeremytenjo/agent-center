import type { HostView } from '../../../src/components/PreviewWorkspace/NativePreview'
import { titleBarUpdate } from '../../../src/lib/hostUpdate/titleBarUpdate/titleBarUpdate'

/**
 * The menu bar Promote item of Agent Center Preview. It follows the title bar's
 * Promote button and shows only while there is something to promote: not while
 * a promotion builds, and not when Agent Center already runs local main.
 */
export function promoteTrayState(props: { view: HostView | undefined }): {
  visible: boolean
  title: string
  tooltip: string
} {
  const update = titleBarUpdate(props.view)
  if (
    props.view?.available !== true ||
    props.view.build !== 'dev' ||
    !update.visible ||
    !update.canUpdate ||
    update.upToDate
  )
    return { visible: false, title: '', tooltip: '' }
  const pending = props.view.promotion?.candidates.length ?? 0
  const title = 'Promote Agent Center Preview'
  return {
    visible: true,
    title: pending ? `${title} (${pending})` : title,
    tooltip: update.title,
  }
}
