import { closeSync, readFileSync } from 'node:fs'

const TOKEN_KEY = Symbol.for('agent-center.host-token')

type TokenHolder = { [TOKEN_KEY]?: { token: string | undefined } }

/**
 * The desktop host token, read once per process.
 *
 * The desktop app writes it to an inherited pipe (the file descriptor named by
 * `AGENT_CENTER_HOST_TOKEN_FD`) instead of the environment: a process's initial
 * environment stays readable to every process of the same OS user (`ps eww`),
 * even after `process.env` forgets it, and agents run as that user. The
 * environment variable remains a fallback for tests and scripted servers,
 * never for a server the desktop started (`AGENT_CENTER_DESKTOP=1`).
 * Both are removed from this process's environment, so nothing it spawns
 * inherits them. The value is cached because Vite can evaluate the API module
 * again when it restarts, and the pipe can be read only once.
 */
export function readHostToken(): { token: string | undefined } {
  const holder = globalThis as TokenHolder
  const cached = holder[TOKEN_KEY]
  if (cached) return { token: cached.token }
  const descriptor = Number(process.env.AGENT_CENTER_HOST_TOKEN_FD)
  const fromEnv = process.env.AGENT_CENTER_PUBLISHING_HOST_TOKEN
  delete process.env.AGENT_CENTER_HOST_TOKEN_FD
  delete process.env.AGENT_CENTER_PUBLISHING_HOST_TOKEN
  // A server the desktop started gets the token only from its pipe; the
  // environment fallback exists for tests and scripted servers, and must not
  // let an inherited variable stand in for the desktop's credential.
  const desktop = process.env.AGENT_CENTER_DESKTOP === '1'
  let token = desktop ? undefined : fromEnv?.trim() || undefined
  if (Number.isInteger(descriptor) && descriptor > 2) {
    try {
      token = readFileSync(descriptor, 'utf8').trim() || token
    } catch {
      // No readable pipe: keep the fallback, so mutations stay host-only.
    }
    try {
      closeSync(descriptor)
    } catch {
      /* Already closed. */
    }
  }
  holder[TOKEN_KEY] = { token }
  return { token }
}
