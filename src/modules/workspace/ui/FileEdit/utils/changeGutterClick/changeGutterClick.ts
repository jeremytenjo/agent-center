import { EditorView } from '@codemirror/view'

import { hunkAtLine, type InlineChangeHunk } from '../../inlineChanges/inlineChanges'

/**
 * A plain left click on the change marker at a line's left edge opens that
 * line's change hunk.
 */
export function changeGutterClick(props: {
  hunks: () => InlineChangeHunk[]
  onOpen: (popup: { hunk: InlineChangeHunk; clientX: number; clientY: number }) => void
}) {
  return EditorView.domEventHandlers({
    mousedown(event, editorInstance) {
      if (event.button !== 0 || event.altKey || event.metaKey || event.ctrlKey)
        return false
      const target = event.target
      if (!(target instanceof HTMLElement)) return false
      const lineElement = target.closest('.cm-line')
      if (!(lineElement instanceof HTMLElement)) return false
      const rect = lineElement.getBoundingClientRect()
      if (event.clientX - rect.left > 6) return false
      const pos = editorInstance.posAtDOM(lineElement, 0)
      const line = editorInstance.state.doc.lineAt(pos).number
      const hunk = hunkAtLine({ hunks: props.hunks(), line })
      if (!hunk) return false
      event.preventDefault()
      props.onOpen({ hunk, clientX: event.clientX, clientY: event.clientY })
      return true
    },
  })
}
