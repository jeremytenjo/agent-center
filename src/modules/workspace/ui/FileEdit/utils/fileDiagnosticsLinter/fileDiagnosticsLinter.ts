import type { Extension } from '@codemirror/state'
import { linter } from '@codemirror/lint'

import { apiPost } from '../../../../../../utils/api/api/api'

type DiagnosticsResponse = {
  diagnostics: {
    from: number
    to: number
    severity: 'error' | 'warning'
    message: string
    source: string
  }[]
  unavailable: boolean
  unavailableSources?: string[]
}

/**
 * Lints the open document through the project's diagnostics route. Results for
 * text that changed while the request ran, or after the editor closed, update
 * nothing.
 */
export function fileDiagnosticsLinter(props: {
  path: string
  isCancelled: () => boolean
  onUnavailable: (message: string) => void
  onCounts: (counts: { errors: number; warnings: number }) => void
}): Extension {
  return linter(
    async (editorInstance) => {
      const text = editorInstance.state.sliceDoc()
      const current = (): boolean =>
        !props.isCancelled() && editorInstance.state.sliceDoc() === text
      try {
        const diagResult = await apiPost<DiagnosticsResponse>({
          path: '/api/project/file-diagnostics',
          body: { path: props.path, text },
        })
        if (current()) {
          if (diagResult.unavailable) {
            const sources = diagResult.unavailableSources?.join(', ')
            props.onUnavailable(
              sources
                ? `Diagnostics unavailable (${sources}).`
                : 'Some diagnostics are unavailable.',
            )
          } else {
            props.onUnavailable('')
          }
          const errors = diagResult.diagnostics.filter(
            (item) => item.severity === 'error',
          ).length
          props.onCounts({ errors, warnings: diagResult.diagnostics.length - errors })
        }
        return diagResult.diagnostics.map((item) => ({
          ...item,
          from: Math.min(item.from, editorInstance.state.doc.length),
          to: Math.min(item.to, editorInstance.state.doc.length),
        }))
      } catch {
        if (current()) props.onUnavailable('Diagnostics are unavailable.')
        return []
      }
    },
    { delay: 300 },
  )
}
