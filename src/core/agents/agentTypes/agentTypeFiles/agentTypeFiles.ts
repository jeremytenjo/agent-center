import { randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { Document, parseDocument } from 'yaml'
import { z } from 'zod'

import {
  agentDescriptionSchema,
  agentEffortSchema,
  agentInstructionProfileSchema,
  agentModelIdSchema,
  agentTypeIdSchema,
  agentTypeNameSchema,
  type AgentType,
} from '../../../../schemas/agentType.schema'
import { AgentCenterError, ERROR_CODES } from '../../../errors/AgentCenterError'
import { readProjectConfig } from '../../../repositories/projectConfig/projectConfig'

/** The tracked folder of a project's agent types, beside agent-center.config.ts. */
export const AGENT_TYPES_FOLDER_NAME = 'agent-types'

/** A type without a model in its file starts on the person's default model. */
export const PERSONAL_DEFAULT_MODEL_ID = 'default'
const PERSONAL_DEFAULT_EFFORT = 'medium'

const FRONT_MATTER = /^---\r?\n([\s\S]*?)^---[ \t]*(?:\r?\n|$)/m

const frontMatterSchema = z
  .object({
    name: agentTypeNameSchema,
    description: agentDescriptionSchema.optional(),
    model: agentModelIdSchema.optional(),
    effort: agentEffortSchema.optional(),
    instructionProfile: agentInstructionProfileSchema.optional(),
    /** Only an override of a global type is kept archived; a project type is deleted. */
    archived: z.boolean().optional(),
  })
  .strict()

/** `agent-types/` next to agent-center.config.ts, or at the root without a config. */
export async function projectAgentTypesDirectory(props: { root: string }): Promise<{
  directory: string
}> {
  const config = await readProjectConfig({ root: props.root }).catch(() => null)
  const folder = config?.file ? dirname(config.file) : '.'
  return { directory: join(props.root, folder, AGENT_TYPES_FOLDER_NAME) }
}

function parseTypeFile(props: { file: string; id: string; source: string }): {
  frontMatter: z.infer<typeof frontMatterSchema>
  prompt: string
} {
  const fail = (reason: string): never => {
    throw new AgentCenterError({
      code: ERROR_CODES.internal,
      message: `Agent type ${props.file} is invalid: ${reason}`,
      details: { file: props.file },
    })
  }
  const match = FRONT_MATTER.exec(props.source)
  if (!match || match.index !== 0) return fail('it needs front matter with a name.')
  const yaml = parseDocument(match[1]!, { version: '1.2', uniqueKeys: true })
  if (yaml.errors.length) return fail(yaml.errors[0]!.message)
  const parsed = frontMatterSchema.safeParse(yaml.toJS({ maxAliasCount: 0 }) ?? {})
  if (!parsed.success)
    return fail(parsed.error.issues.map((issue) => issue.message).join('; '))
  const prompt = props.source.slice(match[0].length).trim()
  if (!prompt) return fail('its body (the system prompt) is empty.')
  return { frontMatter: parsed.data, prompt }
}

/** Every agent type file in the project's tracked folder. */
export async function readAgentTypeFiles(props: { root: string }): Promise<AgentType[]> {
  const { directory } = await projectAgentTypesDirectory(props)
  const names = await readdir(directory).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return [] as string[]
    throw error
  })
  const types: AgentType[] = []
  for (const name of names.filter((item) => item.endsWith('.md')).sort()) {
    const id = agentTypeIdSchema.safeParse(name.slice(0, -3))
    if (!id.success) continue
    const file = join(directory, name)
    const [source, info] = await Promise.all([readFile(file, 'utf8'), stat(file)])
    const { frontMatter, prompt } = parseTypeFile({ file, id: id.data, source })
    types.push({
      id: id.data,
      name: frontMatter.name,
      description: frontMatter.description ?? '',
      systemPrompt: prompt,
      defaultModelId: frontMatter.model ?? PERSONAL_DEFAULT_MODEL_ID,
      defaultEffort: frontMatter.effort ?? PERSONAL_DEFAULT_EFFORT,
      builtIn: false,
      requiresFeature: false,
      ...(frontMatter.instructionProfile
        ? { instructionProfile: frontMatter.instructionProfile }
        : {}),
      ...(frontMatter.archived ? { archivedAt: info.mtime.toISOString() } : {}),
      createdAt: (info.birthtimeMs ? info.birthtime : info.mtime).toISOString(),
      updatedAt: info.mtime.toISOString(),
    })
  }
  return types
}

function serializeType(props: { type: AgentType }): string {
  const { type } = props
  const frontMatter = Object.fromEntries(
    Object.entries({
      name: type.name,
      description: type.description || undefined,
      model:
        type.defaultModelId === PERSONAL_DEFAULT_MODEL_ID
          ? undefined
          : type.defaultModelId,
      effort:
        type.defaultModelId === PERSONAL_DEFAULT_MODEL_ID
          ? undefined
          : type.defaultEffort,
      instructionProfile: type.instructionProfile,
      archived: type.archivedAt ? true : undefined,
    }).filter(([, value]) => value !== undefined),
  )
  const yaml = new Document(frontMatter).toString({ lineWidth: 0 })
  return `---\n${yaml}---\n\n${type.systemPrompt.trim()}\n`
}

/**
 * Writes the project's agent types, one file each, and removes the files of
 * types no longer stored. An archived project type has no file (old
 * conversations keep their snapshot); an archived override of a global type
 * keeps its file with `archived: true` so the type stays hidden here.
 */
export async function writeAgentTypeFiles(props: {
  root: string
  types: AgentType[]
  globalIds: Set<string>
}): Promise<void> {
  const { directory } = await projectAgentTypesDirectory(props)
  const kept = props.types.filter(
    (type) => !type.archivedAt || props.globalIds.has(type.id),
  )
  const existing = await readdir(directory).catch(() => [] as string[])
  const wanted = new Set(kept.map((type) => `${type.id}.md`))
  if (kept.length) await mkdir(directory, { recursive: true })
  for (const type of kept) {
    const target = join(directory, `${type.id}.md`)
    const source = serializeType({ type })
    const current = await readFile(target, 'utf8').catch(() => null)
    if (current === source) continue
    const temporary = `${target}.${process.pid}.${randomUUID()}.tmp`
    await writeFile(temporary, source)
    await rename(temporary, target)
  }
  for (const name of existing)
    if (name.endsWith('.md') && !wanted.has(name))
      await rm(join(directory, name), { force: true })
}
