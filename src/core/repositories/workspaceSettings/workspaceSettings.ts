import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'

const schema = z
  .object({
    /** Give each agent its own branch off the feature branch. */
    agentWorktrees: z.boolean(),
    /** Cut a branch and checkout for each feature when it is created. */
    featureBranches: z.boolean().default(true),
  })
  .strict()

export type WorkspaceSettings = z.infer<typeof schema>

/**
 * Agents share their feature's branch by default; every feature gets its own
 * branch and checkout by default. Settings files written before the feature
 * branches existed still parse, because the new key has a default.
 */
export async function readWorkspaceSettings(props: {
  root: string
}): Promise<WorkspaceSettings> {
  const file = join(props.root, '.feature-manager', 'workspace-settings.json')
  try {
    return schema.parse(JSON.parse(await readFile(file, 'utf8')))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT')
      return { agentWorktrees: false, featureBranches: true }
    throw error
  }
}

export async function writeWorkspaceSettings(props: {
  root: string
  agentWorktrees?: boolean
  featureBranches?: boolean
}): Promise<WorkspaceSettings> {
  const current = await readWorkspaceSettings({ root: props.root })
  const settings = schema.parse({
    agentWorktrees: props.agentWorktrees ?? current.agentWorktrees,
    featureBranches: props.featureBranches ?? current.featureBranches,
  })
  const directory = join(props.root, '.feature-manager')
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const file = join(directory, 'workspace-settings.json')
  const temporary = `${file}.${randomUUID()}.tmp`
  await writeFile(temporary, JSON.stringify(settings, null, 2), { mode: 0o600 })
  await rename(temporary, file)
  return settings
}
