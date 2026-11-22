import {
  forEachDiagnostic,
  setDiagnosticsEffect,
  type Diagnostic,
} from '@codemirror/lint'
import type { EditorState } from '@codemirror/state'
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view'

type Severity = Diagnostic['severity']
type LineDiagnostic = { severity: Severity; messages: string[] }

const severityRank: Record<Severity, number> = {
  error: 0,
  warning: 1,
  info: 2,
  hint: 3,
}
const maxMessageLength = 240

function messageFor(props: { diagnostic: LineDiagnostic }): string {
  const text = props.diagnostic.messages.join(' · ').replace(/\s+/g, ' ').trim()
  if (text.length <= maxMessageLength) return text
  return `${text.slice(0, maxMessageLength - 1).trimEnd()}…`
}

class InlineDiagnosticWidget extends WidgetType {
  private readonly severity: Severity
  private readonly message: string
  private readonly title: string

  constructor(diagnostic: LineDiagnostic) {
    super()
    this.severity = diagnostic.severity
    this.message = messageFor({ diagnostic })
    this.title = diagnostic.messages.join('\n')
  }

  eq(other: InlineDiagnosticWidget): boolean {
    return (
      other.severity === this.severity &&
      other.message === this.message &&
      other.title === this.title
    )
  }

  toDOM(): HTMLElement {
    const element = document.createElement('span')
    element.className = `cm-inline-diagnostic cm-inline-diagnostic-${this.severity}`
    element.textContent = this.message
    element.title = this.title
    return element
  }

  ignoreEvent(): boolean {
    return true
  }
}

function decorationsFor(props: { state: EditorState }): DecorationSet {
  const lines = new Map<number, LineDiagnostic>()
  forEachDiagnostic(props.state, (diagnostic, from) => {
    const line = props.state.doc.lineAt(from)
    const current = lines.get(line.number)
    if (!current) {
      lines.set(line.number, {
        severity: diagnostic.severity,
        messages: [diagnostic.message],
      })
      return
    }
    if (severityRank[diagnostic.severity] < severityRank[current.severity])
      current.severity = diagnostic.severity
    current.messages.push(diagnostic.message)
  })
  const ranges = [...lines.entries()]
    .sort(([left], [right]) => left - right)
    .map(([number, diagnostic]) => {
      const line = props.state.doc.line(number)
      return Decoration.widget({
        widget: new InlineDiagnosticWidget(diagnostic),
        side: 1,
      }).range(line.to)
    })
  return Decoration.set(ranges, true)
}

class InlineDiagnosticsView {
  decorations: DecorationSet

  constructor(view: EditorView) {
    this.decorations = decorationsFor({ state: view.state })
  }

  update(update: ViewUpdate): void {
    if (
      update.docChanged ||
      update.transactions.some((transaction) =>
        transaction.effects.some((effect) => effect.is(setDiagnosticsEffect)),
      )
    )
      this.decorations = decorationsFor({ state: update.state })
  }
}

/**
 * Shows one diagnostic message at the end of its line, like an editor error
 * lens. The lint tooltip and squiggles stay available for the full message.
 */
export const inlineDiagnostics = ViewPlugin.fromClass(InlineDiagnosticsView, {
  decorations: (value) => value.decorations,
})
