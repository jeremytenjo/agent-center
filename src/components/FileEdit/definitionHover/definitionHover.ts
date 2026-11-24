import { StateEffect, StateField } from '@codemirror/state'
import {
  Decoration,
  EditorView,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view'

type Word = { from: number; to: number }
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
      option = false
      timer: ReturnType<typeof setTimeout> | undefined
      revision = 0
      current = ''
      inFlight = false
      cache = new Map<string, boolean>()
      onKeyDown = (event: KeyboardEvent) => {
        if (event.key === 'Alt' && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
          this.option = true
          this.check()
        } else if (event.ctrlKey || event.metaKey || event.shiftKey) this.clear()
      }
      onKeyUp = (event: KeyboardEvent) => {
        if (event.key === 'Alt') {
          this.option = false
          this.clear()
        }
      }
      onBlur = () => {
        this.option = false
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
        if (!this.option || !this.pointer) return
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
        const word = this.view.state.wordAt(position)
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
          if (revision !== this.revision || !this.option) return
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
                !this.option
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
        this.timer = setTimeout(lookup, 250)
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
          const option =
            event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey
          if (!option) {
            if (this.option || this.current) this.clear()
            this.option = false
            return false
          }
          this.option = true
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
