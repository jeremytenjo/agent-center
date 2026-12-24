import type { ITheme } from '@xterm/xterm'

/** The terminal colors, read from the app's current theme tokens. */
export function terminalTheme(element: HTMLElement): ITheme {
  const styles = getComputedStyle(element)
  const color = (name: string) => styles.getPropertyValue(name).trim()
  return {
    background: color('--background'),
    foreground: color('--foreground'),
    cursor: color('--foreground'),
    cursorAccent: color('--background'),
    selectionBackground: color('--accent'),
    black: color('--muted-foreground'),
    red: color('--destructive'),
    green: color('--success'),
    yellow: color('--warning'),
    blue: color('--chart-1'),
    magenta: color('--chart-4'),
    cyan: color('--chart-1'),
    white: color('--foreground'),
    brightBlack: color('--muted-foreground'),
    brightRed: color('--destructive'),
    brightGreen: color('--success'),
    brightYellow: color('--warning'),
    brightBlue: color('--chart-1'),
    brightMagenta: color('--chart-4'),
    brightCyan: color('--chart-1'),
    brightWhite: color('--foreground'),
  }
}
