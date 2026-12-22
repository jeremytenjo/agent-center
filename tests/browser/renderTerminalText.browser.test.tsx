import { expect, test } from 'vitest'

import { renderTerminalText } from '../../src/modules/workspace/ui/WorkspaceTerminal/utils/renderTerminalText/renderTerminalText'
import { terminalFailureMessage } from '../../src/modules/workspace/core/terminalFailureMessage/terminalFailureMessage'

// What zsh with syntax highlighting printed for `npm run dev; exit` inside the
// panel's screen session, captured from the app: the highlighter moves the
// cursor back and repaints "npm" and "exit" in color.
const zshScriptExit =
  '\u001b[!p\u001b[?3;4l\u001b[4l\u001b>\u001b[4l\u001b[?1h\u001b=\u001b[0m\u001b(B\u001b[1;45r\u001b[H\u001b[2J\u001b[H\u001b[2Jnpm run dev; exit\r\n' +
  '\u001b[1m\u001b[7m%\u001b[0m\u001b[1m\u001b[0m' +
  ' '.repeat(40) +
  '\r \b\u001b[J\n\u001b[A' +
  '\u001b[34m/tmp/\u001b[1m\u001b[94mproject\u001b[0m\u001b[34m \u001b[32m\u001b[92mmain\u001b[39m\r\n' +
  '\u001b[32m\u001b[92m❯\u001b[39m \u001b[Kn\bnpm run dev; exit\u001b[17D\u001b[32mnpm\u001b[39m\u001b[10C\u001b[32mexit\u001b[39m\r\n' +
  '\n> dev\r\n> node -e ""\r\n\n⠙\b\u001b[K\u001b[?1l\u001b>\u001b[45;1H\r\n[screen is terminating]\r\n'

test('replays redraws so a finished script reads the way it looked', async () => {
  const { text } = await renderTerminalText({ output: zshScriptExit, cols: 80 })
  const message = terminalFailureMessage({ output: text, fallback: 'ended' })
  expect(message).toContain('❯ npm run dev; exit\n')
  expect(message).toContain('> dev\n> node -e ""')
  expect(message).not.toMatch(/exitnpm|nnpm|\(B|⠙/)
  // eslint-disable-next-line no-control-regex
  expect(message).not.toMatch(/[\u0000-\u0008\u001b]/)
})

test('joins a long line the terminal wrapped', async () => {
  const long = 'x'.repeat(50)
  const { text } = await renderTerminalText({ output: `${long}\r\nnext`, cols: 20 })
  expect(text).toBe(`${long}\nnext`)
})
