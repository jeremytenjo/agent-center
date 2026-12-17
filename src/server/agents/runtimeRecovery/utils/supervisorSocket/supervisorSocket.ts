import { createHash } from 'node:crypto'
import { createConnection } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  ERROR_CODES,
  AgentCenterError,
  type ErrorCode,
} from '../../../../../core/errors/AgentCenterError'

/**
 * The runtime supervisor's socket and its line-delimited JSON client. Kept
 * apart from the supervisor so a caller that only reads, such as the phone
 * push watcher in the desktop host, can talk to a running supervisor without
 * loading or starting one.
 */
export const digest = (value: string): string =>
  createHash('sha256').update(value).digest('hex').slice(0, 24)
export const directoryFor = (root: string): string =>
  join(tmpdir(), `ac-runtime-${process.getuid?.() ?? 'user'}-${digest(root)}`)
export const socketFor = (root: string): string => join(directoryFor(root), 'socket')

export function request(props: {
  root: string
  method: string
  args?: unknown
  timeout?: number
}): Promise<any> {
  return new Promise((resolve, reject) => {
    const socket = createConnection(socketFor(props.root))
    let buffer = ''
    const timer = setTimeout(
      () =>
        socket.destroy(
          new Error('Agent runtime request timed out; its outcome may be unknown.'),
        ),
      props.timeout ?? 45000,
    )
    socket.setEncoding('utf8')
    socket.on('connect', () =>
      socket.write(`${JSON.stringify({ method: props.method, args: props.args })}\n`),
    )
    socket.on('data', (chunk: string) => {
      buffer += chunk
      if (buffer.length > 50_000_000) {
        socket.destroy(new Error('Agent runtime response exceeded the limit.'))
        return
      }
      const newline = buffer.indexOf('\n')
      if (newline < 0) return
      clearTimeout(timer)
      socket.end()
      try {
        const response = JSON.parse(buffer.slice(0, newline)) as {
          value?: unknown
          error?:
            | string
            | { message: string; code?: string; details?: Record<string, unknown> }
        }
        // A supervisor started before this build answers with this message for a
        // method it does not know, so the fix is to restart it after its runs end.
        const staleMessage =
          'The running agent supervisor is out of date. After its active agents finish, restart the supervisor to use this conversation.'
        if (!response.error) resolve(response.value)
        else if (typeof response.error === 'string')
          reject(
            new Error(
              response.error === 'Unknown agent runtime operation.'
                ? staleMessage
                : response.error,
            ),
          )
        else if (response.error.message === 'Unknown agent runtime operation.')
          reject(new Error(staleMessage))
        else if (
          response.error.code &&
          Object.values(ERROR_CODES).includes(response.error.code as ErrorCode)
        )
          reject(
            new AgentCenterError({
              code: response.error.code as ErrorCode,
              message: response.error.message,
              details: response.error.details,
            }),
          )
        else reject(new Error(response.error.message))
      } catch (error) {
        reject(error)
      }
    })
    socket.on('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    socket.on('end', () => {
      clearTimeout(timer)
      if (!buffer.includes('\n'))
        reject(
          Object.assign(
            new Error('Agent runtime disconnected; its outcome may be unknown.'),
            { code: 'AC_RUNTIME_NO_REPLY' },
          ),
        )
    })
  })
}

export async function ping(props: { root: string }): Promise<boolean> {
  try {
    return (
      (await request({ root: props.root, method: 'ping', timeout: 750 })) === props.root
    )
  } catch {
    return false
  }
}
