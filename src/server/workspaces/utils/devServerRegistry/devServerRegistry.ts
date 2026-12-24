import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'

import type { DevServer } from '../devServerProcess/devServerProcess'

type SavedServer = {
  workspaceId: string
  root: string
  pid: number
  marker: string
  port: number
  startedAt: number
  logPath: string
}

const registryPath = (directory: string): string => join(directory, 'registry.json')

/** Records the starting and running servers so a restarted API finds them. */
export function saveDevServers(props: { directory: string; servers: DevServer[] }): void {
  const records: SavedServer[] = props.servers
    .filter(
      (server) =>
        server.pid &&
        server.marker &&
        server.logPath &&
        server.startedAt &&
        (server.status === 'running' || server.status === 'starting'),
    )
    .map((server) => ({
      workspaceId: server.workspaceId,
      root: server.root,
      pid: server.pid!,
      marker: server.marker!,
      port: server.port,
      startedAt: server.startedAt!,
      logPath: server.logPath!,
    }))
  mkdirSync(props.directory, { recursive: true, mode: 0o700 })
  const registry = registryPath(props.directory)
  const temporary = `${registry}.${randomUUID()}.tmp`
  writeFileSync(temporary, JSON.stringify(records), { mode: 0o600 })
  renameSync(temporary, registry)
}

/** The valid saved servers, with logs inside the registry folder. */
export function readSavedDevServers(props: { directory: string }): DevServer[] {
  try {
    const records: unknown = JSON.parse(
      readFileSync(registryPath(props.directory), 'utf8'),
    )
    if (!Array.isArray(records)) return []
    return records.flatMap((record: SavedServer): DevServer[] =>
      validRecord({ record, directory: props.directory })
        ? [
            {
              ...record,
              status: 'starting',
              url: `http://127.0.0.1:${record.port}`,
              message: null,
              log: '',
            },
          ]
        : [],
    )
  } catch {
    /* Missing or invalid records leave processes untouched. */
    return []
  }
}

function validRecord(props: { record: SavedServer; directory: string }): boolean {
  const { record } = props
  return !(
    !record ||
    typeof record.workspaceId !== 'string' ||
    typeof record.root !== 'string' ||
    !Number.isInteger(record.pid) ||
    record.pid < 2 ||
    typeof record.marker !== 'string' ||
    !/^ac-dev-[a-f0-9]{32}$/.test(record.marker) ||
    !Number.isInteger(record.port) ||
    record.port < 1 ||
    record.port > 65535 ||
    typeof record.logPath !== 'string' ||
    !resolve(record.logPath).startsWith(`${resolve(props.directory)}${sep}`)
  )
}
