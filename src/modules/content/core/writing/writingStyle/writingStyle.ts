import { realpath } from 'node:fs/promises'
import { resolveActivityProject } from '../../../../../core/activity/projectActivity/projectActivity'
import { getDatabase } from '../../../../../core/database/databaseConnection/databaseConnection'
import type { WritingStore } from '../writingProfiles/writingProfiles'

const GLOBAL_STYLE_ID = 'global-writing-style'
const projectStyleId = (props: { projectId: string }): string =>
  `project-writing-style:${props.projectId}`

type StoredStyleConfig = {
  prompt?: string
  override?: boolean
}

export type WritingStyleState = {
  global: { prompt: string; updatedAt: string | null }
  project: { override: boolean; prompt: string; updatedAt: string | null }
  effective: { source: 'project' | 'global' | 'none'; prompt: string }
}

function readRow(props: { store: WritingStore; id: string }): {
  config: StoredStyleConfig | null
  updatedAt: string | null
} {
  const row = props.store.database
    .prepare('SELECT config, updated_at FROM writing_profiles WHERE id = ?')
    .get(props.id) as { config?: unknown; updated_at?: unknown } | undefined
  if (!row || typeof row.config !== 'string') return { config: null, updatedAt: null }
  try {
    return {
      config: JSON.parse(row.config) as StoredStyleConfig,
      updatedAt: typeof row.updated_at === 'string' ? row.updated_at : null,
    }
  } catch {
    return { config: null, updatedAt: null }
  }
}

/**
 * Reads the global writing style prompt, the current project's optional
 * override, and the effective writing style that applies to this project.
 */
export function readWritingStyle(props: { store: WritingStore }): {
  style: WritingStyleState
} {
  const globalRow = readRow({ store: props.store, id: GLOBAL_STYLE_ID })
  const projectRow = readRow({
    store: props.store,
    id: projectStyleId({ projectId: props.store.project.projectId }),
  })
  const globalPrompt =
    typeof globalRow.config?.prompt === 'string' ? globalRow.config.prompt : ''
  const projectOverride = Boolean(projectRow.config?.override)
  const projectPrompt =
    typeof projectRow.config?.prompt === 'string' ? projectRow.config.prompt : ''

  const effective: WritingStyleState['effective'] = projectOverride
    ? projectPrompt.trim()
      ? { source: 'project', prompt: projectPrompt }
      : { source: 'none', prompt: '' }
    : globalPrompt.trim()
      ? { source: 'global', prompt: globalPrompt }
      : { source: 'none', prompt: '' }

  return {
    style: {
      global: { prompt: globalPrompt, updatedAt: globalRow.updatedAt },
      project: {
        override: projectOverride,
        prompt: projectPrompt,
        updatedAt: projectRow.updatedAt,
      },
      effective,
    },
  }
}

/** Saves either the global writing style or this project's override. */
export function saveWritingStyle(props: {
  store: WritingStore
  scope: 'global' | 'project'
  prompt: string
  override?: boolean
}): { style: WritingStyleState } {
  const now = new Date().toISOString()
  const isGlobal = props.scope === 'global'
  const id = isGlobal
    ? GLOBAL_STYLE_ID
    : projectStyleId({ projectId: props.store.project.projectId })
  const projectId = isGlobal ? null : props.store.project.projectId
  const name = isGlobal ? 'Global writing style' : 'Project writing style'
  const config: StoredStyleConfig = isGlobal
    ? { prompt: props.prompt }
    : { prompt: props.prompt, override: Boolean(props.override) }

  props.store.database
    .prepare(`
    INSERT INTO writing_profiles(id, project_id, name, config, is_default, archived, active_version, created_at, updated_at)
    VALUES (?, ?, ?, ?, 0, 1, NULL, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      config = excluded.config,
      updated_at = excluded.updated_at
  `)
    .run(id, projectId, name, JSON.stringify(config), now, now)

  return readWritingStyle({ store: props.store })
}

/**
 * Loads the effective writing style (project override or global default) for a
 * repository root, returning `{ source: 'none', prompt: '' }` when unavailable.
 */
export async function readEffectiveWritingStyleForRoot(props: {
  root: string
}): Promise<WritingStyleState['effective']> {
  try {
    const root = await realpath(props.root)
    const { project } = await resolveActivityProject({ root })
    const { database } = getDatabase({ repositoryRoot: project.repositoryRoot })
    return readWritingStyle({ store: { database, project } }).style.effective
  } catch {
    return { source: 'none', prompt: '' }
  }
}
