const ANSI_PATTERN = /\u001b\[[0-9;?]*[ -/]*[@-~]/g

export function stripTerminalAnsi(text: string): string {
  return text.replace(ANSI_PATTERN, '').replace(/\r/g, '')
}

const MAX_FAILURE_LINES = 200

export function terminalFailureMessage(props: {
  output?: string
  exitCode?: number
  fallback: string
}): string {
  const plain = props.output ? stripTerminalAnsi(props.output) : ''
  const rawLines = plain.split('\n').map((line) => line.trimEnd())
  const firstNonEmpty = rawLines.findIndex((line) => line.trim().length > 0)
  if (firstNonEmpty >= 0) {
    let lastNonEmpty = rawLines.length - 1
    while (lastNonEmpty > firstNonEmpty && rawLines[lastNonEmpty]!.trim().length === 0)
      lastNonEmpty -= 1
    const lines = rawLines.slice(firstNonEmpty, lastNonEmpty + 1)
    const errorLike = (line: string) =>
      /npm error/i.test(line) ||
      /(^|\s)[A-Za-z]*Error(?:\s*\[[^\]]+\])?[:!]/i.test(line) ||
      /\b(ERR!|ERR_[A-Z0-9_]+|ENOENT|failed|cannot|can't)\b/i.test(line) ||
      line.includes('✖')
    const firstErrorIndex = lines.findIndex((line) => errorLike(line.trim()))
    const selected = firstErrorIndex >= 0 ? lines.slice(firstErrorIndex) : lines
    return selected.slice(-MAX_FAILURE_LINES).join('\n')
  }
  if (typeof props.exitCode === 'number' && props.exitCode !== 0) {
    return `Shell exited with code ${props.exitCode}.`
  }
  return props.fallback
}

export function summarizeTerminalOutputForFailure(history: string): string {
  return stripTerminalAnsi(history).slice(-12_000)
}

/** The line a terminal tab shows after the Debug page terminated its process. */
export function terminalTerminatedMessage(props: { at?: string }): string {
  const at = props.at ? new Date(props.at) : null
  const when = at && Number.isFinite(at.getTime()) ? ` at ${at.toLocaleTimeString()}` : ''
  return `Terminated from the Debug page${when}.`
}
