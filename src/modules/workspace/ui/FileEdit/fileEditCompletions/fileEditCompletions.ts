import { autocompletion, type Completion } from '@codemirror/autocomplete'
import type { Extension } from '@codemirror/state'

import { apiPost } from '../../../../../utils/api/api/api'

type CompletionResponse = {
  from: number
  to: number
  options: {
    label: string
    type?: string
    detail?: string
    apply?: string
    info?: string
  }[]
}

export function fileEditCompletions(props: {
  path: string
  enabled: boolean
}): Extension {
  if (!props.enabled) return []
  return autocompletion({
    activateOnTyping: true,
    maxRenderedOptions: 40,
    override: [
      async (context) => {
        const line = context.state.doc.lineAt(context.pos)
        const before = line.text.slice(0, context.pos - line.from)
        const afterDot = before.endsWith('.')
        const word = context.matchBefore(/(?:\w+\.)*\w*/)
        if (!context.explicit && !afterDot && (!word || word.from === word.to))
          return null

        const originalText = context.state.sliceDoc()
        if (context.aborted) return null
        const result = await apiPost<CompletionResponse | null>({
          path: '/api/project/file-completion',
          body: { path: props.path, text: originalText, position: context.pos },
        })
        if (context.aborted || !result?.options.length) return null
        if (context.state.sliceDoc() !== originalText) return null

        const options: Completion[] = result.options.map((option) => ({
          label: option.label,
          type: option.type,
          detail: option.detail,
          apply: option.apply ?? option.label,
          info: option.info
            ? () => {
                const dom = document.createElement('div')
                dom.className = 'max-w-sm text-pretty px-1 py-0.5 text-xs'
                dom.textContent = option.info!
                return dom
              }
            : undefined,
        }))
        return {
          from: Math.max(0, Math.min(result.from, context.state.doc.length)),
          to: Math.max(0, Math.min(result.to, context.state.doc.length)),
          options,
          ...(afterDot ? {} : { validFor: /^[\w$]*$/ }),
        }
      },
    ],
  })
}
