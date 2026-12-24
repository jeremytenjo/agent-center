import { fileURLToPath } from 'node:url'

import {
  type Diagnostic,
  realPathOrSelf,
  lineStarts,
} from '../../../fileEditingShared/fileEditingShared'
import type { OxlintLspSession } from '../../oxlintSession'

export type OxlintLspMessage = {
  id?: number | string
  method?: string
  params?: {
    uri?: string
    items?: unknown[]
    diagnostics?: {
      range: {
        start: { line: number; character: number }
        end: { line: number; character: number }
      }
      severity?: number
      message: string
      code?: string | number
    }[]
  }
}

/**
 * Splits complete `Content-Length` framed messages off the front of a buffer.
 * An error means the stream is unreadable and the session must stop.
 */
export function readLspFrames(buffer: Buffer): {
  messages: OxlintLspMessage[]
  rest: Buffer
  error?: string
} {
  const messages: OxlintLspMessage[] = []
  let rest = buffer
  while (true) {
    const boundary = rest.indexOf('\r\n\r\n')
    if (boundary < 0) return { messages, rest }
    const match = /content-length:\s*(\d+)/i.exec(rest.subarray(0, boundary).toString())
    if (!match) return { messages, rest, error: 'Invalid lint response.' }
    const end = boundary + 4 + Number(match[1])
    if (rest.length < end) return { messages, rest }
    try {
      messages.push(
        JSON.parse(rest.subarray(boundary + 4, end).toString()) as OxlintLspMessage,
      )
    } catch {
      return { messages, rest, error: 'Invalid lint response.' }
    }
    rest = rest.subarray(end)
  }
}

/**
 * Applies one message from the language server: the initialize response,
 * server requests (answered with empty settings), and published diagnostics.
 */
export function handleOxlintMessage(props: {
  session: OxlintLspSession
  message: OxlintLspMessage
  onInitialized: () => void
}): void {
  const { session, message } = props
  if (message.id === 1 && !message.method) {
    props.onInitialized()
    return
  }
  if (message.id !== undefined && message.method) {
    const count =
      message.method === 'workspace/configuration'
        ? Array.isArray(message.params?.items)
          ? message.params.items.length
          : 1
        : undefined
    session.send({
      jsonrpc: '2.0',
      id: message.id,
      result: count === undefined ? null : Array.from({ length: count }, () => ({})),
    })
    return
  }
  if (
    message.method !== 'textDocument/publishDiagnostics' ||
    typeof message.params?.uri !== 'string'
  )
    return
  const normalized = normalizeLspUriPath(message.params.uri)
  const waiter = session.pending.get(normalized)
  if (!waiter) return
  session.pending.delete(normalized)
  clearTimeout(waiter.timer)
  waiter.resolve(
    oxlintDiagnostics({
      text: waiter.text,
      diagnostics: message.params.diagnostics ?? [],
    }),
  )
}

/** Converts LSP ranges into offsets in the linted text, keeping the first 200. */
function oxlintDiagnostics(props: {
  text: string
  diagnostics: NonNullable<NonNullable<OxlintLspMessage['params']>['diagnostics']>
}): Diagnostic[] {
  const starts = lineStarts(props.text)
  return props.diagnostics.slice(0, 200).map((diagnostic) => ({
    from: (starts[diagnostic.range.start.line] ?? 0) + diagnostic.range.start.character,
    to: (starts[diagnostic.range.end.line] ?? 0) + diagnostic.range.end.character,
    severity: diagnostic.severity === 1 ? ('error' as const) : ('warning' as const),
    message: diagnostic.message,
    source: diagnostic.code ? `oxlint: ${diagnostic.code}` : 'oxlint',
  }))
}

export function normalizeLspUriPath(uri: string): string {
  try {
    return realPathOrSelf(fileURLToPath(uri))
  } catch {
    return uri
  }
}
