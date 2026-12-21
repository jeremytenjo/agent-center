import { EditorView } from '@codemirror/view'
import { EditorSelection, type EditorState } from '@codemirror/state'
import type { CursorStatus } from '../../FileEditStatusBar'

export type CodeAction = {
  title: string
  edits: { from: number; to: number; insert: string }[]
}

/**
 * Revealing an already-open file also activates its tab in the same beat, so
 * the editor can still be hidden (dockview overlays hide with visibility, not
 * layout) when focus is requested. A hidden editor ignores focus(), which
 * leaves the caret off the selected line; retry until the editor takes focus,
 * then scroll the revealed position into view.
 */
function focusEditor(view: EditorView, attempt = 0): void {
  if (!view.dom.isConnected) return
  view.focus()
  if (view.hasFocus) {
    view.dispatch({
      effects: EditorView.scrollIntoView(view.state.selection.main.head, {
        y: 'nearest',
      }),
    })
    return
  }
  if (attempt < 60) requestAnimationFrame(() => focusEditor(view, attempt + 1))
}

export function revealLocation(props: {
  view: EditorView | null
  line?: number
  column?: number
}): void {
  if (!props.view || !props.line) return
  const lineNumber = Math.min(
    Math.max(1, Math.floor(props.line)),
    props.view.state.doc.lines,
  )
  const line = props.view.state.doc.line(lineNumber)
  const offset = Math.max(0, Math.min((props.column ?? 1) - 1, line.length))
  props.view.dispatch({
    selection: { anchor: line.from + offset },
    scrollIntoView: true,
  })
  focusEditor(props.view)
}

export function replaceDocumentPreservingSelection(props: {
  editor: EditorView
  text: string
}): void {
  const scrollTop = props.editor.scrollDOM.scrollTop
  const scrollLeft = props.editor.scrollDOM.scrollLeft
  const lines = props.text.split(/\r?\n/)
  const starts: number[] = []
  let offset = 0
  lines.forEach((line) => {
    starts.push(offset)
    offset += line.length + 1
  })
  const mapPosition = (value: number): number => {
    const line = props.editor.state.doc.lineAt(value)
    const index = Math.min(line.number - 1, lines.length - 1)
    return starts[index]! + Math.min(value - line.from, lines[index]!.length)
  }
  const selection = EditorSelection.create(
    props.editor.state.selection.ranges.map((range) =>
      EditorSelection.range(mapPosition(range.anchor), mapPosition(range.head)),
    ),
    props.editor.state.selection.mainIndex,
  )
  props.editor.dispatch({
    changes: { from: 0, to: props.editor.state.doc.length, insert: props.text },
    selection,
  })
  requestAnimationFrame(() => {
    if (!props.editor.dom.isConnected) return
    props.editor.scrollDOM.scrollTop = scrollTop
    props.editor.scrollDOM.scrollLeft = scrollLeft
  })
}

export function readCursorStatus(state: EditorState): CursorStatus {
  const main = state.selection.main
  const line = state.doc.lineAt(main.head)
  const selectedChars = state.selection.ranges.reduce(
    (sum, range) => sum + Math.abs(range.to - range.from),
    0,
  )
  return {
    line: line.number,
    column: main.head - line.from + 1,
    selectedChars,
    cursorCount: state.selection.ranges.length,
  }
}
