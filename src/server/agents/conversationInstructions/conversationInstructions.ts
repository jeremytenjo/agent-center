import { projectDataDirectory } from '../../../core/storage/projectDataDirectory/projectDataDirectory'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'

import {
  CONTENT_AGENT_TYPE_ID,
  PERSONAL_ASSISTANT_TYPE_ID,
  type AgentConversation,
} from '../../../schemas/agentType.schema'
import { buildAgentPrompt } from '../../../core/agents/agentPrompt/buildAgentPrompt'
import { resolveFeaturesRoot } from '../../../core/repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import { readEffectiveWritingStyleForRoot } from '../../../modules/content/core/writing/writingStyle/writingStyle'
import { readEffectiveVideoStyleForRoot } from '../../../modules/content/core/videoStyle/videoStyle'
import { readProjectPublishingGuidanceForRoot } from '../../../modules/content/core/publishing/contentPublishingGuidance/contentPublishingGuidance'
import { jobWorkFolder } from '../../../modules/jobs/core/jobPaths/jobPaths'
import { readJobHabits } from '../../../modules/jobs/core/jobHabits/jobHabits'
import { scheduledAgentGuidance } from '../../../modules/scheduledAgents/core/scheduledAgentGuidance/scheduledAgentGuidance'
import { hqSubjectGuidance } from '../../../modules/hq/server/hqCapability/hqCapability'
import {
  appendCapabilityPrompts,
  resolveAgentCapabilities,
} from '../agentCapabilities/resolveAgentCapabilities/resolveAgentCapabilities'

const STYLE_SOURCE_LABEL = {
  project: 'project override',
  global: 'global',
  default: 'Agent Center default',
  none: 'none',
} as const

/** Where Agent Center's own video tools live: its install, not the project. */
function contentVideoToolsLine(props: { root: string }): string {
  const tools = join(
    process.env.AGENT_CENTER_HOME ?? process.cwd(),
    'scripts',
    'contentVideos',
  )
  const work = join(projectDataDirectory({ root: props.root }), 'videos')
  return `Agent Center's video tools: \`${join(tools, 'frameRecorder.mjs')}\` (frame recorder) and \`${join(tools, 'captionedClip.html')}\` (captioned clip template). Video work folder (local, never committed): \`${work}\`.`
}

/** Registered projects from the desktop host's projects.json, for Personal Assistant. */
async function readRegisteredProjectsSection(): Promise<string | undefined> {
  const file = process.env.AGENT_CENTER_PROJECTS_FILE?.trim()
  if (!file) return undefined
  const text = await readFile(file, 'utf8').catch(() => null)
  if (!text) return undefined
  try {
    const parsed = JSON.parse(text) as {
      projects?: { path?: string; name?: string }[]
    }
    const items = (parsed.projects ?? [])
      .filter((item): item is { path: string; name?: string } =>
        Boolean(item.path && existsSync(item.path)),
      )
      .map((item) => `- ${item.name || basename(item.path)}: \`${item.path}\``)
    if (!items.length) return undefined
    return [
      'Registered projects on this Mac (you have read-write access to all of them):',
      ...items,
    ].join('\n')
  } catch {
    return undefined
  }
}

/**
 * The full instructions a conversation of an agent type runs with: Agent
 * Center's base rules, the type's prompt, and the enabled capabilities. The
 * conversation runner and the agent type page share it so the page shows
 * exactly what an agent receives.
 */
export async function conversationInstructions(props: {
  root: string
  typeId: string
  typeName: string
  systemPrompt: string
  /** Runtime guidance that overrides the snapshot, such as the current handoff tools. */
  runtimeGuidance?: string | null
  /** What the conversation is about, such as its post. */
  subject?: AgentConversation['subject']
  /** The conversation's own id, which names a Scheduled agent's folder. */
  id?: string
}): Promise<string> {
  const { featuresPath } = await resolveFeaturesRoot({ root: props.root })
  const basePrompt = buildAgentPrompt({
    profile: props.typeId === 'task' ? 'task' : 'general',
    typeName: props.typeName,
    typePrompt: props.systemPrompt,
  })
  const { capabilities } = resolveAgentCapabilities({})
  const writingStyle =
    props.typeId === CONTENT_AGENT_TYPE_ID
      ? await readEffectiveWritingStyleForRoot({ root: props.root })
      : null
  const videoStyle =
    props.typeId === CONTENT_AGENT_TYPE_ID
      ? await readEffectiveVideoStyleForRoot({ root: props.root })
      : null
  const publishingGuidance =
    props.typeId === CONTENT_AGENT_TYPE_ID
      ? (await readProjectPublishingGuidanceForRoot({ root: props.root })).guidance
      : undefined
  const habitsRoot = process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT?.trim() || props.root
  const { prompt: habits } = await readJobHabits({ root: habitsRoot }).catch(() => ({
    prompt: null,
  }))
  const projectsSection =
    props.typeId === PERSONAL_ASSISTANT_TYPE_ID
      ? await readRegisteredProjectsSection()
      : undefined
  const subject = props.subject
  const jobId =
    subject?.kind === 'job'
      ? subject.jobId
      : subject?.kind === 'recipe'
        ? subject.recipeId
        : undefined
  const jobSection =
    jobId && (subject?.kind === 'job' || subject?.kind === 'recipe')
      ? `This conversation ${subject.purpose === 'setup' ? 'sets up' : 'is a scheduled run of'} the job \`${jobId}\`. Its work folder is ${jobWorkFolder({ root: props.root, id: jobId }).folder}.`
      : undefined
  const { guidance: scheduledGuidance } = await scheduledAgentGuidance({
    root: props.root,
    typeId: props.typeId,
    conversationId: props.id,
    subject,
  })
  const writingStyleSection =
    writingStyle && writingStyle.prompt.trim()
      ? `Writing style (${writingStyle.source === 'project' ? 'project override' : 'global'}):\n${writingStyle.prompt.trim()}`
      : undefined
  const videoStyleSection = videoStyle?.prompt.trim()
    ? `Video style (${STYLE_SOURCE_LABEL[videoStyle.source]}):\n${videoStyle.prompt.trim()}\n\n${contentVideoToolsLine({ root: props.root })}`
    : undefined
  return [
    appendCapabilityPrompts({ basePrompt, capabilities }).prompt,
    projectsSection,
    writingStyleSection,
    videoStyleSection,
    publishingGuidance,
    habits ?? undefined,
    jobSection,
    scheduledGuidance,
    props.runtimeGuidance?.trim(),
    props.typeId === CONTENT_AGENT_TYPE_ID
      ? `Save each post in the project repository at \`content/posts/<slug>/index.md\`, with its media files beside \`index.md\`. For a feature-owned post, use \`${featuresPath}/<feature-id>/content/posts/<slug>/index.md\` with the same media layout. When editing an existing post, update its existing file in place.`
      : undefined,
    subject?.kind === 'hq' ? hqSubjectGuidance({ subject }).guidance : undefined,
    subject?.kind === 'post'
      ? `This conversation is about one post: the Content Studio post whose front matter id is \`${subject.contentId}\`. Find its index.md under a content/posts/ folder before you work on it. Keep its front matter \`status\` (\`draft\`, \`in-review\`, \`approved\`, \`scheduled\`, \`published\`, \`archived\`) up to date whenever the post's state changes — including setting \`status: published\` as soon as you publish it or the user confirms they published it.`
      : undefined,
  ]
    .filter(Boolean)
    .join('\n\n')
}
