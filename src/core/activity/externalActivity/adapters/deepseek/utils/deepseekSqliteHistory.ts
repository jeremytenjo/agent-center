import { lstat, realpath } from 'node:fs/promises'
import { join, sep } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { zstdDecompressSync } from 'node:zlib'
import { z } from 'zod'
import type {
  NativeHistoryPage,
  NativeHistorySession,
  NativeHistorySource,
  ParsedNativeRecord,
} from '../../../adapterContract'

const applicationId = 0x44535043
const schemaVersion = 3
const maxSessions = 2048
const maxPayload = 2 * 1024 * 1024
const pageSize = 32
const rowSchema = z.object({
  session_id: z.string().min(1).max(512),
  segment_id: z.number().int().nonnegative(),
  segment_uuid: z.string().min(1).max(512),
  last_seq: z.number().int().min(-1),
  cold: z.number().int().min(0).max(1),
  header: z.string(),
})
const cursorSchema = z.object({
  store: z.string(),
  segment: z.string(),
  seq: z.number().int().min(-1),
  cold: z.boolean(),
  incomplete: z.boolean(),
  provider: z.string().optional(),
  model: z.string().optional(),
})

function cursorFrom(props: { cursor?: string }) {
  try {
    return { position: cursorSchema.safeParse(JSON.parse(props.cursor ?? 'null')).data }
  } catch {
    return { position: undefined }
  }
}

function readSession(props: {
  store: string
  database: DatabaseSync
  row: z.infer<typeof rowSchema>
  session: NativeHistorySession['identity']
  start?: ParsedNativeRecord
  cursor?: string
  parse: (props: { record: unknown }) => ParsedNativeRecord
}): { page?: NativeHistoryPage } {
  const { position } = cursorFrom({ cursor: props.cursor })
  const resume =
    position?.store === props.store &&
    position.segment === props.row.segment_uuid &&
    position.seq <= props.row.last_seq
  const startSeq = resume ? position.seq : -1
  const cold = props.row.cold === 1
  if (resume && position.cold === cold && (cold || startSeq === props.row.last_seq))
    return {}
  const records: NativeHistoryPage['records'] = []
  let incomplete = resume ? position.incomplete : false
  let provider = resume ? position.provider : undefined
  let model = resume ? position.model : undefined
  let seq = startSeq
  let read = 0
  let malformed = 0
  let reason = cold ? 'deepseek-cold-archive' : undefined
  if (!resume)
    props.start?.records?.forEach((record) => records.push({ record, ordinal: 0 }))
  if (!cold) {
    const rows = props.database
      .prepare(`
      SELECT seq, type, time, codec,
        CASE WHEN type IN ('request/context', 'turn/end', 'user/message', 'assistant/message')
          AND length(CAST(data AS BLOB)) <= ? THEN data END AS data
      FROM events WHERE segment_id = ? AND seq > ? AND seq <= ?
      ORDER BY seq LIMIT ?
    `)
      .all(maxPayload, props.row.segment_id, seq, props.row.last_seq, pageSize)
    for (const row of rows) {
      read += 1
      const ordinal = Number(row.seq)
      if (ordinal !== seq + 1) {
        incomplete = true
        reason = 'deepseek-sqlite-sequence-gap'
      }
      seq = ordinal
      if (
        !['request/context', 'turn/end', 'user/message', 'assistant/message'].includes(
          String(row.type),
        ) &&
        (row.codec === 0 || row.codec === 1)
      )
        continue
      try {
        const text =
          row.codec === 0 && typeof row.data === 'string'
            ? row.data
            : row.codec === 1 && row.data instanceof Uint8Array
              ? zstdDecompressSync(row.data, { maxOutputLength: maxPayload }).toString(
                  'utf8',
                )
              : undefined
        if (text === undefined) throw new Error('Unsupported or oversized event data.')
        const native = props.parse({
          record: { type: row.type, seq, time: row.time, data: JSON.parse(text) },
        })
        provider = native.identity?.provider ?? provider
        model = native.identity?.model ?? model
        native.records?.forEach((record) =>
          records.push({
            record,
            ordinal: seq,
            identity: { ...props.session, provider, model },
          }),
        )
      } catch {
        malformed += 1
        incomplete = true
        reason =
          row.codec === 255
            ? 'deepseek-sqlite-unreadable-event'
            : 'deepseek-sqlite-unsupported-event-payload'
      }
    }
    if (!rows.length && seq !== props.row.last_seq) {
      incomplete = true
      reason = 'deepseek-sqlite-sequence-gap'
      seq = props.row.last_seq
    }
  }
  return {
    page: {
      cursor: JSON.stringify({
        store: props.store,
        segment: props.row.segment_uuid,
        seq,
        cold,
        incomplete,
        provider,
        model,
      }),
      identity: { provider, model },
      records,
      read,
      malformed,
      reason,
      incomplete: incomplete || cold,
      observedStart: !resume && Boolean(props.start?.records?.length),
      done: cold || seq === props.row.last_seq,
    },
  }
}

export function deepseekSqliteHistory(props: {
  root: string
  parse: (props: { record: unknown }) => ParsedNativeRecord
}): { source: NativeHistorySource } {
  const path = join(props.root, '.segments', 'sessions.sqlite')
  return {
    source: {
      id: 'native-sqlite',
      version: 1,
      kind: 'sqlite',
      path,
      open: async ({ checkoutRoot }) => {
        const info = await lstat(path, { bigint: true }).catch(
          (error: NodeJS.ErrnoException) => {
            if (error.code !== 'ENOENT') throw error
          },
        )
        if (!info) return {}
        const root = await realpath(props.root)
        if (
          !info.isFile() ||
          info.nlink !== 1n ||
          (await realpath(path)) !== join(root, '.segments', 'sessions.sqlite')
        )
          return { issue: 'unsafe-deepseek-sqlite-path' }
        for (const suffix of ['-wal', '-shm', '-journal']) {
          const sidecar = await lstat(path + suffix).catch(
            (error: NodeJS.ErrnoException) => {
              if (error.code !== 'ENOENT') throw error
            },
          )
          if (sidecar && (!sidecar.isFile() || sidecar.nlink !== 1))
            return { issue: 'unsafe-deepseek-sqlite-sidecar' }
        }
        const database = new DatabaseSync(join(root, '.segments', 'sessions.sqlite'), {
          readOnly: true,
          allowExtension: false,
        })
        try {
          database.exec(
            'PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=100; BEGIN',
          )
          const version = database.prepare('PRAGMA user_version').get()?.user_version
          const application = database
            .prepare('PRAGMA application_id')
            .get()?.application_id
          if (application !== applicationId || version !== schemaVersion) {
            database.close()
            return {
              issue:
                application !== applicationId
                  ? 'unrecognized-deepseek-sqlite-application'
                  : `unsupported-deepseek-sqlite-schema-v${version}`,
            }
          }
          const store = `${info.dev}:${info.ino}:${info.birthtimeNs}`
          const prefix = checkoutRoot.endsWith(sep) ? checkoutRoot : checkoutRoot + sep
          const rows = database
            .prepare(`
            SELECT s.session_id, s.head_segment_id AS segment_id, g.segment_uuid,
              s.header, EXISTS(SELECT 1 FROM cold_segments WHERE segment_id = g.segment_id) AS cold,
              COALESCE((SELECT max(seq) FROM events WHERE segment_id = g.segment_id), -1) AS last_seq
            FROM sessions s JOIN segments g ON g.segment_id = s.head_segment_id
            WHERE s.inherited_count = 0 AND g.base_seq = 0 AND g.parent_id IS NULL
              AND s.parent_session IS NULL AND s.origin IS NULL AND length(s.header) <= 16384
              AND (s.cwd = ? OR substr(s.cwd, 1, length(?)) = ?)
            ORDER BY s.session_key LIMIT ?
          `)
            .all(checkoutRoot, prefix, prefix, maxSessions + 1)
          let unsupportedSessionVersion = false
          const sessions = rows.slice(0, maxSessions).flatMap((value) => {
            const { data: row } = rowSchema.safeParse(value)
            if (!row) return []
            const header = JSON.parse(row.header) as Record<string, unknown>
            if (header.version !== 4) {
              unsupportedSessionVersion = true
              return []
            }
            const start = props.parse({ record: { ...header, type: 'session' } })
            const identity = start.identity
            if (
              !identity?.id ||
              !identity.cwd ||
              !identity.startedAt ||
              identity.id !== row.session_id
            )
              return []
            const verified = {
              ...identity,
              id: identity.id,
              cwd: identity.cwd,
              startedAt: identity.startedAt,
            }
            return [
              {
                key: row.session_id,
                identity: verified,
                read: async ({ cursor }: { cursor?: string }) =>
                  readSession({
                    database,
                    store,
                    row,
                    session: verified,
                    start,
                    cursor,
                    parse: props.parse,
                  }),
              },
            ]
          })
          return {
            issue: unsupportedSessionVersion
              ? 'unsupported-deepseek-logical-session-format'
              : undefined,
            history: {
              sessions,
              capped: rows.length > maxSessions,
              close: () => database.close(),
            },
          }
        } catch (error) {
          database.close()
          throw error
        }
      },
    },
  }
}
