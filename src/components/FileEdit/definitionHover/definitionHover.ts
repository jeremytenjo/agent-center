import { StateEffect, StateField, type EditorState } from '@codemirror/state'
import {
  Decoration,
  EditorView,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view'

type Word = { from: number; to: number }

/**
 * Resolves the hoverable token range at `position`: either a quoted import/file
 * path specifier (`'...'` / `"..."`) or an identifier word.
 */
function tokenRangeAt(state: EditorState, position: number): Word | null {
  const line = state.doc.lineAt(position)
  const offset = position - line.from
  const stringPattern = /(['"])([^'"\n]+)\1/g
  let match = stringPattern.exec(line.text)
  while (match) {
    const innerStart = match.index + 1
    const innerEnd = innerStart + match[2]!.length
    if (offset >= innerStart && offset <= innerEnd) {
      return { from: line.from + innerStart, to: line.from + innerEnd }
    }
    match = stringPattern.exec(line.text)
  }
  const word = state.wordAt(position)
  return word ? { from: word.from, to: word.to } : null
}
const setHoveredDefinition = StateEffect.define<Word | null>()
const definitionDecoration = Decoration.mark({ class: 'cm-definition-link' })
const definitionField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, transaction) {
    if (transaction.docChanged) value = Decoration.none
    transaction.effects.forEach((effect) => {
      if (effect.is(setHoveredDefinition))
        value = effect.value
          ? Decoration.set([
              definitionDecoration.range(effect.value.from, effect.value.to),
            ])
          : Decoration.none
    })
    return value
  },
  provide: (field) => EditorView.decorations.from(field),
})

export function definitionHover(props: {
  resolve: (props: { text: string; position: number }) => Promise<boolean>
}) {
  const plugin = ViewPlugin.fromClass(
    class {
      view: EditorView
      pointer: { x: number; y: number } | null = null
      modifier = false
      timer: ReturnType<typeof setTimeout> | undefined
      revision = 0
      current = ''
      inFlight = false
      cache = new Map<string, boolean>()
      onKeyDown = (event: KeyboardEvent) => {
        if (
          (event.key === 'Alt' || event.key === 'Meta' || event.key === 'Control') &&
          !event.shiftKey
        ) {
          this.modifier = true
          this.check()
        } else if (event.shiftKey) this.clear()
      }
      onKeyUp = (event: KeyboardEvent) => {
        if (event.key === 'Alt' || event.key === 'Meta' || event.key === 'Control') {
          this.modifier = false
          this.clear()
        }
      }
      onBlur = () => {
        this.modifier = false
        this.pointer = null
        this.clear()
      }
      constructor(view: EditorView) {
        this.view = view
        window.addEventListener('keydown', this.onKeyDown)
        window.addEventListener('keyup', this.onKeyUp)
        window.addEventListener('blur', this.onBlur)
      }
      update(update: ViewUpdate) {
        if (update.docChanged) {
          this.cache.clear()
          this.clear({ dispatch: false })
        }
      }
      clear(props: { dispatch?: boolean } = {}) {
        this.revision++
        this.current = ''
        if (this.timer) clearTimeout(this.timer)
        this.timer = undefined
        if (props.dispatch !== false)
          this.view.dispatch({ effects: setHoveredDefinition.of(null) })
      }
      check() {
        if (!this.modifier || !this.pointer) return
        const element = document.elementFromPoint(this.pointer.x, this.pointer.y)
        if (
          !element ||
          !this.view.contentDOM.contains(element) ||
          !element.closest('.cm-line')
        ) {
          this.clear()
          return
        }
        const position = this.view.posAtCoords(this.pointer)
        if (position === null) {
          this.clear()
          return
        }
        const word = tokenRangeAt(this.view.state, position)
        if (!word) {
          this.clear()
          return
        }
        const key = `${word.from}:${word.to}`
        if (key === this.current) return
        this.clear()
        this.current = key
        const revision = this.revision
        const text = this.view.state.sliceDoc()
        const resolved = this.cache.get(key)
        if (resolved !== undefined) {
          if (resolved)
            this.view.dispatch({
              effects: setHoveredDefinition.of({ from: word.from, to: word.to }),
            })
          return
        }
        const lookup = () => {
          if (revision !== this.revision || !this.modifier) return
          if (this.inFlight) {
            this.timer = setTimeout(lookup, 150)
            return
          }
          this.inFlight = true
          void props
            .resolve({ text, position: word.from })
            .then((found) => {
              if (
                revision !== this.revision ||
                this.view.state.sliceDoc() !== text ||
                !this.modifier
              )
                return
              this.cache.set(key, found)
              if (found)
                this.view.dispatch({
                  effects: setHoveredDefinition.of({ from: word.from, to: word.to }),
                })
            })
            .catch(() => undefined)
            .finally(() => {
              this.inFlight = false
            })
        }
        this.timer = setTimeout(lookup, 120)
      }
      destroy() {
        this.revision++
        if (this.timer) clearTimeout(this.timer)
        window.removeEventListener('keydown', this.onKeyDown)
        window.removeEventListener('keyup', this.onKeyUp)
        window.removeEventListener('blur', this.onBlur)
      }
    },
    {
      eventHandlers: {
        mousemove(event) {
          this.pointer = { x: event.clientX, y: event.clientY }
          const modifier =
            (event.altKey || event.metaKey || event.ctrlKey) && !event.shiftKey
          if (!modifier) {
            if (this.modifier || this.current) this.clear()
            this.modifier = false
            return false
          }
          this.modifier = true
          this.check()
          return false
        },
        mouseleave() {
          this.pointer = null
          this.clear()
          return false
        },
      },
    },
  )
  return { extensions: [definitionField, plugin] }
}
