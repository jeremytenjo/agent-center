import { Terminal } from '@xterm/xterm'

/**
 * The text a terminal shows after replaying `output`: cursor moves,
 * backspaces, carriage returns, and redraws (such as a shell's syntax
 * highlighting) are applied by an off-screen xterm instead of being stripped,
 * so the result reads the way the output looked on screen.
 */
export async function renderTerminalText(props: {
  output: string
  cols: number
}): Promise<{ text: string }> {
  const terminal = new Terminal({
    cols: Math.max(20, props.cols),
    rows: 10,
    scrollback: 5_000,
    allowProposedApi: true,
    // The process ran on a pty that already translated newlines.
    convertEol: true,
  })
  try {
    await new Promise<void>((resolve) => terminal.write(props.output, resolve))
    const buffer = terminal.buffer.active
    const lines = Array.from({ length: buffer.length }, (_, index) => {
      const line = buffer.getLine(index)
      return {
        text: line?.translateToString(true) ?? '',
        wrapped: line?.isWrapped ?? false,
      }
    })
    // A wrapped line continues the one before it.
    const text = lines
      .reduce<string[]>((joined, line) => {
        if (line.wrapped && joined.length > 0) joined[joined.length - 1] += line.text
        else joined.push(line.text)
        return joined
      }, [])
      .join('\n')
      .trimEnd()
    return { text }
  } finally {
    terminal.dispose()
  }
}
