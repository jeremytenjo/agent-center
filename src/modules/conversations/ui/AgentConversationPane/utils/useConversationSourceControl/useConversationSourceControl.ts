import { createElement, useState } from 'react'
import useSWR from 'swr'

import { dispatchSourceControlChanged } from '../../../../../sourceControl/lib/sourceControl/sourceControlEvents'
import { useSourceControlPanel } from '../../../../../sourceControl/lib/useSourceControlPanel/useSourceControlPanel'
import { useHostCapability } from '../../../../../../utils/host/host/hostCapabilities'
import { apiGet, apiPost } from '../../../../../../utils/api/api/api'
import { LazySourceControlPanel } from '../../../../../sourceControl/ui/LazySourceControlPanel/LazySourceControlPanel'

/**
 * The Source control of a conversation: its changed-file count, its panel (and
 * `panelElement`, which loads the panel the first time it opens), and the
 * one-step commit and push.
 */
export function useConversationSourceControl(props: {
  /** Reports a failed commit and push, and clears it (null) after one succeeds. */
  onError: (message: string | null) => void
}) {
  // Git stays on the Mac: behind the phone gateway the conversation has no Source control.
  const available = useHostCapability('sourceControl.read')
  const status = useSWR<{ changedFiles?: number }>(
    available ? '/api/source-control/status' : null,
    (path: string) => apiGet<{ changedFiles?: number }>({ path }),
    { shouldRetryOnError: false },
  )
  const panel = useSourceControlPanel()
  const [busy, setBusy] = useState(false)

  const generatePush = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    try {
      const generated = await apiPost<{ message: string }>({
        path: '/api/source-control/generate-message',
        body: {},
      })
      await apiPost({
        path: '/api/source-control/commit',
        body: { message: generated.message },
      })
      dispatchSourceControlChanged()
      await apiPost({ path: '/api/source-control/push', body: {} })
      props.onError(null)
      void status.mutate()
      dispatchSourceControlChanged()
    } catch (error) {
      props.onError(
        error instanceof Error ? error.message : 'The conversation request failed.',
      )
    } finally {
      setBusy(false)
    }
  }

  const panelElement = createElement(LazySourceControlPanel, panel.props)
  return { available, status, panel, panelElement, busy, generatePush }
}
