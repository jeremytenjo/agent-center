/**
 * Whether a quit request exits Agent Center. On macOS it keeps running in the
 * menu bar for every quit (⌘Q, the Dock, ⌘Tab) until something allows it:
 * Quit in the menu bar menu, a system shutdown or logout, or SIGTERM. Test
 * runs quit normally, because Playwright closes the app with `app.quit()`.
 */
export function createQuitPolicy(props: {
  platform: string
  env: Record<string, string | undefined>
}) {
  let allowed = props.platform !== 'darwin' || props.env.AGENT_CENTER_TEST === '1'
  return {
    allow: () => {
      allowed = true
    },
    exits: () => allowed,
  }
}
