import {
  type ActivityProject,
  activityKey,
} from '../../../../../../core/activity/projectActivity/projectActivity'
import type { GenerationInput } from '../../../../../../schemas/contentGeneration.schema'
import { getDatabase } from '../../../../../../core/database/databaseConnection/databaseConnection'
import { readAgentModelSettings } from '../../../../../../core/agents/agentModelSettings/agentModelSettings'
import { contentError } from '../../contentRepository/utils/contentFiles'
import { assembleGenerationEvidence } from '../../assembleGenerationEvidence/assembleGenerationEvidence'
import { resolveWritingContext } from '../../../writing/writingContext/writingContext'
import { writingContextInput } from '../../../../../../schemas/writing.schema'
import { checkWritingCredentials } from '../../../writing/checkWritingCredentials/checkWritingCredentials'
import {
  getRun,
  instructionVersion,
} from '../contentGenerationRuns/contentGenerationRuns'

export async function prepareContentGeneration(props: {
  project: ActivityProject
  input: GenerationInput
  omitExamples?: boolean
}) {
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  const { settings } = await readAgentModelSettings({
    root: props.project.repositoryRoot,
  })
  const model = settings.models.find(
    (candidate) => candidate.enabled && candidate.id === props.input.modelId,
  )
  if (!model || (model.auth.type !== 'api-key' && model.runtime !== 'claude'))
    contentError({
      message: 'Select an enabled API-key model or a signed-in Claude Code model.',
    })
  const { evidence } = await assembleGenerationEvidence({
    project: props.project,
    sources: props.input.sources,
  })
  const { context } = resolveWritingContext({
    store: { database, project: props.project },
    input: writingContextInput.parse({
      ...props.input.writing,
      maxExamples: props.omitExamples ? 0 : 4,
      maxReferenceBytes: 8000,
    }),
  })
  const modelInfo = {
    id: model.id,
    name: model.model,
    provider: model.provider,
    mechanism: model.auth.type === 'api-key' ? 'api' : 'authenticated-cli',
    ...(model.auth.type === 'cli'
      ? { account: settings.claudeAccount ?? 'machine' }
      : {}),
  }
  const prior = props.input.revise
    ? getRun({ database, projectId: props.project.projectId, id: props.input.revise })
        .draft
    : undefined
  if (prior && prior.fingerprint !== evidence.fingerprint)
    contentError({
      message:
        'Source evidence changed. Preview a new generation using the current sources.',
    })
  if (!evidence.facts.length && !evidence.topic)
    contentError({
      message: 'Choose development evidence or supply a topic before generating.',
    })
  const packets = {
    developmentEvidence: {
      facts: evidence.facts,
      limitations: evidence.limitations,
      release: evidence.release,
      relatedMedia: evidence.related?.media
        .filter((asset) => !asset.lfsPointer)
        .slice(0, 12)
        .map((asset) => ({ name: asset.name })),
    },
    writingIdentity: {
      profile: context.profile,
      voice: context.voice,
      preferences: context.preferences,
      restrictions: context.restrictions,
      preferredExpressions: context.preferredExpressions,
      discouragedExpressions: context.discouragedExpressions,
      examples: context.examples.map((example) => ({
        text: example.text,
        likes: example.likes,
        dislikes: example.dislikes,
      })),
    },
    contentStrategy: { ...context.strategy, audience: context.audience },
    editorialRequest: {
      category: props.input.category,
      topic: evidence.topic,
      instructions: props.input.instructions,
      priorDraft: prior
        ? (props.input.revisionText ?? prior.body).slice(0, 16000)
        : undefined,
    },
  }
  const payload = JSON.stringify(packets)
  checkWritingCredentials({ value: packets })
  if (Buffer.byteLength(payload) > 96 * 1024)
    contentError({
      message:
        'Evidence and writing instructions exceed 96 KiB. Narrow the selected sources.',
    })
  const authorizationKey = activityKey({
    parts: [instructionVersion, evidence.fingerprint, JSON.stringify(modelInfo), payload],
  })
  return { evidence, context, modelInfo, payload, authorizationKey, prior }
}

export async function previewContentGeneration(
  props: Parameters<typeof prepareContentGeneration>[0],
) {
  const prepared = await prepareContentGeneration(props)
  const { related, ...evidence } = prepared.evidence
  const { examples, ...writing } = prepared.context
  return {
    preview: {
      evidence,
      writing,
      exampleCount: examples.length,
      model: prepared.modelInfo,
      authorizationKey: prepared.authorizationKey,
      related: related
        ? { title: related.metadata.title, body: related.body, token: related.token }
        : undefined,
    },
  }
}
