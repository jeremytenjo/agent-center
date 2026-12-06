import type { ZodType } from 'zod'

import { getActiveProviderScope } from '../lib/providerScope/providerScope'
import { getActiveWorkspaceId } from '../lib/workspaceScope/workspaceScope'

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

async function readError(response: Response): Promise<string> {
  const text = await response.text().catch(() => '')
  try {
    const parsed = JSON.parse(text) as ApiErrorBody
    return parsed.error?.message ?? `${response.status} ${response.statusText}`
  } catch {
    return text || `${response.status} ${response.statusText}`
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

export async function apiGet<T>(props: {
  path: string
  signal?: AbortSignal
  schema?: ZodType<T>
}): Promise<T> {
  const response = await fetch(apiUrl(props.path), {
    method: 'GET',
    headers: { Accept: 'application/json', ...workspaceHeaders() },
    signal: props.signal,
  })
  if (!response.ok) throw new Error(await readError(response))
  return readJson({ response, path: props.path, schema: props.schema })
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
  if (!response.ok) throw new Error(await readError(response))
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
  if (!response.ok) throw new Error(await readError(response))
  return readJson({ response, path: props.path, schema: props.schema })
}
