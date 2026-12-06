import { randomUUID } from 'node:crypto'
import type { WritingStrategyInput } from '../../../../../schemas/writing.schema'
import { contentError } from '../../content/contentRepository/utils/contentFiles'
import { ERROR_CODES } from '../../../../../core/errors/AgentCenterError'
import type { WritingStore } from '../writingProfiles/writingProfiles'

export function readStrategy(props: {
  store: WritingStore
  id: string
  version?: number
  active?: boolean
}) {
  const row = props.store.database
    .prepare(`
    SELECT s.id, s.active_version, s.archived, v.version, v.config, v.created_at
    FROM writing_strategies s JOIN writing_strategy_versions v ON v.strategy_id = s.id
    WHERE s.id = ? AND v.version = COALESCE(?, s.active_version)
  `)
    .get(props.id, props.version ?? null)
  if (!row || (props.active && row.archived && props.version === undefined))
    contentError({
      message: 'Select an available content strategy and version.',
      code: ERROR_CODES.selectionNotFound,
    })
  return {
    strategy: {
      id: props.id,
      activeVersion: Number(row.active_version),
      archived: Boolean(row.archived),
      version: Number(row.version),
      createdAt: String(row.created_at),
      config: JSON.parse(String(row.config)) as WritingStrategyInput,
    },
  }
}

export function listStrategies(props: {
  store: WritingStore
  archived: boolean
  limit: number
  offset: number
}) {
  const strategies = props.store.database
    .prepare(`
    SELECT s.id, s.active_version, s.archived, v.config FROM writing_strategies s
    JOIN writing_strategy_versions v ON v.strategy_id = s.id AND v.version = s.active_version
    WHERE (? OR s.archived = 0)
    ORDER BY json_extract(v.config, '$.name') COLLATE NOCASE, s.id LIMIT ? OFFSET ?
  `)
    .all(Number(props.archived), props.limit, props.offset)
    .map((row) => ({
      id: String(row.id),
      archived: Boolean(row.archived),
      activeVersion: Number(row.active_version),
      config: JSON.parse(String(row.config)) as WritingStrategyInput,
    }))
  return { strategies }
}

export function saveStrategy(props: {
  store: WritingStore
  input: WritingStrategyInput
  id?: string
}) {
  const id = props.id ?? randomUUID()
  const config = JSON.stringify(props.input)
  const database = props.store.database
  let version = 1
  if (props.id) {
    const { strategy } = readStrategy({ store: props.store, id, active: true })
    if (JSON.stringify(strategy.config) === config) return { strategy }
    version = strategy.activeVersion + 1
    database
      .prepare('UPDATE writing_strategies SET active_version = ? WHERE id = ?')
      .run(version, id)
  } else {
    database
      .prepare('INSERT INTO writing_strategies(id, active_version) VALUES (?, ?)')
      .run(id, version)
  }
  database
    .prepare(`
    INSERT INTO writing_strategy_versions(strategy_id, version, config, created_at) VALUES (?, ?, ?, ?)
  `)
    .run(id, version, config, new Date().toISOString())
  return readStrategy({ store: props.store, id })
}

export function setStrategyArchive(props: {
  store: WritingStore
  id: string
  archived: boolean
}) {
  readStrategy({ store: props.store, id: props.id })
  props.store.database
    .prepare('UPDATE writing_strategies SET archived = ? WHERE id = ?')
    .run(Number(props.archived), props.id)
  return readStrategy({ store: props.store, id: props.id })
}
