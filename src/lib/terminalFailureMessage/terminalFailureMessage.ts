const ANSI_PATTERN = /\u001b\[[0-9;?]*[ -/]*[@-~]/g

export function stripTerminalAnsi(text: string): string {
  return text.replace(ANSI_PATTERN, '').replace(/\r/g, '')
}

export function terminalFailureMessage(props: {
  output?: string
  exitCode?: number
  fallback: string
}): string {
  const plain = props.output ? stripTerminalAnsi(props.output) : ''
  const lines = plain
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  const errorLike = (line: string) =>
    /npm error/i.test(line) ||
    /(^|\s)error[:!]/i.test(line) ||
    /\b(ERR!|ENOENT|failed|cannot|can't)\b/i.test(line) ||
    line.includes('✖')
  const errorLines = lines.filter(errorLike)
  const summary = (errorLines.length > 0 ? errorLines : lines).slice(-8)
  if (summary.length > 0) return summary.join('\n')
  if (typeof props.exitCode === 'number' && props.exitCode !== 0) {
    return `Shell exited with code ${props.exitCode}.`
  }
  return props.fallback
}

export function summarizeTerminalOutputForFailure(history: string): string {
  return stripTerminalAnsi(history).slice(-12_000)
}