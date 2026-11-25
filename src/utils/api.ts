import { getActiveProviderScope } from '../lib/providerScope/providerScope'
import { getActiveWorkspaceId } from '../lib/workspaceScope/workspaceScope'

export type ApiErrorBody = {
  error?: { code?: string; message?: string }
}

// The standalone app serves its API from the same origin. An embedded build
// points at the Agent Center server explicitly instead.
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

export async function apiGet<T>(props: {
  path: string
  signal?: AbortSignal
}): Promise<T> {
  const response = await fetch(apiUrl(props.path), {
    method: 'GET',
    headers: { Accept: 'application/json', ...workspaceHeaders() },
    signal: props.signal,
  })
  if (!response.ok) throw new Error(await readError(response))
  return (await response.json()) as T
}

export async function apiPost<T>(props: { path: string; body: unknown }): Promise<T> {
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
  return (await response.json()) as T
}

export async function apiDelete<T>(props: { path: string; body: unknown }): Promise<T> {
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
  return (await response.json()) as T
}
