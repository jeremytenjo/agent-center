import { createHash } from 'node:crypto'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'

/**
 * Per-project layout files: the preview, workspace, sections and terminal
 * layouts, and the workspace a project last showed. Layouts are Electron state
 * of one build; the startup workspace lives in the shared user data.
 */

export const layoutScopes = ['preview', 'workspace', 'sections', 'terminal'] as const
export type LayoutScope = (typeof layoutScopes)[number]

export const workspaceStartupSchema = z.object({
  workspaceId: z.string().regex(/^(main|worktree-[a-f0-9]{12})$/),
  workspaceName: z.string().min(1).max(256),
})

/** Layout requests name their scope directly or as `{ scope, workspaceId }`. */
export function readLayoutRequest(value: unknown): {
  scope: LayoutScope
  workspaceId?: string
} {
  const request =
    typeof value === 'object' && value !== null
      ? (value as { scope?: unknown; workspaceId?: unknown })
      : { scope: value }
  return {
    scope: layoutScopes.find((scope) => scope === request.scope) ?? 'preview',
    ...(typeof request.workspaceId === 'string'
      ? { workspaceId: request.workspaceId.slice(0, 128) }
      : {}),
  }
}

/** Whether a layout request targets the app-wide Global Browser shared across all windows. */
export function isGlobalBrowserLayout(props: {
  scope: LayoutScope
  workspaceId?: string
}): boolean {
  return props.scope === 'workspace' && props.workspaceId === 'global'
}

/** Legacy project-scoped filename used before the Global Browser layout was shared app-wide. */
export function legacyGlobalBrowserLayoutFile(props: {
  stateDirectory: string
  project: string
}): string {
  const hash = createHash('sha256').update(props.project).update('\0global').digest('hex')
  return path.join(props.stateDirectory, `layout-workspace-${hash}.json`)
}

/** A worktree workspace gets its own layout; the main workspace keeps the project's. */
export function layoutFile(props: {
  stateDirectory: string
  project: string
  scope: LayoutScope
  workspaceId?: string
}): string {
  if (isGlobalBrowserLayout(props)) {
    return path.join(props.stateDirectory, 'layout-global-browser.json')
  }
  const prefix = props.scope === 'preview' ? '' : `${props.scope}-`
  const hash = createHash('sha256')
    .update(props.project)
    .update(
      props.workspaceId && props.workspaceId !== 'main' ? `\0${props.workspaceId}` : '',
    )
    .digest('hex')
  return path.join(props.stateDirectory, `layout-${prefix}${hash}.json`)
}

export function startupFile(props: { userData: string; project: string }): string {
  return path.join(
    props.userData,
    `project-startup-${createHash('sha256').update(props.project).digest('hex')}.json`,
  )
}

/** The parsed file, or null when it is missing or unreadable. */
export function readJsonFile(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

export function writeStartupFile(file: string, data: unknown): void {
  writeFileSync(file + '.tmp', JSON.stringify(data), { mode: 0o600 })
  renameSync(file + '.tmp', file)
}
