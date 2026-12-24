import type { ILinkProvider, Terminal } from '@xterm/xterm'
import { findTerminalFileLinks } from '../../terminalFileLinks/terminalFileLinks'

/** Links file paths in terminal output; Option, Command or Control-click opens the file. */
export function terminalFileLinkProvider(props: {
  terminal: Terminal
  rootPath: () => string | undefined
}): ILinkProvider {
  const { terminal } = props
  return {
    provideLinks(bufferLineNumber, callback) {
      const line = terminal.buffer.active.getLine(bufferLineNumber - 1)
      if (!line) {
        callback(undefined)
        return
      }
      const lineText = line.translateToString(true)
      const matches = findTerminalFileLinks({
        lineText,
        rootPath: props.rootPath(),
      })
      if (matches.length === 0) {
        callback(undefined)
        return
      }
      callback(
        matches.map((match) => ({
          range: {
            start: { x: match.startX, y: bufferLineNumber },
            end: { x: match.endX, y: bufferLineNumber },
          },
          text: match.raw,
          decorations: { pointerCursor: true, underline: true },
          activate(event) {
            if (!event.altKey && !event.metaKey && !event.ctrlKey) return
            window.dispatchEvent(
              new CustomEvent('workspace-open-file', {
                detail: {
                  path: match.path,
                  ...(match.line !== undefined ? { line: match.line } : {}),
                  ...(match.column !== undefined ? { column: match.column } : {}),
                },
              }),
            )
            window.dispatchEvent(
              new CustomEvent('workspace-show-panel', { detail: 'main' }),
            )
          },
        })),
      )
    },
  }
}
