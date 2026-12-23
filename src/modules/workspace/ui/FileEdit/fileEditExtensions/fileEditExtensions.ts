import { indentWithTab } from '@codemirror/commands'
import { indentOnInput, indentUnit } from '@codemirror/language'
import { gotoLine, search, searchKeymap } from '@codemirror/search'
import { EditorState, StateEffect, StateField, type Extension } from '@codemirror/state'
import {
  EditorView,
  highlightWhitespace,
  hoverTooltip,
  keymap,
  showTooltip,
  ViewPlugin,
  type Tooltip,
  type ViewUpdate,
} from '@codemirror/view'

import { apiPost } from '../../../../../utils/api/api/api'
import type { FileEditSettings } from '../fileEditSettings'

export function fileEditSettingsExtensions(settings: FileEditSettings): Extension[] {
  return [
    EditorState.tabSize.of(settings.tabSize),
    indentUnit.of(settings.tabSize === 2 ? '  ' : ' '.repeat(settings.tabSize)),
    keymap.of([indentWithTab]),
    settings.lineWrap ? EditorView.lineWrapping : [],
    settings.renderWhitespace ? highlightWhitespace() : [],
    indentOnInput(),
  ]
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
            'max-w-md whitespace-pre-wrap text-pretty rounded-md border border-border bg-popover px-2.5 py-1.5 font-mono text-xs text-popover-foreground shadow-md'
          dom.textContent = result.contents
          return { dom }
        },
      }
    },
    { hoverTime: 400 },
  )
}

type SignatureHelpResult = {
  label: string
  parameters: { label: string; documentation?: string }[]
  activeParameter: number
  from: number
}

const setSignatureTooltip = StateEffect.define<Tooltip | null>()
const signatureTooltipField = StateField.define<Tooltip | null>({
  create: () => null,
  update(value, transaction) {
    if (transaction.docChanged || transaction.selection) value = null
    transaction.effects.forEach((effect) => {
      if (effect.is(setSignatureTooltip)) value = effect.value
    })
    return value
  },
  provide: (field) => showTooltip.from(field),
})

export function fileEditSignatureHelp(props: {
  path: string
  enabled: boolean
}): Extension {
  if (!props.enabled) return []
  const plugin = ViewPlugin.fromClass(
    class {
      timer: ReturnType<typeof setTimeout> | undefined
      requestId = 0

      constructor(readonly view: EditorView) {}

      update(update: ViewUpdate): void {
        if (!update.docChanged && !update.selectionSet) return
        if (this.timer) clearTimeout(this.timer)
        const head = update.state.selection.main.head
        const line = update.state.doc.lineAt(head)
        const before = line.text.slice(0, head - line.from)
        if (!before.includes('(')) return
        const text = update.state.sliceDoc()
        const id = ++this.requestId
        this.timer = setTimeout(() => {
          void apiPost<SignatureHelpResult | null>({
            path: '/api/project/file-signature',
            body: { path: props.path, text, position: head },
          })
            .then((result) => {
              if (
                id !== this.requestId ||
                !this.view.dom.isConnected ||
                this.view.state.sliceDoc() !== text ||
                this.view.state.selection.main.head !== head
              )
                return
              if (!result) {
                this.view.dispatch({ effects: setSignatureTooltip.of(null) })
                return
              }
              const pos = Math.max(0, Math.min(result.from, this.view.state.doc.length))
              this.view.dispatch({
                effects: setSignatureTooltip.of({
                  pos,
                  above: true,
                  create() {
                    const dom = document.createElement('div')
                    dom.className =
                      'max-w-lg rounded-md border border-border bg-popover px-2.5 py-1.5 font-mono text-xs text-popover-foreground shadow-md'
                    const sig = document.createElement('div')
                    sig.textContent = result.label
                    dom.appendChild(sig)
                    const active = result.parameters[result.activeParameter]
                    if (active?.documentation) {
                      const doc = document.createElement('div')
                      doc.className = 'mt-1 font-sans text-[11px] text-muted-foreground'
                      doc.textContent = active.documentation
                      dom.appendChild(doc)
                    }
                    return { dom }
                  },
                }),
              })
            })
            .catch(() => undefined)
        }, 220)
      }

      destroy(): void {
        this.requestId++
        if (this.timer) clearTimeout(this.timer)
      }
    },
  )
  return [signatureTooltipField, plugin]
}

async function resolveDefinition(
  view: EditorView,
  props: {
    path: string
    onNavigate: (location: { path: string; line: number; column?: number }) => void
    onStatus?: (status: string) => void
  },
  position: number,
): Promise<void> {
  const text = view.state.sliceDoc()
  props.onStatus?.('Looking up definition…')
  try {
    const result = await apiPost<{
      definition: { path: string; line: number; column: number } | null
    }>({
      path: '/api/project/file-definition',
      body: { path: props.path, text, position },
    })
    if (view.state.sliceDoc() !== text) return
    props.onStatus?.('')
    if (!result.definition) return
    props.onNavigate(result.definition)
  } catch {
    if (view.state.sliceDoc() === text)
      props.onStatus?.('Definition lookup is unavailable.')
  }
}

export function fileEditCommandKeymap(props: {
  path: string
  enabled: boolean
  onNavigate: (location: { path: string; line: number; column?: number }) => void
  onStatus?: (status: string) => void
}): Extension {
  return keymap.of([
    {
      key: 'Mod-g',
      preventDefault: true,
      run: (view) => gotoLine(view),
    },
    {
      key: 'Shift-Alt-f',
      preventDefault: true,
      run: (view) => {
        view.dom.dispatchEvent(new CustomEvent('file-edit-format', { bubbles: true }))
        return true
      },
    },
    ...(props.enabled
      ? [
          {
            key: 'F12',
            run: (view: EditorView) => {
              void resolveDefinition(view, props, view.state.selection.main.head)
              return true
            },
          },
          {
            key: 'Mod-.',
            preventDefault: true,
            run: (view: EditorView) => {
              view.dom.dispatchEvent(
                new CustomEvent('file-edit-code-actions', { bubbles: true }),
              )
              return true
            },
          },
          {
            key: 'Mod-Shift-o',
            preventDefault: true,
            run: (view: EditorView) => {
              view.dom.dispatchEvent(
                new CustomEvent('file-edit-symbols', { bubbles: true }),
              )
              return true
            },
          },
          {
            key: 'Shift-Alt-o',
            preventDefault: true,
            run: (view: EditorView) => {
              view.dom.dispatchEvent(
                new CustomEvent('file-edit-organize-imports', { bubbles: true }),
              )
              return true
            },
          },
        ]
      : []),
  ])
}

export function fileEditDefinitionClick(props: {
  path: string
  enabled: boolean
  onNavigate: (location: { path: string; line: number; column?: number }) => void
  onStatus?: (status: string) => void
}): Extension {
  if (!props.enabled) return []
  return EditorView.domEventHandlers({
    mousedown(event, view) {
      if (
        event.button !== 0 ||
        !(event.altKey || event.metaKey || event.ctrlKey) ||
        event.shiftKey
      )
        return false
      const target = event.target
      if (!(target instanceof HTMLElement) || !target.closest('.cm-line')) return false
      const position = view.posAtCoords({ x: event.clientX, y: event.clientY })
      if (position === null) return false
      event.preventDefault()
      void resolveDefinition(view, props, position)
      return true
    },
  })
}
