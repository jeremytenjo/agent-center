import { realpath } from 'node:fs/promises'
import { resolveActivityProject } from '../../../../core/activity/projectActivity/projectActivity'
import { getDatabase } from '../../../../core/database/databaseConnection/databaseConnection'
import type { WritingStore } from '../writing/writingProfiles/writingProfiles'
import {
  readProjectStyleFile,
  writeProjectStyleFile,
} from './projectStyleFile/projectStyleFile'

/** The Content Studio styles a person sets globally and may override per project. */
export type StyleKind = 'writing' | 'video'

type StoredStyleConfig = { prompt?: string }

export type StyleState = {
  global: { prompt: string; updatedAt: string | null }
  project: { override: boolean; prompt: string; updatedAt: string | null }
  effective: { source: 'project' | 'global' | 'default' | 'none'; prompt: string }
}

// Global styles are installation settings in the database; project overrides
// are files in the project (`projectStyleFile`).
const globalStyleId = (props: { kind: StyleKind }) => `global-${props.kind}-style`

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
 * Reads a style's global prompt, the current project's optional override, and
 * the effective style for this project. A blank global or project style falls
 * back to `fallback` when the style has a built-in default.
 */
export function readStyleSetting(props: {
  store: WritingStore
  kind: StyleKind
  fallback?: string
}): { style: StyleState } {
  const globalRow = readRow({ store: props.store, id: globalStyleId(props) })
  const projectFile = readProjectStyleFile({
    repositoryRoot: props.store.project.repositoryRoot,
    kind: props.kind,
  })
  const globalPrompt =
    typeof globalRow.config?.prompt === 'string' ? globalRow.config.prompt : ''
  const projectOverride = projectFile.override
  const projectPrompt = projectFile.prompt
  const fallback: StyleState['effective'] = props.fallback?.trim()
    ? { source: 'default', prompt: props.fallback }
    : { source: 'none', prompt: '' }

  const effective: StyleState['effective'] = projectOverride
    ? projectPrompt.trim()
      ? { source: 'project', prompt: projectPrompt }
      : fallback
    : globalPrompt.trim()
      ? { source: 'global', prompt: globalPrompt }
      : fallback

  return {
    style: {
      global: { prompt: globalPrompt, updatedAt: globalRow.updatedAt },
      project: {
        override: projectOverride,
        prompt: projectPrompt,
        updatedAt: projectFile.updatedAt,
      },
      effective,
    },
  }
}

/** Saves either a style's global prompt (database) or this project's override file. */
export function saveStyleSetting(props: {
  store: WritingStore
  kind: StyleKind
  scope: 'global' | 'project'
  prompt: string
  override?: boolean
  fallback?: string
}): { style: StyleState } {
  if (props.scope === 'project') {
    writeProjectStyleFile({
      repositoryRoot: props.store.project.repositoryRoot,
      kind: props.kind,
      override: Boolean(props.override),
      prompt: props.prompt,
    })
  } else {
    const now = new Date().toISOString()
    const config: StoredStyleConfig = { prompt: props.prompt }
    // Global styles share the writing profile table as archived rows, so profile lists skip them.
    props.store.database
      .prepare(`
      INSERT INTO writing_profiles(id, project_id, name, config, is_default, archived, active_version, created_at, updated_at)
      VALUES (?, NULL, ?, ?, 0, 1, NULL, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        config = excluded.config,
        updated_at = excluded.updated_at
    `)
      .run(
        globalStyleId(props),
        `Global ${props.kind} style`,
        JSON.stringify(config),
        now,
        now,
      )
  }

  return readStyleSetting({
    store: props.store,
    kind: props.kind,
    fallback: props.fallback,
  })
}

/**
 * Loads a style's effective prompt (project override, global, or built-in
 * default) for a repository root; the fallback, or none, when unavailable.
 */
export async function readEffectiveStyleForRoot(props: {
  root: string
  kind: StyleKind
  fallback?: string
}): Promise<StyleState['effective']> {
  const unavailable: StyleState['effective'] = props.fallback?.trim()
    ? { source: 'default', prompt: props.fallback }
    : { source: 'none', prompt: '' }
  try {
    const root = await realpath(props.root)
    const { project } = await resolveActivityProject({ root })
    const { database } = getDatabase({ repositoryRoot: project.repositoryRoot })
    return readStyleSetting({
      store: { database, project },
      kind: props.kind,
      fallback: props.fallback,
    }).style.effective
  } catch {
    return unavailable
  }
}
