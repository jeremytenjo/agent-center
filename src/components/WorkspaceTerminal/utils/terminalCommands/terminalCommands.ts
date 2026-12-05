export const sentCommands = new Set<string>()

/**
 * Lets the next panel mounted with this session key send its command again.
 * A replaced panel unmounts before its command finishes, so it never clears
 * its own entry.
 */
export function forgetTerminalCommand(props: {
  sessionKey: string
  workspaceId: string
}): void {
  sentCommands.delete(`${props.sessionKey}@${props.workspaceId}`)
}
