import {
  decodeInlineAttachment,
  moveStagedAttachment,
  validateAttachmentName,
} from '../../../../attachments/attachments'
import { writeDshPatch } from '../../../../turnEngine/writeDshPatch/writeDshPatch'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { resolveFeaturesRoot } from '../../../../../../core/repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import type { AgentModelConfig } from '../../../../../../schemas/agentModel.schema'
import {
  type Client,
  type PendingAttachment,
  type PendingQuestion,
} from '../../../agentRunnerTypes'

/** Writes a message's attachments to a private folder in the feature and lists their paths. */
export async function writeMessageAttachments(args: {
  root: string
  featureId: string
  attachments?: PendingAttachment[]
}): Promise<{ text: string; cleanup: () => Promise<void> }> {
  let directory: string | undefined
  const paths: string[] = []
  try {
    for (const attachment of args.attachments ?? []) {
      validateAttachmentName(attachment.name)
      if (!directory) {
        const { featuresRoot } = await resolveFeaturesRoot({ root: args.root })
        const parent = join(featuresRoot, args.featureId, '.agent-center', 'attachments')
        await mkdir(parent, { recursive: true, mode: 0o700 })
        directory = await mkdtemp(join(parent, 'message-'))
      }
      const name =
        basename(attachment.name)
          .replace(/[^a-zA-Z0-9._-]/g, '_')
          .slice(0, 200) || 'attachment'
      const path = join(directory, `${paths.length}-${name}`)
      if ('uploadId' in attachment) {
        await moveStagedAttachment({
          root: args.root,
          uploadId: attachment.uploadId,
          destination: path,
        })
      } else {
        const decoded = decodeInlineAttachment({ attachment })
        await writeFile(path, decoded.data, { flag: 'wx', mode: 0o600 })
      }
      paths.push(path)
    }
  } catch (error) {
    if (directory) await rm(directory, { recursive: true, force: true })
    throw error
  }
  return {
    text: paths
      .map((path, index) => `Attached file ${args.attachments?.[index].name}: ${path}`)
      .join('\n'),
    cleanup: async () => {},
  }
}

/** Writes the harness patch for a model, with the effort only when the model supports it. */
export async function writeDshModelPatch(props: {
  root: string
  model: AgentModelConfig
  effort: string | undefined
  browserAgentId: string
}): Promise<{ directory: string; file: string }> {
  const { model, effort, browserAgentId } = props
  const supported = model.efforts?.length ? model.efforts : ['low', 'medium', 'high']
  const safeEffort =
    effort && supported.includes(effort)
      ? effort
      : model.defaultEffort && supported.includes(model.defaultEffort)
        ? model.defaultEffort
        : undefined
  return writeDshPatch({
    root: props.root,
    model,
    ...(safeEffort ? { effort: safeEffort } : {}),
    browserAgentId,
    plugin: 'feature-context',
    directoryPrefix: 'ac-dsh-',
  })
}

/** The first complete question file the harness wrote, if any. */
export async function readDshQuestion(
  directory?: string,
): Promise<PendingQuestion | null> {
  if (!directory) return null
  try {
    const files = (await readdir(directory))
      .filter((name) => name.startsWith('question-') && name.endsWith('.json'))
      .sort()
    for (const name of files) {
      try {
        const parsed = JSON.parse(
          await readFile(join(directory, name), 'utf8'),
        ) as PendingQuestion
        if (parsed?.id && Array.isArray(parsed.questions)) return parsed
      } catch {
        /* Ignore a question still being written. */
      }
    }
  } catch {
    /* No questions yet. */
  }
  return null
}

/** Ends a Codex client, waiting up to 1.5 seconds for it to exit. */
export async function stopClient(client: Client): Promise<void> {
  if (client.child.exitCode !== null) return
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, 1500)
    client.child.once('exit', () => {
      clearTimeout(timer)
      resolve()
    })
    client.child.kill()
  })
}
