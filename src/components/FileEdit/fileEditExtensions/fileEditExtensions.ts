import { indentOnInput, indentUnit } from '@codemirror/language'
import { forceLinting } from '@codemirror/lint'
import { search, searchKeymap } from '@codemirror/search'
import { EditorState, type Extension } from '@codemirror/state'
import {
  EditorView,
  hoverTooltip,
  keymap,
  type Tooltip,
} from '@codemirror/view'

import { apiPost } from '../../../utils/api'
import type { FileEditSettings } from '../fileEditSettings'

export function fileEditSettingsExtensions(settings: FileEditSettings): Extension[] {
  return [
    EditorState.tabSize.of(settings.tabSize),
    indentUnit.of(settings.tabSize === 2 ? '  ' : ' '.repeat(settings.tabSize)),
    settings.lineWrap ? EditorView.lineWrapping : [],
    indentOnInput(),
  ]
}

export function fileEditRuler(settings: FileEditSettings): Extension {
  if (settings.rulerColumn === null) return []
  const column = settings.rulerColumn
  return EditorView.theme({
    '.cm-content': {
      backgroundImage: `linear-gradient(to right, transparent ${column - 1}ch, color-mix(in oklab, var(--border) 55%, transparent) ${column - 1}ch, color-mix(in oklab, var(--border) 55%, transparent) ${column}ch, transparent ${column}ch)`,
      backgroundSize: `${column}ch 100%`,
      backgroundRepeat: 'repeat-y',
    },
  })
}

export function fileEditSearchExtensions(): Extension {
  return [search({ top: true }), keymap.of(searchKeymap)]
}

export function fileEditHover(props: { path: string; enabled: boolean }): Extension {
  if (!props.enabled) return []
  return hoverTooltip(
    async (view, pos): Promise<Tooltip | null> => {
      const text = view.state.sliceDoc()
      const result = await apiPost<{
        contents: string
        from: number
        to: number
      } | null>({
        path: '/api/project/file-hover',
        body: { path: props.path, text, position: pos },
      })
      if (!result || view.state.sliceDoc() !== text) return null
      return {
        pos: result.from,
        end: result.to,
        above: true,
        create() {
          const dom = document.createElement('div')
          dom.className =
            'max-w-md text-pretty rounded-md border border-border bg-popover px-2 py-1 font-mono text-xs text-popover-foreground shadow-md'
          dom.textContent = result.contents
          return { dom }
        },
      }
    },
    { hoverTime: 400 },
  )
}

async function resolveDefinition(
  view: EditorView,
  props: {
    path: string
    onNavigate: (location: { path: string; line: number; column?: number }) => void
  },
  position: number,
): Promise<void> {
  const text = view.state.sliceDoc()
  const result = await apiPost<{
    definition: { path: string; line: number; column: number } | null
  }>({
    path: '/api/project/file-definition',
    body: { path: props.path, text, position },
  })
  if (!result.definition || view.state.sliceDoc() !== text) return
  props.onNavigate(result.definition)
}

async function runCodeAction(view: EditorView, path: string): Promise<void> {
  const position = view.state.selection.main.head
  const text = view.state.sliceDoc()
  const actions = await apiPost<
    { title: string; edits: { from: number; to: number; insert: string }[] }[]
  >({
    path: '/api/project/file-code-actions',
    body: { path, text, position },
  })
  const action = actions[0]
  if (!action?.edits.length || view.state.sliceDoc() !== text) return
  const changes = action.edits
    .sort((a, b) => b.from - a.from)
    .map((edit) => ({ from: edit.from, to: edit.to, insert: edit.insert }))
  view.dispatch({ changes })
  forceLinting(view)
}

export function fileEditCommandKeymap(props: {
  path: string
  enabled: boolean
  onNavigate: (location: { path: string; line: number; column?: number }) => void
}): Extension {
  if (!props.enabled) return []
  return keymap.of([
    {
      key: 'F12',
      run: (view) => {
        void resolveDefinition(view, props, view.state.selection.main.head)
        return true
      },
    },
    {
      key: 'Mod-.',
      run: (view) => {
        void runCodeAction(view, props.path)
        return true
      },
    },
    {
      key: 'Mod-Shift-f',
      preventDefault: true,
      run: (view) => {
        view.dom.dispatchEvent(new CustomEvent('file-edit-format', { bubbles: true }))
        return true
      },
    },
    {
      key: 'Mod-Shift-o',
      preventDefault: true,
      run: (view) => {
        view.dom.dispatchEvent(new CustomEvent('file-edit-organize-imports', { bubbles: true }))
        return true
      },
    },
  ])
}

export function fileEditDefinitionClick(props: {
  path: string
  enabled: boolean
  onNavigate: (location: { path: string; line: number; column?: number }) => void
}): Extension {
  if (!props.enabled) return []
  return EditorView.domEventHandlers({
    mousedown(event, view) {
      if (event.button !== 0 || (!event.metaKey && !event.ctrlKey) || event.altKey) return false
      const position = view.posAtCoords({ x: event.clientX, y: event.clientY })
      if (position === null) return false
      event.preventDefault()
      void resolveDefinition(view, props, position)
      return true
    },
  })
}