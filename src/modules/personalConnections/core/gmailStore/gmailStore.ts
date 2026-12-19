import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { z } from 'zod'

export const gmailCliKindSchema = z.enum(['antigravity', 'gog', 'gws', 'gmail'])
export type GmailCliKind = z.infer<typeof gmailCliKindSchema>

export const gmailOAuthMetaSchema = z
  .object({
    mode: z.literal('oauth').optional(),
    email: z.string().email(),
    clientId: z.string().min(1).max(200),
    connectedAt: z.string(),
  })
  .strict()

export const gmailCliMetaSchema = z
  .object({
    mode: z.literal('cli'),
    cli: gmailCliKindSchema,
    binaryPath: z.string().min(1).max(500).optional(),
    account: z.string().min(1).max(200).optional(),
    connectedAt: z.string(),
  })
  .strict()

export const gmailConnectionMetaSchema = z.union([
  gmailCliMetaSchema,
  gmailOAuthMetaSchema,
])

export const emailStoredAccountSchema = z
  .object({
    id: z.string().min(1).max(120),
    label: z.string().min(1).max(200),
    email: z.string().max(200).optional(),
    mode: z.enum(['oauth', 'cli']),
    cli: gmailCliKindSchema.optional(),
    binaryPath: z.string().min(1).max(500).optional(),
    clientId: z.string().min(1).max(200).optional(),
    connectedAt: z.string(),
  })
  .strict()

export type EmailStoredAccount = z.infer<typeof emailStoredAccountSchema>

export const personalConnectionsFileSchema = z
  .object({
    schemaVersion: z.literal(1),
    gmail: gmailConnectionMetaSchema.optional(),
    emailAccounts: z.array(emailStoredAccountSchema).optional(),
  })
  .strict()

export type GmailConnectionMeta = z.infer<typeof gmailConnectionMetaSchema>
export type PersonalConnectionsFile = z.infer<typeof personalConnectionsFileSchema>

export type DetectedGmailCli = {
  cli: GmailCliKind
  label: string
  binaryPath?: string
  note: string
}

const searchDirs = (): string[] => {
  const home = homedir()
  const fromEnv = (process.env.PATH ?? '').split(':').filter(Boolean)
  return [
    ...new Set([
      '/opt/homebrew/bin',
      '/usr/local/bin',
      join(home, '.local', 'share', 'mise', 'shims'),
      join(home, '.local', 'bin'),
      join(home, 'go', 'bin'),
      ...fromEnv,
    ]),
  ]
}

const findBinary = (name: string): string | undefined =>
  searchDirs()
    .map((dir) => join(dir, name))
    .find((candidate) => existsSync(candidate))

/** Detects local Gmail CLIs installed on this Mac. */
export function detectLocalGmailClis(): { clis: DetectedGmailCli[] } {
  const clis: DetectedGmailCli[] = []
  const gog = findBinary('gog')
  if (gog)
    clis.push({
      cli: 'gog',
      label: 'gog (Google Workspace CLI)',
      binaryPath: gog,
      note: 'Read-only Gmail MCP backed by your local gog login.',
    })
  const gws = findBinary('gws')
  if (gws)
    clis.push({
      cli: 'gws',
      label: 'gws (Google Workspace CLI)',
      binaryPath: gws,
      note: 'Read-only Gmail MCP backed by your local gws login.',
    })
  const standaloneGmail = findBinary('gmail')
  if (standaloneGmail && !standaloneGmail.includes('plugin_cli_shims'))
    clis.push({
      cli: 'gmail',
      label: 'gmail CLI',
      binaryPath: standaloneGmail,
      note: 'Uses your local gmail CLI (read-only commands).',
    })
  const agyPlugin = join(homedir(), '.gemini', 'config', 'plugins', 'gmail')
  if (existsSync(agyPlugin))
    clis.push({
      cli: 'antigravity',
      label: 'Antigravity Gmail plugin',
      note: 'Uses your signed-in Antigravity Gmail plugin when Personal Assistant runs on Antigravity.',
    })
  return { clis }
}

export function personalConnectionsFile(props: { root: string }): { file: string } {
  return { file: join(props.root, '.agent-center', 'personal-connections.json') }
}

export async function readPersonalConnections(props: {
  root: string
}): Promise<{ connections: PersonalConnectionsFile }> {
  const { file } = personalConnectionsFile(props)
  const text = await readFile(file, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null
    throw error
  })
  if (!text) return { connections: { schemaVersion: 1 } }
  try {
    const parsed = personalConnectionsFileSchema.safeParse(JSON.parse(text))
    return { connections: parsed.success ? parsed.data : { schemaVersion: 1 } }
  } catch {
    return { connections: { schemaVersion: 1 } }
  }
}

export async function writePersonalConnections(props: {
  root: string
  connections: PersonalConnectionsFile
}): Promise<void> {
  const valid = personalConnectionsFileSchema.parse(props.connections)
  const { file } = personalConnectionsFile({ root: props.root })
  await mkdir(dirname(file), { recursive: true, mode: 0o700 })
  const temporary = `${file}.${randomUUID()}.tmp`
  await writeFile(temporary, `${JSON.stringify(valid, null, 2)}\n`, { mode: 0o600 })
  await rename(temporary, file)
}

export async function isGmailConnected(props: {
  root: string
}): Promise<{ connected: boolean; gmail?: GmailConnectionMeta }> {
  const { connections } = await readPersonalConnections(props)
  return {
    connected: Boolean(connections.gmail),
    ...(connections.gmail ? { gmail: connections.gmail } : {}),
  }
}
