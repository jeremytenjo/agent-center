import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { lstat, readFile, readdir, rm } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { z } from 'zod'
import { readProjects } from '../../repositories/readProjects/readProjects'

const registeredServerSchema = z.object({
  id: z.string().uuid(),
  root: z.string(),
  pid: z.number().int().min(2),
  port: z.number().int().min(1).max(65535),
  startedAt: z.string(),
  isHome: z.boolean(),
})
export type RegisteredDebugServer = z.infer<typeof registeredServerSchema>

/** A derived, per-build inventory of server processes owned by the desktop host. */
export function registerDebugServer(props: {
  directory: string
  server: RegisteredDebugServer
}): { unregister: () => void } {
  const file = join(props.directory, `${props.server.id}.json`)
  const temporary = `${file}.tmp`
  mkdirSync(props.directory, { recursive: true, mode: 0o700 })
  writeFileSync(temporary, JSON.stringify(registeredServerSchema.parse(props.server)), {
    mode: 0o600,
  })
  renameSync(temporary, file)
  return { unregister: () => rmSync(file, { force: true }) }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** A caller can select only an ID the host registered, never a root or URL. */
export async function listRegisteredDebugServers(): Promise<{
  servers: (RegisteredDebugServer & { name: string })[]
}> {
  const directory = process.env.AGENT_CENTER_DEBUG_REGISTRY_DIRECTORY
  const projectFile = process.env.AGENT_CENTER_PROJECTS_FILE
  const globalRoot = process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT
  if (!directory || !projectFile) return { servers: [] }
  const { projects } = readProjects({
    file: projectFile,
    legacyFile: '',
    forAuthorization: true,
  })
  const entries = await readdir(directory).catch(() => [])
  const candidates = await Promise.all(
    entries
      .filter((name) => /^[a-f0-9-]{36}\.json$/.test(name))
      .map(async (name) => {
        const file = join(directory, name)
        try {
          const info = await lstat(file)
          if (!info.isFile() || info.nlink !== 1 || info.size > 4096) return null
          const server = registeredServerSchema.parse(
            JSON.parse(await readFile(file, 'utf8')),
          )
          if (name !== `${server.id}.json`) return null
          if (!alive(server.pid)) {
            await rm(file, { force: true }).catch(() => undefined)
            return null
          }
          const registered = projects.find(
            (project) => project.path === server.root && project.available,
          )
          if (!registered && !(server.isHome && server.root === globalRoot)) return null
          return { ...server, name: registered?.name ?? basename(server.root) }
        } catch {
          return null
        }
      }),
  )
  return { servers: candidates.filter((server) => server !== null) }
}
