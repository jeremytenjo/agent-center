import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'

const schema = z.object({ agentWorktrees: z.boolean() }).strict()

export async function readWorkspaceSettings(props: {
  root: string
  kind?: 'main' | 'feature'
}): Promise<{ agentWorktrees: boolean }> {
  const file = join(props.root, '.feature-manager', 'workspace-settings.json')
  try {
    return schema.parse(JSON.parse(await readFile(file, 'utf8')))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT')
      return { agentWorktrees: props.kind === 'feature' }
    throw error
  }
}

export async function writeWorkspaceSettings(props: {
  root: string
  agentWorktrees: boolean
}): Promise<{ agentWorktrees: boolean }> {
  const settings = schema.parse({ agentWorktrees: props.agentWorktrees })
  const directory = join(props.root, '.feature-manager')
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const file = join(directory, 'workspace-settings.json')
  const temporary = `${file}.${randomUUID()}.tmp`
  await writeFile(temporary, JSON.stringify(settings, null, 2), { mode: 0o600 })
  await rename(temporary, file)
  return settings
}
