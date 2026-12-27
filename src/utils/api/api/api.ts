import type { ZodType } from 'zod'

import { getActiveProviderScope } from '../../../modules/providers/lib/providerScope/providerScope'
import { getActiveWorkspaceId } from '../../../modules/workspace/lib/workspaceScope/workspaceScope'

export type ApiErrorBody = {
  error?: { code?: string; message?: string }
}

// The app serves its API from the same origin. Tests point at a server explicitly.
let apiBase = ''

export function setApiBase(base: string): void {
  apiBase = base.replace(/\/+$/, '')
}

/** Absolute URL for an API path, when this build runs outside the app origin. */
export function apiUrl(path: string): string {
  if (!apiBase || !path.startsWith('/api/')) return path
  return `${apiBase}${path}`
}

/** Project endpoints scope to the workspace and provider accounts the client selected. */
function workspaceHeaders(): Record<string, string> {
  return {
    'X-Ac-Workspace': getActiveWorkspaceId(),
    ...(getActiveProviderScope() === 'global' ? { 'X-Ac-Provider-Scope': 'global' } : {}),
  }
}

/** A failed API call, with the server's error code when it sent one. */
export class ApiError extends Error {
  readonly code: string | undefined
  readonly status: number
  constructor(props: { message: string; code?: string; status: number }) {
    super(props.message)
    this.name = 'ApiError'
    this.code = props.code
    this.status = props.status
  }
}

/** The phone gateway's answer for an action it only allows on the Mac. */
export const MAC_ONLY_ERROR_CODE = 'MAC_ONLY'

const macOnlyMessage = 'This action is only available on your Mac.'

export function isMacOnlyError(error: unknown): boolean {
  return (
    (error instanceof ApiError && error.code === MAC_ONLY_ERROR_CODE) ||
    (error instanceof Error && isMacOnlyMessage(error.message))
  )
}

/** For components that keep only the message of a failed call. */
export function isMacOnlyMessage(message: string): boolean {
  return message.trim() === macOnlyMessage
}

async function readError(response: Response): Promise<ApiError> {
  const text = await response.text().catch(() => '')
  const fallback = `${response.status} ${response.statusText}`
  try {
    const parsed = JSON.parse(text) as ApiErrorBody
    return new ApiError({
      message: parsed.error?.message ?? fallback,
      code: parsed.error?.code,
      status: response.status,
    })
  } catch {
    return new ApiError({ message: text || fallback, status: response.status })
  }
}

/**
 * Reads a JSON response. With a schema, the body is validated at runtime, so a
 * server change that breaks the client fails here with a clear message instead
 * of as an undefined field somewhere in a component.
 */
async function readJson<T>(props: {
  response: Response
  path: string
  schema?: ZodType<T>
}): Promise<T> {
  const body: unknown = await props.response.json()
  if (!props.schema) return body as T
  const parsed = props.schema.safeParse(body)
  if (!parsed.success)
    throw new Error(
      `The server answered ${props.path} with an unexpected shape: ${parsed.error.issues
        .slice(0, 3)
        .map((issue) => `${issue.path.join('.') || '(root)'} ${issue.message}`)
        .join('; ')}`,
    )
  return parsed.data
}

/** Most recent answers by request, so an unchanged poll is a bodyless 304. */
const revalidated = new Map<string, { etag: string; data: unknown }>()
const MAX_REVALIDATED = 64

export async function apiGet<T>(props: {
  path: string
  signal?: AbortSignal
  schema?: ZodType<T>
}): Promise<T> {
  const url = apiUrl(props.path)
  const headers = workspaceHeaders()
  const key = `${url}\n${JSON.stringify(headers)}`
  const previous = revalidated.get(key)
  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      ...headers,
      ...(previous ? { 'If-None-Match': previous.etag } : {}),
    },
    signal: props.signal,
  })
  if (response.status === 304 && previous) {
    revalidated.delete(key)
    revalidated.set(key, previous)
    return previous.data as T
  }
  if (!response.ok) throw await readError(response)
  const data = await readJson({ response, path: props.path, schema: props.schema })
  const etag = response.headers.get('ETag')
  revalidated.delete(key)
  if (etag) {
    revalidated.set(key, { etag, data })
    if (revalidated.size > MAX_REVALIDATED)
      revalidated.delete(revalidated.keys().next().value as string)
  }
  return data
}

export async function apiPost<T>(props: {
  path: string
  body: unknown
  schema?: ZodType<T>
}): Promise<T> {
  const response = await fetch(apiUrl(props.path), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...workspaceHeaders(),
    },
    body: JSON.stringify(props.body),
  })
  if (!response.ok) throw await readError(response)
  return readJson({ response, path: props.path, schema: props.schema })
}

export async function apiUpload<T>(props: {
  path: string
  body: Blob
  contentType?: string
  schema?: ZodType<T>
}): Promise<T> {
  const response = await fetch(apiUrl(props.path), {
    method: 'POST',
    headers: {
      'Content-Type': props.contentType ?? 'application/octet-stream',
      Accept: 'application/json',
      ...workspaceHeaders(),
    },
    body: props.body,
  })
  if (!response.ok) throw await readError(response)
  return readJson({ response, path: props.path, schema: props.schema })
}

export async function apiDelete<T>(props: {
  path: string
  body: unknown
  schema?: ZodType<T>
}): Promise<T> {
  const response = await fetch(apiUrl(props.path), {
    method: 'DELETE',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...workspaceHeaders(),
    },
    body: JSON.stringify(props.body),
  })
  if (!response.ok) throw await readError(response)
  return readJson({ response, path: props.path, schema: props.schema })
}
