// CSI (colors, cursor moves), OSC (titles, links) up to BEL or ST, charset
// designations such as ESC ( B, and two-character escapes such as ESC = and ESC >.
// Matching escape and bell characters is the point of this pattern.
const ANSI_PATTERN =
  // eslint-disable-next-line no-control-regex
  /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[()*+][0-9A-Za-z]|\u001b[=>78MDEHc]/g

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

/**
 * The raw tail of a session's output, escape sequences included, so the client
 * can replay it through a terminal (see renderTerminalText) instead of reading
 * redraws as text.
 */
export function summarizeTerminalOutputForFailure(history: string): string {
  return history.slice(-12_000)
}

/** The line a terminal tab shows after the Debug page terminated its process. */
export function terminalTerminatedMessage(props: { at?: string }): string {
  const at = props.at ? new Date(props.at) : null
  const when = at && Number.isFinite(at.getTime()) ? ` at ${at.toLocaleTimeString()}` : ''
  return `Terminated from the Debug page${when}.`
}
