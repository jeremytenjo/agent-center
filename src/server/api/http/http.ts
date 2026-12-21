import { createHash } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  AgentCenterError,
  ERROR_CODES,
  isAgentCenterError,
} from '../../../core/errors/AgentCenterError'

export function sendJson(props: {
  response: ServerResponse
  status: number
  body: unknown
}): void {
  const raw = JSON.stringify(props.body)
  props.response.setHeader('Content-Type', 'application/json; charset=utf-8')
  props.response.setHeader('Cache-Control', 'no-store')
  // A polled GET carries its body's hash, so a client that sends it back gets
  // a bodyless 304 while nothing changed (`apiGet` keeps the parsed answer).
  const request = props.response.req as IncomingMessage | undefined
  if (props.status === 200 && request?.method === 'GET') {
    const etag = `"${createHash('sha1').update(raw).digest('base64url')}"`
    props.response.setHeader('ETag', etag)
    if (request.headers['if-none-match'] === etag) {
      props.response.statusCode = 304
      props.response.end()
      return
    }
  }
  props.response.statusCode = props.status
  props.response.end(raw)
}

export function sendError(props: { response: ServerResponse; error: unknown }): void {
  if (isAgentCenterError(props.error)) {
    const status =
      props.error.code === ERROR_CODES.featureNotFound ||
      props.error.code === ERROR_CODES.taskNotFound ||
      props.error.code === ERROR_CODES.selectionNotFound
        ? 404
        : props.error.code === ERROR_CODES.validationFailed ||
            props.error.code === ERROR_CODES.planNotApproved ||
            props.error.code === ERROR_CODES.planStale ||
            props.error.code === ERROR_CODES.invalidTransition
          ? 409
          : props.error.code === ERROR_CODES.invalidArguments
            ? 400
            : props.error.code === ERROR_CODES.repositoryBoundary ||
                props.error.code === ERROR_CODES.featureScope
              ? 403
              : props.error.code === ERROR_CODES.staleVersion ||
                  props.error.code === ERROR_CODES.conflict
                ? 409
                : 500
    sendJson({ response: props.response, status, body: props.error.toJSON() })
    return
  }
  sendJson({
    response: props.response,
    status: 500,
    body: {
      error: {
        code: ERROR_CODES.internal,
        message: props.error instanceof Error ? props.error.message : String(props.error),
      },
    },
  })
}

export async function readBody(props: {
  request: IncomingMessage
  maxBytes?: number
}): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of props.request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.length
    if (size > (props.maxBytes ?? 64 * 1024)) {
      throw new AgentCenterError({
        code: ERROR_CODES.invalidArguments,
        message: 'Request body exceeds the allowed size.',
      })
    }
    chunks.push(buffer)
  }
  if (size === 0) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch (error) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: `Request body is not valid JSON: ${(error as Error).message}`,
    })
  }
}
