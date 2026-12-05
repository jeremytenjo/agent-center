import { timingSafeEqual } from 'node:crypto'
import { PublishingFailure } from '../core/publishing/publishingAdapters/publishingAdapters'
import { publishingRequest } from '../core/publishing/publishingRequest/publishingRequest'
import { schedulePublishingWorker } from '../core/publishing/runPublishingWorker/runPublishingWorker'
import { contentGenerationRequest } from '../core/content/contentGenerationRequest/contentGenerationRequest'
import { knowledgeRequest } from '../core/knowledge/knowledgeRequest/knowledgeRequest'
import { resolveContentProjects } from '../core/content/resolveContentProjects/resolveContentProjects'
import { serveContentMedia } from './content/serveContentMedia/serveContentMedia'
import {
  writingRequest,
  writingRequestLimit,
} from '../core/writing/writingRequest/writingRequest'
import { contentRequest } from '../core/content/contentRequest/contentRequest'
import { mediaLimit } from '../core/content/contentRepository/utils/contentMarkdown'
import { scheduleActivityReconciliation } from '../core/activity/reconcileActivity/reconcileActivity'
import { setupProjectInspector } from './inspector/projectInspectorSetup/projectInspectorSetup'
import { createAgentPreviews } from './agents/agentPreviews/agentPreviews'
import { getBrowserSuggestions } from './browserSuggestions/browserSuggestions'
import {
  diagnoseProjectFile,
  findProjectCodeActions,
  findProjectCompletions,
  findProjectDefinition,
  findProjectDocumentSymbols,
  findProjectHover,
  findProjectSignatureHelp,
  formatAndSaveProjectFile,
  formatProjectFileText,
  organizeProjectImports,
} from './fileEditing/fileEditing'
import { type ProjectWorkspace } from '../core/repositories/listProjectWorkspaces/listProjectWorkspaces'
import { createDevServers } from './workspaces/devServers'
import { createElectronPreviews } from './electronPreview/electronPreview'
import { detectElectronApp } from '../core/repositories/electronApp/electronApp'
import { removeProjectWorktree } from '../core/repositories/removeProjectWorktree/removeProjectWorktree'
import { createWorkspaceRoots, type WorkspaceRoots } from './workspaces/workspaceRoots'
import { searchProjectFiles } from '../core/repositories/searchProjectFiles/searchProjectFiles'
import {
  listProjectFiles,
  openProjectMedia,
  readProjectFile,
} from '../core/repositories/projectFiles/projectFiles'
import { getProjectMedia } from '../lib/projectMedia/projectMedia'
import { applyPreviewPort } from '../lib/mainAppUrl/mainAppUrl'
import {
  clearProjectConfigCache,
  readProjectConfig,
  toProjectConfigView,
  updateProjectConfig,
} from '../core/repositories/projectConfig/projectConfig'
import { resolveFeaturesRoot } from '../core/repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import {
  PROJECT_NOTES_IMAGE_MAX_BYTES,
  PROJECT_NOTES_MAX_BYTES,
  readProjectNotes,
  writeProjectNotes,
  writeProjectNotesImage,
} from '../core/repositories/projectNotes/projectNotes'
import { ensureProjectSchemaPackage } from '../core/repositories/projectSchemaPackage/projectSchemaPackage'
import {
  readKeyboardShortcuts,
  writeKeyboardShortcuts,
} from '../core/repositories/keyboardShortcuts/keyboardShortcuts'
import { readNpmScripts } from '../core/repositories/npmScripts/npmScripts'
import type { TerminalRuntime } from './terminalPlugin/terminalRuntime'
import { TerminalProcessNotFoundError } from './terminalPlugin/terminalProcesses/terminalProcesses'
import {
  terminateTerminalProcessSchema,
  terminalProcessesViewSchema,
} from '../schemas/terminalProcess.schema'
import { resolveAgentRuntimeRoot } from '../core/agents/agentRuntimeRoot/resolveAgentRuntimeRoot'
import { createReviewServer } from './reviewPages/reviewServer/reviewServer'
import {
  createConversationRuntimeSupervisor,
  createRuntimeSupervisor,
  restartRuntimeSupervisor,
} from './agents/runtimeRecovery/supervisor'
import { createReadStream, watch, type FSWatcher } from 'node:fs'
import { readdir, readFile, realpath, stat } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  basename,
  dirname,
  extname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'

import type { Connect, Plugin, PreviewServer } from 'vite'
import { z } from 'zod'

import { archiveFeature } from '../core/features/archiveFeature/archiveFeature'
import { unarchiveFeature } from '../core/features/unarchiveFeature/unarchiveFeature'

import {
  SETUP_ASSISTANT_AGENT_TYPE_ID,
  agentConversationCtaSchema,
  agentConversationTitleSchema,
} from '../schemas/agentType.schema'
import {
  agentModelAuthSchema,
  agentModelProviderSchema,
  agentModelRuntimeSchema,
} from '../schemas/agentModel.schema'
import { keyboardShortcutsResponseSchema } from '../schemas/keyboardShortcut.schema'
import { projectConfigPatchSchema } from '../schemas/projectConfig.schema'
import type { FeatureState, SectionApproval } from '../schemas/state.schema'
import { approveDecision } from '../core/approvals/approveDecision/approveDecision'
import { resolvePlanApproval } from '../core/approvals/resolvePlanApproval/resolvePlanApproval'
import {
  acceptDecisionDraft,
  previewPlanImpact,
  proposeDecisionDraft,
  rejectDecisionDraft,
} from '../core/decisions/decisionDrafts/decisionDrafts'
import {
  answerOpenQuestion,
  removeOpenQuestion,
} from '../core/decisions/openQuestions/openQuestions'
import { changedPlanSections } from '../core/version/computePlanSections/computePlanSections'
import { decisionDraftInputSchema } from '../schemas/decisionDraft.schema'
import {
  approvePlan,
  approveRubric,
  revokeCurrentRubricApprovals,
} from '../core/approvals/approvePlan/approvePlan'
import { approveSection } from '../core/approvals/approveSection/approveSection'
import { readFeatureHistory } from '../core/history/readFeatureHistory/readFeatureHistory'
import { readFeaturePlanDiff } from '../core/history/readFeaturePlanDiff/readFeaturePlanDiff'
import { revokeSection } from '../core/approvals/approveSection/revokeSection'
import {
  AgentCenterError,
  ERROR_CODES,
  isAgentCenterError,
} from '../core/errors/AgentCenterError'
import { loadFeatureBundle } from '../core/features/loadFeatureBundle/loadFeatureBundle'
import { createFeatureDraft } from '../core/features/createFeatureDraft/createFeatureDraft'
import { renameFeature } from '../core/features/renameFeature/renameFeature'
import { removeFeature } from '../core/features/removeFeature/removeFeature'
import { inspectFeatureRemoval } from '../core/features/inspectFeatureRemoval/inspectFeatureRemoval'
import { listComposerFiles, listComposerSkills } from '../core/composer/composerItems'
import { setFeaturePinned } from '../core/features/setFeaturePinned/setFeaturePinned'
import {
  commitSourceControl,
  discardSourceControlChanges,
  getSourceControlStatus,
  readGitCheckout,
  listSourceControlBranches,
  pushSourceControl,
  readSourceControlDiff,
  readSourceControlMedia,
  switchSourceControlBranch,
} from '../core/sourceControl/sourceControl'
import { generateSourceControlMessage } from '../core/sourceControl/generateCommitMessage'
import { createProjectFileWatcher } from './projectFileWatcher/projectFileWatcher'
import { loadFeatureDetail } from '../core/features/loadFeatureDetail/loadFeatureDetail'
import {
  listFeatureEntries,
  listFeatures,
} from '../core/features/listFeatures/listFeatures'
import { mutateFeatureState } from '../core/repositories/stateRepository/stateRepository'
import {
  applyDefaultModelEverywhere,
  connectClaudeProvider,
  connectAntigravityProvider,
  agentModelRuntimeError,
  clearAgentTypeDefault,
  createAgentModel,
  deleteAgentModel,
  deleteAgentProvider,
  importProviderModel,
  listAgentModelSettings,
  listProjectDefaultOverrides,
  resetProjectDefaults,
  changeProviderSource,
  readAgentModelSettings,
  resolveAgentModelConfig,
  listAgentTypeStartDefaults,
  resolveAgentTypeModelDefault,
  setAgentModelDefaultEffort,
  setAgentTypeDefault,
  setCodexAccountId,
  setCommitMessageEffort,
  setCommitMessageModel,
  setDefaultAgentEffort,
  setDefaultAgentModel,
  setPlanningEffort,
  setPlanningModel,
  setProviderApiKey,
  setProviderDefaultAgentModel,
  syncAgentModelEfforts,
  updateAgentModel,
  updateProviderConnection,
} from '../core/agents/agentModelSettings/agentModelSettings'
import { readProviderUsage } from '../core/agents/providerUsage/providerUsage'
import {
  globalProviderRoot,
  hasOwnProviderSettings,
  providerSourceSchema,
  readProviderSource,
  resolveProviderRoot,
} from '../core/agents/providerSource/providerSource'
import {
  createCodexAccount,
  listCodexAccounts,
  readCodexAccountStatus,
  startCodexLogin,
} from '../core/agents/codexAccounts/codexAccounts'
import {
  readClaudeAuthStatus,
  resolveClaudeConfigDir,
  startClaudeLogin,
} from '../core/agents/claudeAccounts/claudeAccounts'
import {
  discoverProviderModels,
  listAvailableProviderModels,
} from '../core/agents/agentModelSettings/discoverModels'
import { searchMatchIndex } from '../lib/searchText'
import { ensureAgentWorktree } from '../core/agents/agentWorktrees/agentWorktrees'
import {
  createFeatureAgent,
  listFeatureAgents,
  markFeatureAgentRead,
  markFeatureAgentUnread,
  readFeatureAgents,
  renameFeatureAgent,
  setActiveFeatureAgent,
  setFeatureAgentArchived,
  setFeatureAgentEffort,
  setFeatureAgentPinned,
} from '../core/agents/featureAgents/featureAgents'
import {
  listNotifications,
  notificationScopeSchema,
  setNotificationsArchived,
  syncAgentActivityNotifications,
  type NotificationScope,
} from '../core/agents/notifications/notifications'
import {
  approveMergeReview,
  listMergeReviews,
  mergeApprovedReview,
  syncMergeReviews,
} from '../core/agents/mergeReview/mergeReview'
import {
  appendAgentConversationMessages,
  createAgentConversation,
  createAgentConversationSummaryReader,
  getAgentConversation,
  groupAgentConversationSummaries,
  listAgentConversations,
  updateAgentConversation,
  updateAgentConversationInbox,
  updateAgentConversationMessageCtas,
} from '../core/agents/agentConversations/agentConversations'
import {
  createAgentType,
  deleteAgentType,
  describeAgentType,
  getAgentType,
  isStartableAgentType,
  listAgentTypes,
  setAgentTypeArchived,
  updateAgentType,
} from '../core/agents/agentTypes/agentTypes'
import { FEATURE_AGENT_TYPE_ID, type AgentType } from '../schemas/agentType.schema'
import { conversationInstructions } from './agents/conversationInstructions/conversationInstructions'
import { buildTaskContext } from '../core/context/buildTaskContext/buildTaskContext'
import { resolveGitIdentity } from '../core/repositories/resolveGitIdentity/resolveGitIdentity'
import {
  closeAllDatabases,
  getDatabase,
} from '../core/database/databaseConnection/databaseConnection'
import { inspectDatabase } from '../core/database/inspectDatabase/inspectDatabase'
import { resolveDatabasePath } from '../core/database/resolveDatabasePath/resolveDatabasePath'
import {
  findFreePort,
  localPortOf,
  readMainPreviewUrl,
  readPortOwnership,
} from '../core/repositories/portOwner/portOwner'
import { resolveRepositoryPath } from '../core/repositories/repositoryScanner/scanRepository/scanRepository'

const agentTypeIdBodySchema = z
  .string()
  .trim()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .max(64)

const createAgentConversationBodySchema = z
  .object({
    typeId: agentTypeIdBodySchema,
    title: z.string().trim().min(1).max(120).optional(),
    modelId: z.string().trim().min(1).max(80).optional(),
    effort: z.string().trim().min(1).max(40).optional(),
  })
  .strict()

const updateAgentConversationModelBodySchema = z
  .object({
    modelId: z.string().trim().min(1).max(80).optional(),
    effort: z.string().trim().min(1).max(40).optional(),
  })
  .strict()
  .refine((value) => value.modelId !== undefined || value.effort !== undefined, {
    message: 'Choose a model or effort.',
  })

const agentConversationMessageBodySchema = z
  .object({
    message: z.string().trim().max(12_000),
    attachments: z
      .array(
        z
          .object({ name: z.string().min(1).max(255), data: z.string().max(6_000_000) })
          .strict(),
      )
      .max(5)
      .optional(),
  })
  .strict()
  .refine((value) => Boolean(value.message || value.attachments?.length))

const archiveAgentTypeBodySchema = z.object({ archived: z.boolean() }).strict()

async function resolveEnabledAgentModel(props: { root: string; modelId: string }) {
  const { settings } = await readAgentModelSettings({ root: props.root })
  const model = settings.models.find(
    (candidate) => candidate.id === props.modelId && candidate.enabled,
  )
  if (!model) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: `The model "${props.modelId}" is not enabled in Agent Center model settings.`,
    })
  }
  return model
}

function assertSupportedEffort(props: {
  model: Awaited<ReturnType<typeof resolveEnabledAgentModel>>
  effort: string
}): void {
  const efforts = props.model.efforts?.length
    ? props.model.efforts
    : ['low', 'medium', 'high']
  if (!efforts.includes(props.effort)) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: `This model supports ${efforts.join(', ')} effort.`,
    })
  }
}

const planApprovalBodySchema = z
  .object({
    confirmHuman: z.literal(true),
    approvedBy: z.string().min(1),
    note: z.string().optional(),
    acknowledgedAssumptionIds: z.array(z.string()).default([]),
    approveRubrics: z.boolean().default(true),
    checklist: z
      .object({
        problemUnderstood: z.boolean(),
        usersIdentified: z.boolean(),
        outcomeClear: z.boolean(),
        worthBuilding: z.boolean(),
      })
      .strict(),
  })
  .strict()

const sectionApprovalBodySchema = z
  .object({
    confirmHuman: z.literal(true),
    approvedBy: z.string().min(1),
    note: z.string().optional(),
  })
  .strict()

const sectionRevokeBodySchema = z
  .object({
    confirmHuman: z.literal(true),
  })
  .strict()

const questionAnswerBodySchema = z
  .object({
    confirmHuman: z.literal(true),
    answer: z.string().min(1),
    resolvedBy: z.string().min(1),
  })
  .strict()

const questionRemoveBodySchema = z
  .object({ confirmHuman: z.literal(true), removedBy: z.string().min(1).optional() })
  .strict()

const decisionDraftCreateBodySchema = decisionDraftInputSchema
  .extend({ authoredBy: z.string().min(1).optional() })
  .strict()

const decisionDraftAcceptBodySchema = z
  .object({
    confirmHuman: z.literal(true),
    acceptedBy: z.string().min(1),
    approve: z.boolean().optional(),
    note: z.string().optional(),
  })
  .strict()

const decisionDraftRejectBodySchema = z
  .object({
    confirmHuman: z.literal(true),
    reviewedBy: z.string().min(1),
    note: z.string().optional(),
  })
  .strict()

const rubricApprovalBodySchema = z
  .object({
    confirmHuman: z.literal(true),
    approvedBy: z.string().min(1),
    note: z.string().optional(),
  })
  .strict()

const decisionApprovalBodySchema = z
  .object({
    confirmHuman: z.literal(true),
    approvedBy: z.string().min(1),
    note: z.string().optional(),
  })
  .strict()

const removeFeatureBodySchema = z
  .object({
    confirm: z.literal(true),
    featureId: z.string(),
    revision: z.string().length(64),
  })
  .strict()

const notificationArchiveBodySchema = z
  .object({
    action: z.enum(['archive', 'restore']),
    ids: z.array(z.string().min(1).max(80)).max(200).optional(),
    scope: notificationScopeSchema,
    includeArchived: z.boolean().optional(),
  })
  .strict()

const notificationSyncBodySchema = z
  .object({
    scope: notificationScopeSchema.optional(),
    includeArchived: z.boolean().optional(),
  })
  .strict()

const mergeReviewActionBodySchema = z
  .object({
    approvedBy: z.string().trim().min(1).max(120),
    expectedPlanVersion: z.string().trim().min(1).max(120).optional(),
    expectedRevisionKey: z.string().trim().min(1).max(120).optional(),
  })
  .strict()

function parseNotificationScope(props: {
  kind?: string | null
  featureId?: string | null
  agentId?: string | null
}): NotificationScope {
  const kind = props.kind?.trim() || 'global'
  const candidate =
    kind === 'global'
      ? { kind: 'global' as const }
      : kind === 'feature'
        ? { kind: 'feature' as const, featureId: props.featureId ?? '' }
        : kind === 'agent'
          ? {
              kind: 'agent' as const,
              featureId: props.featureId ?? '',
              agentId: props.agentId ?? '',
            }
          : undefined
  const parsed = notificationScopeSchema.safeParse(candidate)
  if (!parsed.success) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'Choose a global, feature, or agent notification scope.',
    })
  }
  return parsed.data
}

const createFeatureBodySchema = z
  .object({
    title: z.string().trim().min(1).max(160).optional(),
    description: z.string().trim().max(500).optional(),
    brief: z.string().trim().max(8000).optional(),
    model: z.string().trim().min(1).max(80).optional(),
    effort: z.string().trim().min(1).max(40).optional(),
    startPlanning: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Boolean(value.title || value.brief), {
    message: 'Provide a feature name or a brief for the planning agent.',
  })

const renameFeatureBodySchema = z
  .object({
    title: z.string().trim().min(1).max(160),
  })
  .strict()

function planningPrompt(props: {
  featureId: string
  featurePath: string
  title: string
  description?: string
  brief?: string
}): string {
  return [
    `Start planning the new Agent Center feature "${props.title}" (${props.featureId}).`,
    props.description ? `\nOne-line description: ${props.description}` : '',
    props.brief ? `\nBrief from the human:\n${props.brief}` : '',
    '',
    `The feature is new and exists only at \`${props.featurePath}/\` — it is not in your git worktree. Read that directory for the plan and edit it there.`,
    'Follow the feature-agent, feature-planner and feature-updater skills in ' +
      (process.env.AGENT_CENTER_HOME ?? '.') +
      '/.agents/skills/ to write the full plan: discovery, requirements, acceptance criteria, screens, flows, tasks with file scope, rubric, evaluations, and decision drafts.',
    'The title above is provisional. Once the plan is clear, choose a short, specific feature title from it and set it with `"$AC_CLI" feature rename ' +
      props.featureId +
      ' --title "<title>"`.',
    'Keep ids stable. Validate with `"$AC_CLI" feature validate ' +
      props.featureId +
      ' --json`. Propose decisions as drafts; never approve or accept them. Ask only the questions that materially change the plan.',
  ]
    .filter(Boolean)
    .join('\n')
}

function sendJson(props: {
  response: ServerResponse
  status: number
  body: unknown
}): void {
  const raw = JSON.stringify(props.body)
  props.response.statusCode = props.status
  props.response.setHeader('Content-Type', 'application/json; charset=utf-8')
  props.response.setHeader('Cache-Control', 'no-store')
  props.response.end(raw)
}

function sendError(props: { response: ServerResponse; error: unknown }): void {
  if (isAgentCenterError(props.error)) {
    const status =
      props.error.code === ERROR_CODES.featureNotFound ||
      props.error.code === ERROR_CODES.taskNotFound ||
      props.error.code === ERROR_CODES.selectionNotFound
        ? 404
        : props.error.code === ERROR_CODES.validationFailed ||
            props.error.code === ERROR_CODES.planNotApproved ||
            props.error.code === ERROR_CODES.planStale ||
            props.error.code === ERROR_CODES.invalidTransition
          ? 409
          : props.error.code === ERROR_CODES.invalidArguments
            ? 400
            : props.error.code === ERROR_CODES.repositoryBoundary ||
                props.error.code === ERROR_CODES.featureScope
              ? 403
              : props.error.code === ERROR_CODES.staleVersion ||
                  props.error.code === ERROR_CODES.conflict
                ? 409
                : 500
    sendJson({ response: props.response, status, body: props.error.toJSON() })
    return
  }
  sendJson({
    response: props.response,
    status: 500,
    body: {
      error: {
        code: ERROR_CODES.internal,
        message: props.error instanceof Error ? props.error.message : String(props.error),
      },
    },
  })
}

async function readBody(props: {
  request: IncomingMessage
  maxBytes?: number
}): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of props.request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.length
    if (size > (props.maxBytes ?? 64 * 1024)) {
      throw new AgentCenterError({
        code: ERROR_CODES.invalidArguments,
        message: 'Request body exceeds the allowed size.',
      })
    }
    chunks.push(buffer)
  }
  if (size === 0) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch (error) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: `Request body is not valid JSON: ${(error as Error).message}`,
    })
  }
}

async function handleSourceControl(props: {
  action: string
  root: string
  settingsRoot: string
  request: IncomingMessage
  response: ServerResponse
  url: URL
}): Promise<void> {
  const { action, root, settingsRoot, request, response, url } = props
  if (action === 'status' && request.method === 'GET') {
    sendJson({ response, status: 200, body: await getSourceControlStatus({ root }) })
    return
  }
  if (action === 'diff' && request.method === 'GET') {
    const filePath = url.searchParams.get('path') ?? ''
    try {
      sendJson({
        response,
        status: 200,
        body: await readSourceControlDiff({ root, path: filePath }),
      })
    } catch (error) {
      throw new AgentCenterError({
        code: ERROR_CODES.invalidArguments,
        message: error instanceof Error ? error.message : 'Could not read the diff.',
      })
    }
    return
  }
  if (action === 'media' && request.method === 'GET') {
    const side = url.searchParams.get('side') === 'head' ? 'head' : 'working'
    try {
      const media = await readSourceControlMedia({
        root,
        path: url.searchParams.get('path') ?? '',
        side,
      })
      response.statusCode = 200
      response.setHeader('Content-Type', media.contentType)
      response.setHeader('Content-Length', media.content.length)
      response.setHeader('X-Content-Type-Options', 'nosniff')
      response.setHeader('Cache-Control', 'no-store')
      if (media.contentType === 'image/svg+xml')
        response.setHeader(
          'Content-Security-Policy',
          "default-src 'none'; style-src 'unsafe-inline'; sandbox",
        )
      response.end(media.content)
    } catch (error) {
      throw new AgentCenterError({
        code: ERROR_CODES.invalidArguments,
        message: error instanceof Error ? error.message : 'Could not read the file.',
      })
    }
    return
  }
  if (action === 'generate-message' && request.method === 'POST') {
    try {
      sendJson({
        response,
        status: 200,
        body: await generateSourceControlMessage({ root, settingsRoot }),
      })
    } catch (error) {
      throw new AgentCenterError({
        code: ERROR_CODES.invalidArguments,
        message:
          error instanceof Error ? error.message : 'Could not generate a commit message.',
      })
    }
    return
  }
  if (action === 'commit' && request.method === 'POST') {
    const parsed = z
      .object({ message: z.string().trim().min(1).max(5000) })
      .strict()
      .safeParse(await readBody({ request }))
    if (!parsed.success)
      throw new AgentCenterError({
        code: ERROR_CODES.invalidArguments,
        message: 'Write a commit message first.',
      })
    try {
      sendJson({
        response,
        status: 200,
        body: await commitSourceControl({ root, message: parsed.data.message }),
      })
    } catch (error) {
      throw new AgentCenterError({
        code: ERROR_CODES.invalidArguments,
        message: error instanceof Error ? error.message : 'Could not commit the changes.',
      })
    }
    return
  }
  if (action === 'push' && request.method === 'POST') {
    try {
      sendJson({ response, status: 200, body: await pushSourceControl({ root }) })
    } catch (error) {
      throw new AgentCenterError({
        code: ERROR_CODES.invalidArguments,
        message: error instanceof Error ? error.message : 'Could not push the branch.',
      })
    }
    return
  }
  if (action === 'branches' && request.method === 'GET') {
    try {
      sendJson({ response, status: 200, body: await listSourceControlBranches({ root }) })
    } catch (error) {
      throw new AgentCenterError({
        code: ERROR_CODES.invalidArguments,
        message: error instanceof Error ? error.message : 'Could not list branches.',
      })
    }
    return
  }
  if (action === 'branch' && request.method === 'POST') {
    const parsed = z
      .object({ name: z.string().trim().min(1).max(120), create: z.boolean().optional() })
      .strict()
      .safeParse(await readBody({ request }))
    if (!parsed.success)
      throw new AgentCenterError({
        code: ERROR_CODES.invalidArguments,
        message: 'Provide a valid branch name.',
      })
    try {
      sendJson({
        response,
        status: 200,
        body: await switchSourceControlBranch({
          root,
          name: parsed.data.name,
          create: parsed.data.create,
        }),
      })
    } catch (error) {
      throw new AgentCenterError({
        code: ERROR_CODES.invalidArguments,
        message: error instanceof Error ? error.message : 'Could not switch branches.',
      })
    }
    return
  }
  if (action === 'discard' && request.method === 'POST') {
    try {
      sendJson({
        response,
        status: 200,
        body: await discardSourceControlChanges({ root }),
      })
    } catch (error) {
      throw new AgentCenterError({
        code: ERROR_CODES.invalidArguments,
        message:
          error instanceof Error ? error.message : 'Could not discard the changes.',
      })
    }
    return
  }
  throw new AgentCenterError({
    code: ERROR_CODES.invalidArguments,
    message: 'Unknown source control action.',
  })
}

type PreviewApiOptions = {
  server: PreviewServer
  mount: (handle: Connect.NextHandleFunction) => unknown
}

const publishingHostToken = process.env.AGENT_CENTER_PUBLISHING_HOST_TOKEN
delete process.env.AGENT_CENTER_PUBLISHING_HOST_TOKEN

export function agentCenterApiPlugin(props: {
  root: string
  /** The project's own development server; Main keeps using this origin. */
  mainAppUrl?: string
  workspaces?: WorkspaceRoots
  /** Filled in by the terminal plugin so this API can list and end sessions. */
  terminalLifecycle?: TerminalRuntime
  /** `packages/schemas` in the Agent Center installation projects import types from. */
  schemasPackageDirectory?: string
}): Plugin & { startPreview: (options: PreviewApiOptions) => void } {
  const schemasPackageDirectory =
    props.schemasPackageDirectory ??
    join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'packages', 'schemas')
  const previews = createAgentPreviews()
  const workspaces = props.workspaces ?? createWorkspaceRoots({ root: props.root })
  const devServers = createDevServers({
    root: props.root,
    basePort: Number(new URL(props.mainAppUrl ?? 'http://127.0.0.1:8081').port) || 8081,
  })
  const electronPreviews = createElectronPreviews({ root: props.root })
  const defaultMainPreviewUrl = (): string => props.mainAppUrl ?? 'http://127.0.0.1:8081'
  const defaultMainPreviewPort = (): number =>
    localPortOf({ url: defaultMainPreviewUrl() }).port ?? 8081
  /** Main's preview address from preview.port, with a legacy local override as fallback. */
  const mainPreviewUrl = async (): Promise<string> => {
    const fallback = defaultMainPreviewUrl()
    const configured = (await readProjectConfig({ root: props.root })).config.preview
      ?.port
    if (configured) return applyPreviewPort({ url: fallback, port: configured })
    return (await readMainPreviewUrl({ root: props.root, fallback })).url
  }
  const runner = createRuntimeSupervisor({ root: props.root })
  /** The projects screen manages only the Agent Center global provider accounts. */
  const homeGlobalScope = process.env.AGENT_CENTER_PROVIDER_SCOPE === 'global'
  const conversationRunner = createConversationRuntimeSupervisor({ root: props.root })
  const conversationSummaries = createAgentConversationSummaryReader({ root: props.root })
  let reviewServer: ReturnType<typeof createReviewServer> | undefined
  const clients = new Set<ServerResponse>()
  let watcher: FSWatcher | null = null
  let debounce: NodeJS.Timeout | null = null

  const broadcast = (event: {
    type: string
    path?: string
    paths?: string[]
    structural?: boolean
    line?: number
    column?: number
    at: string
  }): void => {
    const payload = `data: ${JSON.stringify(event)}\n\n`
    for (const client of clients) {
      try {
        client.write(payload)
      } catch {
        clients.delete(client)
      }
    }
  }

  // Every path that changed since the last broadcast. Changes are merged into
  // one event, and its paths let a page refetch only for its own feature.
  const pendingPaths = new Set<string>()
  let pendingSince = 0
  const scheduleBroadcast = (path: string): void => {
    if (path.includes('.agent-center/state.lock') || path.endsWith('.tmp')) return
    if (pendingPaths.size === 0) pendingSince = Date.now()
    pendingPaths.add(path)
    if (debounce) clearTimeout(debounce)
    // Wait for writes to settle, but never longer than a second, so a stream
    // of writes from a busy agent still reaches the UI.
    const waited = Date.now() - pendingSince
    debounce = setTimeout(
      () => {
        debounce = null
        const paths = [...pendingPaths]
        pendingPaths.clear()
        broadcast({
          type: 'features-changed',
          path,
          paths,
          at: new Date().toISOString(),
        })
      },
      Math.max(0, Math.min(120, 1000 - waited)),
    )
  }

  // Files changed outside Agent Center reach the open editors, the Files tree,
  // and Source control. A separate event type, so feature pages do not refetch
  // on every file an agent writes.
  let projectFiles: { close: () => void } | null = null
  const watchProjectFiles = (activityChanged: (path: string) => void): void => {
    projectFiles?.close()
    projectFiles = createProjectFileWatcher({
      root: props.root,
      onChange: (change) => {
        const conversationChanged = change.paths.some((path) =>
          /^\.agent-center\/(conversations(?:\/[^/]+\.json)?|agent-types\.json)$/.test(
            path,
          ),
        )
        if (conversationChanged)
          broadcast({ type: 'agent-conversations-changed', at: new Date().toISOString() })
        const paths = change.paths.filter(
          (path) =>
            !/^\.agent-center\/(conversations(?:\/|$)|agent-types\.json$)/.test(path),
        )
        if (
          paths.some((path) => path.endsWith('agent-center.config.ts')) ||
          change.structural
        )
          clearProjectConfigCache({ root: props.root })
        if (paths.length === 0) return
        paths
          .filter(
            (path) =>
              !path.startsWith('.agent-center/') &&
              /(?:^|\/)content(?:\/|$)|(?:^|\/)agent-center\.config\.ts$/.test(path),
          )
          .forEach((path) => activityChanged(resolve(props.root, path)))
        broadcast({
          type: 'project-files-changed',
          paths,
          structural: change.structural,
          at: new Date().toISOString(),
        })
      },
    })
  }

  const closeWatcher = (): void => {
    watcher?.close()
    watcher = null
    projectFiles?.close()
    projectFiles = null
    if (debounce) clearTimeout(debounce)
    debounce = null
    pendingPaths.clear()
  }

  const attach = (mount: PreviewApiOptions['mount']): void => {
    mount(async (request, response, next) => {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1')

      // The hosting app's development rail loads the embed bundle from here, so
      // nothing has to be copied into the app's static assets.
      if (
        url.pathname === '/embed/agents-sidebar.js' ||
        url.pathname === '/embed/agent-center.css'
      ) {
        const fileName = url.pathname.endsWith('.js')
          ? 'agents-sidebar.js'
          : 'agent-center.css'
        const filePath = join(
          props.root,
          'integrations',
          'agent-center',
          'dist-embed',
          fileName,
        )
        try {
          const body = await readFile(filePath)
          response.setHeader(
            'Content-Type',
            fileName.endsWith('.js') ? 'application/javascript' : 'text/css',
          )
          response.setHeader('Cache-Control', 'no-store')
          response.end(body)
        } catch {
          sendJson({
            response,
            status: 404,
            body: {
              error: {
                message:
                  'The embed bundle is not built. Run npm run embed in integrations/agent-center.',
              },
            },
          })
        }
        return
      }

      if (!url.pathname.startsWith('/api/')) {
        next()
        return
      }
      // A hosting app on another origin (the embedded agents sidebar) calls this
      // API directly. It is a local tool with no cookie auth, so reflect any origin.
      if (
        process.env.AGENT_CENTER_DESKTOP === '1' &&
        request.headers.origin &&
        request.headers.origin !== `http://${request.headers.host}`
      ) {
        response.statusCode = 403
        response.end('Cross-origin requests are not allowed.')
        return
      }
      if (process.env.AGENT_CENTER_DESKTOP !== '1')
        response.setHeader('Access-Control-Allow-Origin', request.headers.origin ?? '*')
      response.setHeader('Vary', 'Origin')
      response.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS')
      response.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Accept, X-Ac-Workspace, X-Ac-Provider-Scope',
      )
      if (request.method === 'OPTIONS') {
        response.statusCode = 204
        response.end()
        return
      }

      // Project panels (files, source control, npm scripts, terminal) follow the
      // workspace the client selected. Agent Center data stays canonical.
      const requestedWorkspace =
        url.searchParams.get('workspace') ??
        (typeof request.headers['x-ac-workspace'] === 'string'
          ? request.headers['x-ac-workspace']
          : null)
      let activeProjectRoot: Promise<string> | null = null
      const projectRoot = (): Promise<string> =>
        (activeProjectRoot ??= workspaces.resolveRoot(requestedWorkspace))

      // Provider requests use the Agent Center global accounts on the projects
      // screen, or when the Agent Center settings page asks for them.
      const globalScope =
        (homeGlobalScope || request.headers['x-ac-provider-scope'] === 'global') &&
        globalProviderRoot().root
      const modelRoot = globalScope || props.root
      /** Agent types edit Agent Center settings in global scope, else this project. */
      const typeLayer = globalScope ? ('global' as const) : ('project' as const)
      /** The root that owns the provider sign-ins this request uses. */
      const accountRoot = (): string =>
        resolveProviderRoot({ root: modelRoot }).providerRoot

      if (
        process.env.AGENT_CENTER_DESKTOP === '1' &&
        url.pathname === '/api/desktop/shutdown' &&
        request.method === 'POST'
      ) {
        previews.close()
        devServers.close()
        electronPreviews.close()
        // The process exits next; close the database so SQLite checkpoints its WAL.
        closeAllDatabases()
        sendJson({ response, status: 200, body: { ok: true } })
        return
      }

      if (
        process.env.AGENT_CENTER_DESKTOP === '1' &&
        url.pathname === '/api/desktop/previews' &&
        request.method === 'GET'
      ) {
        sendJson({ response, status: 200, body: await previews.list() })
        return
      }

      try {
        if (
          process.env.AGENT_CENTER_DESKTOP === '1' &&
          url.pathname === '/api/desktop/previews' &&
          request.method === 'POST'
        ) {
          const input = z
            .object({ key: z.string().max(256), action: z.enum(['stop', 'start']) })
            .strict()
            .parse(await readBody({ request }))
          if (input.action === 'stop') await previews.pause({ key: input.key })
          else await previews.resume({ key: input.key })
          sendJson({ response, status: 200, body: await previews.list() })
          return
        }
        if (url.pathname === '/api/terminal/processes' && request.method === 'GET') {
          const processes = props.terminalLifecycle?.processes ?? null
          sendJson({
            response,
            status: 200,
            body: terminalProcessesViewSchema.parse({
              available: Boolean(processes),
              project: {
                name: basename(props.root) || 'Project',
                root: props.root,
              },
              processes: processes ? await processes.list() : [],
            }),
          })
          return
        }
        if (
          url.pathname === '/api/terminal/processes/terminate' &&
          request.method === 'POST'
        ) {
          const parsed = terminateTerminalProcessSchema.safeParse(
            await readBody({ request }),
          )
          if (!parsed.success) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'A terminal session id is required.',
            })
          }
          const processes = props.terminalLifecycle?.processes
          if (!processes)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Terminal processes are not available in this build.',
            })
          try {
            sendJson({
              response,
              status: 200,
              body: await processes.terminate({ sessionId: parsed.data.sessionId }),
            })
          } catch (error) {
            throw new AgentCenterError({
              code:
                error instanceof TerminalProcessNotFoundError
                  ? ERROR_CODES.selectionNotFound
                  : ERROR_CODES.internal,
              message:
                error instanceof Error
                  ? error.message
                  : 'The terminal process could not be terminated.',
            })
          }
          return
        }
        const evidenceMedia = url.pathname.match(
          /^\/api\/features\/([a-z0-9-]+)\/evidence\/((?:P?RUN)-[A-Za-z0-9-]+)\/(EV-\d{2,})$/,
        )
        if (evidenceMedia && request.method === 'GET') {
          const bundle = await loadFeatureBundle({
            root: props.root,
            featureId: evidenceMedia[1],
          })
          const run = [
            ...bundle.state.evaluationRuns,
            ...bundle.state.productionRuns,
          ].find((item) => item.runId === evidenceMedia[2])
          const evidence = run?.evidence.find((item) => item.id === evidenceMedia[3])
          const mediaTypes: Record<string, string> = {
            '.png': 'image/png',
            '.jpg': 'image/jpeg',
            '.jpeg': 'image/jpeg',
            '.webp': 'image/webp',
            '.gif': 'image/gif',
            '.mp4': 'video/mp4',
            '.webm': 'video/webm',
            '.ogv': 'video/ogg',
            '.mov': 'video/quicktime',
          }
          const contentType = evidence?.path
            ? mediaTypes[extname(evidence.path).toLowerCase()]
            : undefined
          if (
            !evidence?.path ||
            !['screenshot', 'recording', 'file'].includes(evidence.type) ||
            !contentType
          ) {
            sendJson({
              response,
              status: 404,
              body: { error: { message: 'Media evidence is unavailable.' } },
            })
            return
          }
          const root = await realpath(props.root)
          const path = isAbsolute(evidence.path)
            ? relative(props.root, evidence.path)
            : evidence.path
          const resolved = await resolveRepositoryPath({ root, path }).catch(() => null)
          if (!resolved) {
            sendJson({
              response,
              status: 404,
              body: { error: { message: 'Media evidence is unavailable.' } },
            })
            return
          }
          const info = await stat(resolved.absolutePath).catch(() => null)
          if (!info?.isFile()) {
            sendJson({
              response,
              status: 404,
              body: { error: { message: 'Media evidence is unavailable.' } },
            })
            return
          }
          response.setHeader('Content-Type', contentType)
          response.setHeader('X-Content-Type-Options', 'nosniff')
          response.setHeader('Cache-Control', 'no-store')
          response.setHeader('Accept-Ranges', 'bytes')
          const range = request.headers.range?.match(/^bytes=(\d*)-(\d*)$/)
          let start = 0
          let end = info.size - 1
          if (request.headers.range) {
            if (!range || (!range[1] && !range[2]) || info.size === 0) {
              response.statusCode = 416
              response.setHeader('Content-Range', `bytes */${info.size}`)
              response.end()
              return
            }
            if (range[1]) {
              start = Number(range[1])
              if (range[2]) end = Math.min(Number(range[2]), end)
            } else {
              const suffix = Number(range[2])
              start = Math.max(0, info.size - suffix)
            }
            if (
              !Number.isSafeInteger(start) ||
              !Number.isSafeInteger(end) ||
              start > end ||
              start >= info.size
            ) {
              response.statusCode = 416
              response.setHeader('Content-Range', `bytes */${info.size}`)
              response.end()
              return
            }
            response.statusCode = 206
            response.setHeader('Content-Range', `bytes ${start}-${end}/${info.size}`)
          }
          response.setHeader('Content-Length', Math.max(0, end - start + 1))
          if (info.size === 0) {
            response.end()
            return
          }
          const stream = createReadStream(resolved.absolutePath, { start, end })
          stream.on('error', () => response.destroy())
          stream.pipe(response)
          return
        }
        if (url.pathname === '/api/review-pages/prepare' && request.method === 'POST') {
          const parsed = z
            .object({ target: z.literal('expo') })
            .strict()
            .safeParse(await readBody({ request }))
          if (!parsed.success)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'A known review target is required.',
            })
          reviewServer ??= createReviewServer({
            root: props.root,
            origin: process.env.VITE_APP_URL,
          })
          const result = await reviewServer.ensureReady()
          sendJson({ response, status: 200, body: result })
          return
        }
        if (url.pathname === '/api/provider-source' && request.method === 'GET') {
          const global = globalProviderRoot().root
          sendJson({
            response,
            status: 200,
            body: {
              scope: globalScope ? 'global' : 'project',
              globalAvailable: Boolean(global),
              ...readProviderSource({ root: modelRoot }),
              ownSettingsSaved:
                !globalScope && hasOwnProviderSettings({ root: modelRoot }).saved,
              overriddenDefaults: globalScope
                ? []
                : (await listProjectDefaultOverrides({ root: modelRoot })).overrides,
              providerRoot: accountRoot(),
              usesGlobal: Boolean(global) && accountRoot() === global,
              connectedProviders: (await listAgentModelSettings({ root: modelRoot }))
                .configuredProviders.length,
            },
          })
          return
        }
        if (url.pathname === '/api/provider-source' && request.method === 'POST') {
          const parsed = providerSourceSchema.safeParse(await readBody({ request }))
          if (!parsed.success || globalScope)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Choose where this project gets its provider accounts.',
            })
          try {
            sendJson({
              response,
              status: 200,
              body: await changeProviderSource({ root: modelRoot, source: parsed.data }),
            })
          } catch (error) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message:
                error instanceof Error
                  ? error.message
                  : 'Could not change the provider accounts.',
            })
          }
          return
        }
        if (
          url.pathname === '/api/provider-source/reset-defaults' &&
          request.method === 'POST'
        ) {
          if (globalScope)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Agent Center defaults have nothing to reset to.',
            })
          sendJson({
            response,
            status: 200,
            body: await resetProjectDefaults({ root: modelRoot }),
          })
          return
        }
        if (url.pathname === '/api/agent-models' && request.method === 'GET') {
          sendJson({
            response,
            status: 200,
            body: await listAgentModelSettings({ root: modelRoot }),
          })
          return
        }
        if (url.pathname === '/api/agent-runtime/restart' && request.method === 'POST') {
          await restartRuntimeSupervisor({ root: props.root })
          sendJson({ response, status: 200, body: { restarted: true } })
          return
        }
        if (url.pathname === '/api/claude-account' && request.method === 'GET') {
          const { settings } = await readAgentModelSettings({ root: modelRoot })
          const accounts = await Promise.all(
            (['machine', 'project'] as const).map(async (account) => {
              const status = await readClaudeAuthStatus({
                configDir: await resolveClaudeConfigDir({ root: accountRoot(), account }),
                fresh: url.searchParams.get('refresh') === '1',
              })
              return { account, signedIn: status.signedIn, email: status.email }
            }),
          )
          sendJson({
            response,
            status: 200,
            body: { selected: settings.claudeAccount ?? 'machine', accounts },
          })
          return
        }
        if (url.pathname === '/api/claude-account/login' && request.method === 'POST') {
          const parsed = z
            .object({ account: z.enum(['machine', 'project']) })
            .strict()
            .safeParse(await readBody({ request }))
          if (!parsed.success)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Choose which Claude account to sign in.',
            })
          try {
            await startClaudeLogin({
              configDir: await resolveClaudeConfigDir({
                root: accountRoot(),
                account: parsed.data.account,
              }),
            })
          } catch (error) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message:
                error instanceof Error
                  ? `Could not start Claude sign-in: ${error.message}`
                  : 'Could not start Claude sign-in.',
            })
          }
          sendJson({ response, status: 200, body: { started: true } })
          return
        }
        if (
          url.pathname === '/api/agent-models/connect-antigravity' &&
          request.method === 'POST'
        ) {
          try {
            sendJson({
              response,
              status: 200,
              body: await connectAntigravityProvider({ root: modelRoot }),
            })
          } catch (error) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message:
                error instanceof Error ? error.message : 'Could not connect Antigravity.',
            })
          }
          return
        }
        if (
          url.pathname === '/api/agent-models/connect-claude' &&
          request.method === 'POST'
        ) {
          const parsed = z
            .object({ account: z.enum(['machine', 'project']) })
            .strict()
            .safeParse(await readBody({ request }))
          if (!parsed.success)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Choose which Claude account to use.',
            })
          const status = await readClaudeAuthStatus({
            configDir: await resolveClaudeConfigDir({
              root: accountRoot(),
              account: parsed.data.account,
            }),
            fresh: true,
          })
          if (!status.signedIn)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Sign in to Claude before connecting it.',
            })
          sendJson({
            response,
            status: 200,
            body: await connectClaudeProvider({
              root: modelRoot,
              account: parsed.data.account,
            }),
          })
          return
        }
        if (url.pathname === '/api/codex-accounts' && request.method === 'GET') {
          const { settings } = await readAgentModelSettings({ root: modelRoot })
          const { accounts } = await listCodexAccounts({ root: accountRoot() })
          const projectAccount = accounts.find((account) => account.owned)
          const statuses = await Promise.all(
            accounts.map(async (account) => ({
              id: account.id,
              ...(await readCodexAccountStatus({ home: account.home })),
            })),
          )
          sendJson({
            response,
            status: 200,
            body: {
              accounts,
              selectedId:
                settings.codexAccountId &&
                accounts.some((account) => account.id === settings.codexAccountId)
                  ? settings.codexAccountId
                  : (projectAccount ?? accounts[0]!).id,
              statuses,
            },
          })
          return
        }
        if (url.pathname === '/api/codex-accounts' && request.method === 'POST') {
          const parsed = z
            .object({ name: z.string().trim().min(1).max(40) })
            .strict()
            .safeParse(await readBody({ request }))
          if (!parsed.success)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Name the account with 1–40 characters.',
            })
          sendJson({
            response,
            status: 201,
            body: await createCodexAccount({
              root: accountRoot(),
              name: parsed.data.name,
            }),
          })
          return
        }
        if (url.pathname === '/api/codex-accounts/login' && request.method === 'POST') {
          const parsed = z
            .object({ accountId: z.string().trim().min(1).max(64) })
            .strict()
            .safeParse(await readBody({ request }))
          if (!parsed.success)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Choose an existing Codex account.',
            })
          const { accounts } = await listCodexAccounts({ root: accountRoot() })
          const account = accounts.find((item) => item.id === parsed.data.accountId)
          if (!account)
            throw new AgentCenterError({
              code: ERROR_CODES.selectionNotFound,
              message: 'That Codex account no longer exists.',
            })
          try {
            await startCodexLogin({ home: account.home })
          } catch (error) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message:
                error instanceof Error
                  ? `Could not start Codex sign-in: ${error.message}`
                  : 'Could not start Codex sign-in.',
            })
          }
          sendJson({ response, status: 200, body: { started: true } })
          return
        }
        if (url.pathname === '/api/codex-accounts/select' && request.method === 'POST') {
          const parsed = z
            .object({ accountId: z.string().trim().min(1).max(64).nullable() })
            .strict()
            .safeParse(await readBody({ request }))
          if (!parsed.success)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Choose an existing Codex account.',
            })
          sendJson({
            response,
            status: 200,
            body: {
              settings: await setCodexAccountId({
                root: modelRoot,
                accountId: parsed.data.accountId,
              }),
            },
          })
          return
        }
        if (url.pathname === '/api/agent-models' && request.method === 'POST') {
          try {
            sendJson({
              response,
              status: 201,
              body: await createAgentModel({
                root: modelRoot,
                input: await readBody({ request }),
              }),
            })
          } catch (error) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message:
                error instanceof Error ? error.message : 'Could not create the model.',
            })
          }
          return
        }
        if (url.pathname === '/api/agent-models/usage' && request.method === 'GET') {
          const modelId = url.searchParams.get('modelId') ?? ''
          sendJson({
            response,
            status: 200,
            body: await readProviderUsage({ root: modelRoot, modelId }),
          })
          return
        }
        if (url.pathname === '/api/agent-models/available' && request.method === 'GET') {
          sendJson({
            response,
            status: 200,
            body: await listAvailableProviderModels({ root: modelRoot }),
          })
          return
        }
        if (url.pathname === '/api/agent-models/import' && request.method === 'POST') {
          const parsed = z
            .object({
              providerName: z.string().trim().min(1).max(40),
              modelId: z.string().trim().min(1).max(100),
              label: z.string().trim().min(1).max(80),
              description: z.string().trim().max(200).optional(),
              efforts: z
                .array(z.string().trim().min(1).max(40))
                .min(1)
                .max(10)
                .optional(),
              defaultEffort: z.string().trim().min(1).max(40).optional(),
              makeDefault: z.boolean().optional(),
            })
            .strict()
            .safeParse(await readBody({ request }))
          if (!parsed.success)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Provide a provider and model to add.',
            })
          try {
            sendJson({
              response,
              status: 200,
              body: await importProviderModel({ root: modelRoot, ...parsed.data }),
            })
          } catch (error) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message:
                error instanceof Error
                  ? error.message
                  : 'Could not add the provider model.',
            })
          }
          return
        }
        if (url.pathname === '/api/agent-models/discover' && request.method === 'POST') {
          const parsed = z
            .object({
              provider: agentModelProviderSchema,
              runtime: agentModelRuntimeSchema,
              command: z.string().trim().max(500).optional(),
              auth: agentModelAuthSchema,
              apiKey: z.string().max(500).optional(),
              modelId: z.string().trim().max(64).optional(),
            })
            .strict()
            .safeParse(await readBody({ request }))
          if (!parsed.success)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Provide a provider, runtime, and authentication to load models.',
            })
          try {
            sendJson({
              response,
              status: 200,
              body: {
                models: await discoverProviderModels({
                  root: modelRoot,
                  ...parsed.data,
                }),
              },
            })
          } catch (error) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message:
                error instanceof Error
                  ? error.message
                  : 'Could not load provider models.',
            })
          }
          return
        }
        if (
          url.pathname === '/api/agent-models/sync-efforts' &&
          request.method === 'POST'
        ) {
          const parsed = z
            .object({
              models: z
                .array(
                  z
                    .object({
                      id: z.string().min(1).max(64),
                      efforts: z.array(z.string().trim().min(1).max(40)).min(1).max(10),
                      defaultEffort: z.string().trim().min(1).max(40).optional(),
                    })
                    .strict(),
                )
                .min(1)
                .max(100),
            })
            .strict()
            .safeParse(await readBody({ request }))
          if (!parsed.success)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Provide valid model effort metadata.',
            })
          try {
            sendJson({
              response,
              status: 200,
              body: await syncAgentModelEfforts({
                root: modelRoot,
                models: parsed.data.models,
              }),
            })
          } catch (error) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message:
                error instanceof Error
                  ? error.message
                  : 'Could not sync the model efforts.',
            })
          }
          return
        }
        if (
          url.pathname === '/api/agent-models/apply-default' &&
          request.method === 'POST'
        ) {
          const { types } = await listAgentTypes({ root: props.root })
          try {
            sendJson({
              response,
              status: 200,
              body: await applyDefaultModelEverywhere({
                root: modelRoot,
                // Custom types belong to one project, so Agent Center sets built-in ones.
                typeIds: types
                  .filter((type) => !type.archivedAt && (!globalScope || type.builtIn))
                  .map((type) => type.id),
              }),
            })
          } catch (error) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message:
                error instanceof Error
                  ? error.message
                  : 'Could not apply the project default.',
            })
          }
          return
        }
        if (
          url.pathname === '/api/agent-models/type-default' &&
          request.method === 'POST'
        ) {
          const parsed = z
            .object({
              typeId: z.string().trim().min(1).max(64),
              modelId: z.string().trim().min(1).max(64).optional(),
              effort: z.string().trim().min(1).max(40).optional(),
            })
            .strict()
            .safeParse(await readBody({ request }))
          if (!parsed.success)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Choose an agent type and a model for it.',
            })
          const { types } = await listAgentTypes({ root: props.root })
          if (!types.some((type) => type.id === parsed.data.typeId))
            throw new AgentCenterError({
              code: ERROR_CODES.selectionNotFound,
              message: 'That agent type no longer exists.',
            })
          try {
            sendJson({
              response,
              status: 200,
              body: await setAgentTypeDefault({
                root: modelRoot,
                typeId: parsed.data.typeId,
                ...(parsed.data.modelId ? { modelId: parsed.data.modelId } : {}),
                ...(parsed.data.effort ? { effort: parsed.data.effort } : {}),
              }),
            })
          } catch (error) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message:
                error instanceof Error
                  ? error.message
                  : 'Could not set the agent type default.',
            })
          }
          return
        }
        if (
          url.pathname === '/api/agent-models/type-default' &&
          request.method === 'DELETE'
        ) {
          const parsed = z
            .object({ typeId: z.string().trim().min(1).max(64) })
            .strict()
            .safeParse(await readBody({ request }))
          if (!parsed.success)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Choose an agent type.',
            })
          try {
            sendJson({
              response,
              status: 200,
              body: await clearAgentTypeDefault({
                root: modelRoot,
                typeId: parsed.data.typeId,
              }),
            })
          } catch (error) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message:
                error instanceof Error
                  ? error.message
                  : 'Could not clear the agent type default.',
            })
          }
          return
        }
        if (
          url.pathname === '/api/agent-models/commit-message-model' &&
          request.method === 'POST'
        ) {
          const parsed = z
            .object({ id: z.string().trim().min(1).max(64) })
            .strict()
            .safeParse(await readBody({ request }))
          if (!parsed.success)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Choose an enabled commit message model.',
            })
          try {
            sendJson({
              response,
              status: 200,
              body: await setCommitMessageModel({ root: modelRoot, id: parsed.data.id }),
            })
          } catch (error) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message:
                error instanceof Error
                  ? error.message
                  : 'Could not set the commit message model.',
            })
          }
          return
        }
        if (
          url.pathname === '/api/agent-models/commit-message-effort' &&
          request.method === 'POST'
        ) {
          const parsed = z
            .object({ effort: z.string().trim().min(1).max(40) })
            .strict()
            .safeParse(await readBody({ request }))
          if (!parsed.success)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Choose a supported commit message effort.',
            })
          try {
            sendJson({
              response,
              status: 200,
              body: await setCommitMessageEffort({
                root: modelRoot,
                effort: parsed.data.effort,
              }),
            })
          } catch (error) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message:
                error instanceof Error
                  ? error.message
                  : 'Could not set the commit message effort.',
            })
          }
          return
        }
        if (
          url.pathname === '/api/agent-models/planning-model' &&
          request.method === 'POST'
        ) {
          const parsed = z
            .object({ id: z.string().trim().min(1).max(64) })
            .strict()
            .safeParse(await readBody({ request }))
          if (!parsed.success)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Choose an enabled model for feature planning.',
            })
          try {
            sendJson({
              response,
              status: 200,
              body: await setPlanningModel({ root: modelRoot, id: parsed.data.id }),
            })
          } catch (error) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message:
                error instanceof Error
                  ? error.message
                  : 'Could not set the create feature model.',
            })
          }
          return
        }
        if (
          url.pathname === '/api/agent-models/planning-effort' &&
          request.method === 'POST'
        ) {
          const parsed = z
            .object({ effort: z.string().trim().min(1).max(40) })
            .strict()
            .safeParse(await readBody({ request }))
          if (!parsed.success)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Choose a supported create feature effort.',
            })
          try {
            sendJson({
              response,
              status: 200,
              body: await setPlanningEffort({
                root: modelRoot,
                effort: parsed.data.effort,
              }),
            })
          } catch (error) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message:
                error instanceof Error
                  ? error.message
                  : 'Could not set the create feature effort.',
            })
          }
          return
        }
        if (
          url.pathname === '/api/agent-models/default-effort' &&
          request.method === 'POST'
        ) {
          const parsed = z
            .object({ effort: z.string().trim().min(1).max(40) })
            .strict()
            .safeParse(await readBody({ request }))
          if (!parsed.success)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Choose a supported effort level.',
            })
          try {
            sendJson({
              response,
              status: 200,
              body: await setDefaultAgentEffort({
                root: modelRoot,
                effort: parsed.data.effort,
              }),
            })
          } catch (error) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message:
                error instanceof Error
                  ? error.message
                  : 'Could not set the default effort.',
            })
          }
          return
        }
        if (
          url.pathname === '/api/agent-models/provider-connection' &&
          request.method === 'POST'
        ) {
          const parsed = z
            .object({
              providerName: z.string().trim().min(1).max(40),
              runtime: agentModelRuntimeSchema,
              auth: agentModelAuthSchema,
              command: z.string().trim().min(1).max(500).nullable(),
              apiKey: z.string().max(500).optional(),
              clearApiKey: z.boolean().optional(),
            })
            .strict()
            .safeParse(await readBody({ request }))
          if (!parsed.success)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Invalid provider connection settings.',
            })
          sendJson({
            response,
            status: 200,
            body: await updateProviderConnection({ root: modelRoot, ...parsed.data }),
          })
          return
        }
        if (
          url.pathname === '/api/agent-models/provider-remove' &&
          request.method === 'POST'
        ) {
          const parsed = z
            .object({ providerName: z.string().trim().min(1).max(40) })
            .strict()
            .safeParse(await readBody({ request }))
          if (!parsed.success)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Choose a provider to remove.',
            })
          try {
            sendJson({
              response,
              status: 200,
              body: await deleteAgentProvider({
                root: modelRoot,
                providerName: parsed.data.providerName,
              }),
            })
          } catch (error) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message:
                error instanceof Error ? error.message : 'Could not remove the provider.',
            })
          }
          return
        }
        if (
          url.pathname === '/api/agent-models/provider-key' &&
          request.method === 'POST'
        ) {
          const parsed = z
            .object({
              providerName: z.string().trim().min(1).max(40),
              apiKey: z.string().trim().min(1).max(500),
            })
            .strict()
            .safeParse(await readBody({ request }))
          if (!parsed.success)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Enter an API key for this provider.',
            })
          try {
            sendJson({
              response,
              status: 200,
              body: await setProviderApiKey({ root: modelRoot, ...parsed.data }),
            })
          } catch (error) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message:
                error instanceof Error ? error.message : 'Could not save the API key.',
            })
          }
          return
        }
        const agentModelSettings = url.pathname.match(
          /^\/api\/agent-models\/([a-z0-9.-]+)(\/default|\/provider-default|\/effort)?$/,
        )
        if (
          agentModelSettings &&
          request.method === 'POST' &&
          agentModelSettings[2] === '/effort'
        ) {
          const parsed = z
            .object({ effort: z.string().trim().min(1).max(40) })
            .strict()
            .safeParse(await readBody({ request }))
          if (!parsed.success)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Choose a supported effort level.',
            })
          try {
            sendJson({
              response,
              status: 200,
              body: await setAgentModelDefaultEffort({
                root: modelRoot,
                id: agentModelSettings[1],
                effort: parsed.data.effort,
              }),
            })
          } catch (error) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message:
                error instanceof Error
                  ? error.message
                  : 'Could not set the model default effort.',
            })
          }
          return
        }
        if (
          agentModelSettings &&
          request.method === 'POST' &&
          agentModelSettings[2] === '/provider-default'
        ) {
          try {
            sendJson({
              response,
              status: 200,
              body: await setProviderDefaultAgentModel({
                root: modelRoot,
                id: agentModelSettings[1],
              }),
            })
          } catch (error) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message:
                error instanceof Error
                  ? error.message
                  : 'Could not set the provider default model.',
            })
          }
          return
        }
        if (
          agentModelSettings &&
          request.method === 'POST' &&
          agentModelSettings[2] === '/default'
        ) {
          try {
            sendJson({
              response,
              status: 200,
              body: await setDefaultAgentModel({
                root: modelRoot,
                id: agentModelSettings[1],
              }),
            })
          } catch (error) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message:
                error instanceof Error
                  ? error.message
                  : 'Could not set the default model.',
            })
          }
          return
        }
        if (agentModelSettings && request.method === 'POST') {
          try {
            sendJson({
              response,
              status: 200,
              body: await updateAgentModel({
                root: modelRoot,
                id: agentModelSettings[1],
                input: await readBody({ request }),
              }),
            })
          } catch (error) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message:
                error instanceof Error ? error.message : 'Could not update the model.',
            })
          }
          return
        }
        if (agentModelSettings && request.method === 'DELETE') {
          try {
            sendJson({
              response,
              status: 200,
              body: await deleteAgentModel({
                root: modelRoot,
                id: agentModelSettings[1],
              }),
            })
          } catch (error) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message:
                error instanceof Error ? error.message : 'Could not delete the model.',
            })
          }
          return
        }
        const agentTypeArchive = url.pathname.match(
          /^\/api\/agent-types\/([a-z0-9-]+)\/archive$/,
        )
        if (agentTypeArchive && request.method === 'POST') {
          const parsed = archiveAgentTypeBodySchema.safeParse(await readBody({ request }))
          if (!parsed.success)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Provide whether to archive the agent type.',
            })
          sendJson({
            response,
            status: 200,
            body: await setAgentTypeArchived({
              root: props.root,
              layer: typeLayer,
              id: agentTypeArchive[1],
              archived: parsed.data.archived,
            }),
          })
          return
        }
        const agentTypeRoute = url.pathname.match(/^\/api\/agent-types\/([a-z0-9-]+)$/)
        if (agentTypeRoute && request.method === 'GET') {
          const described = await describeAgentType({
            root: props.root,
            layer: typeLayer,
            id: agentTypeRoute[1],
          })
          const { startDefaults } = await listAgentTypeStartDefaults({
            root: modelRoot,
            types: [described.type],
          })
          sendJson({
            response,
            status: 200,
            body: {
              ...described,
              startDefault: startDefaults[described.type.id],
              // Feature agents run the generated feature briefing instead.
              instructions:
                described.type.id === FEATURE_AGENT_TYPE_ID
                  ? undefined
                  : await conversationInstructions({
                      root: props.root,
                      typeId: described.type.id,
                      typeName: described.type.name,
                      systemPrompt: described.type.systemPrompt,
                    }),
            },
          })
          return
        }
        if (agentTypeRoute && request.method === 'PATCH') {
          sendJson({
            response,
            status: 200,
            body: await updateAgentType({
              root: props.root,
              layer: typeLayer,
              id: agentTypeRoute[1],
              input: await readBody({ request }),
            }),
          })
          return
        }
        if (agentTypeRoute && request.method === 'DELETE') {
          sendJson({
            response,
            status: 200,
            body: await deleteAgentType({
              root: props.root,
              layer: typeLayer,
              id: agentTypeRoute[1],
            }),
          })
          return
        }
        if (url.pathname === '/api/agent-types' && request.method === 'GET') {
          const includeArchived = ['1', 'true'].includes(
            url.searchParams.get('includeArchived') ?? '',
          )
          const listed = await listAgentTypes({
            root: props.root,
            layer: typeLayer,
            includeArchived,
          })
          const { startDefaults } = await listAgentTypeStartDefaults({
            root: modelRoot,
            types: listed.types,
          })
          sendJson({ response, status: 200, body: { ...listed, startDefaults } })
          return
        }
        if (url.pathname === '/api/agent-types' && request.method === 'POST') {
          sendJson({
            response,
            status: 201,
            body: await createAgentType({
              root: props.root,
              layer: typeLayer,
              input: await readBody({ request }),
            }),
          })
          return
        }
        const conversationAttachment = url.pathname.match(
          /^\/api\/agent-conversations\/([A-Za-z0-9-]+)\/attachments\/([a-f0-9-]+)$/,
        )
        if (conversationAttachment && request.method === 'GET') {
          const conversation = await getAgentConversation({
            root: props.root,
            id: conversationAttachment[1],
          })
          const attachment = conversation.messages
            .flatMap((message) => message.attachments ?? [])
            .find((file) => file.id === conversationAttachment[2])
          if (!attachment)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Attachment not found.',
            })
          const path = join(
            props.root,
            '.agent-center',
            'conversation-attachments',
            conversation.id,
            attachment.id,
          )
          const info = await stat(path).catch(() => null)
          if (!info?.isFile())
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Attachment not found.',
            })
          const imageTypes: Record<string, string> = {
            '.png': 'image/png',
            '.jpg': 'image/jpeg',
            '.jpeg': 'image/jpeg',
            '.gif': 'image/gif',
            '.webp': 'image/webp',
            '.svg': 'image/svg+xml',
            '.avif': 'image/avif',
            '.bmp': 'image/bmp',
          }
          const imageType =
            url.searchParams.get('preview') === '1'
              ? imageTypes[extname(attachment.name).toLowerCase()]
              : undefined
          response.writeHead(200, {
            'Content-Type': imageType ?? 'application/octet-stream',
            'Content-Disposition': `${imageType ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(attachment.name)}`,
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
            'Content-Security-Policy': "sandbox; default-src 'none'",
          })
          createReadStream(path).pipe(response)
          return
        }
        const agentConversationTitle = url.pathname.match(
          /^\/api\/agent-conversations\/([A-Za-z0-9-]+)\/title$/,
        )
        if (agentConversationTitle && request.method === 'POST') {
          const parsed = z
            .object({ title: agentConversationTitleSchema })
            .strict()
            .safeParse(await readBody({ request }))
          if (!parsed.success)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Enter a conversation name of up to 120 characters.',
            })
          sendJson({
            response,
            status: 200,
            body: await conversationRunner.rename({
              conversationId: agentConversationTitle[1],
              title: parsed.data.title,
            }),
          })
          return
        }
        const agentConversationInbox = url.pathname.match(
          /^\/api\/agent-conversations\/([A-Za-z0-9-]+)\/inbox$/,
        )
        if (agentConversationInbox && request.method === 'POST') {
          const parsed = z
            .object({
              action: z.enum(['read', 'unread', 'pin', 'unpin', 'archive', 'unarchive']),
            })
            .strict()
            .safeParse(await readBody({ request }))
          if (!parsed.success)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Choose a supported conversation action.',
            })
          sendJson({
            response,
            status: 200,
            body: await conversationRunner.inbox({
              conversationId: agentConversationInbox[1],
              action: parsed.data.action,
            }),
          })
          return
        }
        const generalQuestion = url.pathname.match(
          /^\/api\/agent-conversations\/([A-Za-z0-9-]+)\/questions\/([A-Za-z0-9-]+)$/,
        )
        if (generalQuestion && request.method === 'POST') {
          const parsed = z
            .object({
              answers: z
                .array(
                  z.object({
                    id: z.string().min(1),
                    selected: z.array(z.string()),
                    custom: z.string().optional(),
                  }),
                )
                .optional(),
              cancelled: z.boolean().optional(),
            })
            .strict()
            .safeParse(await readBody({ request }))
          if (!parsed.success || (!parsed.data.answers && !parsed.data.cancelled))
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Answer the question or skip it.',
            })
          await conversationRunner.answerQuestion({
            conversationId: generalQuestion[1],
            questionId: generalQuestion[2],
            answer: parsed.data.cancelled
              ? { cancelled: true }
              : { answers: parsed.data.answers },
          })
          sendJson({ response, status: 200, body: { ok: true } })
          return
        }
        const generalApproval = url.pathname.match(
          /^\/api\/agent-conversations\/([A-Za-z0-9-]+)\/approvals\/([^/]+)$/,
        )
        if (generalApproval && request.method === 'POST') {
          const parsed = z
            .object({ decision: z.enum(['accept', 'acceptForSession', 'decline']) })
            .strict()
            .safeParse(await readBody({ request }))
          if (!parsed.success)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Choose allow, always allow, or deny.',
            })
          await conversationRunner.respondToApproval({
            conversationId: generalApproval[1],
            approvalId: decodeURIComponent(generalApproval[2]),
            decision: parsed.data.decision,
          })
          sendJson({ response, status: 200, body: { ok: true } })
          return
        }
        const agentConversationStop = url.pathname.match(
          /^\/api\/agent-conversations\/([A-Za-z0-9-]+)\/stop$/,
        )
        if (agentConversationStop && request.method === 'POST') {
          sendJson({
            response,
            status: 200,
            body: await conversationRunner.stop({
              conversationId: agentConversationStop[1],
            }),
          })
          return
        }
        const agentConversationMessages = url.pathname.match(
          /^\/api\/agent-conversations\/([A-Za-z0-9-]+)\/messages$/,
        )
        if (agentConversationMessages && request.method === 'POST') {
          const parsed = agentConversationMessageBodySchema.safeParse(
            await readBody({ request, maxBytes: 6_100_000 }),
          )
          if (!parsed.success)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Write a message before sending.',
            })
          sendJson({
            response,
            status: 200,
            body: await conversationRunner.send({
              conversationId: agentConversationMessages[1],
              message: parsed.data.message,
              attachments: parsed.data.attachments,
            }),
          })
          return
        }
        const agentConversationSetupMessages = url.pathname.match(
          /^\/api\/agent-conversations\/([A-Za-z0-9-]+)\/setup-messages$/,
        )
        if (agentConversationSetupMessages && request.method === 'POST') {
          const parsed = z
            .object({
              messages: z
                .array(
                  z.union([
                    z.string().trim().min(1).max(4_000),
                    z
                      .object({
                        text: z.string().trim().min(1).max(4_000),
                        ctas: z.array(agentConversationCtaSchema).max(4).optional(),
                      })
                      .strict(),
                  ]),
                )
                .min(1)
                .max(20),
            })
            .strict()
            .safeParse(await readBody({ request }))
          if (!parsed.success)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Provide the setup messages to record.',
            })
          const conversation = await getAgentConversation({
            root: props.root,
            id: agentConversationSetupMessages[1],
          })
          const setupConversation =
            conversation.title === 'Project setup' &&
            (conversation.typeId === SETUP_ASSISTANT_AGENT_TYPE_ID ||
              conversation.typeId === 'task')
          if (!setupConversation)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Setup messages belong to the Project setup conversation.',
            })
          const existingByText = new Map(
            conversation.messages.map((message) => [message.text, message]),
          )
          const added: {
            text: string
            ctas?: z.infer<typeof agentConversationCtaSchema>[]
          }[] = []
          for (const message of parsed.data.messages) {
            const incoming = typeof message === 'string' ? { text: message } : message
            const existing = existingByText.get(incoming.text)
            if (!existing) {
              added.push(incoming)
              continue
            }
            // Older conversations already contain the text; keep its message
            // but add the actions the newer setup flow gives it.
            if (
              incoming.ctas?.length &&
              JSON.stringify(existing.ctas ?? []) !== JSON.stringify(incoming.ctas)
            )
              await updateAgentConversationMessageCtas({
                root: props.root,
                id: conversation.id,
                messageId: existing.id,
                ctas: incoming.ctas,
              })
          }
          if (added.length > 0) {
            await appendAgentConversationMessages({
              root: props.root,
              id: conversation.id,
              messages: added.map((message) => ({
                role: 'agent',
                text: message.text,
                ...(message.ctas?.length ? { ctas: message.ctas } : {}),
              })),
            })
            await updateAgentConversationInbox({
              root: props.root,
              id: conversation.id,
              action: 'read',
            })
          }
          sendJson({
            response,
            status: 200,
            body: {
              conversation: await getAgentConversation({
                root: props.root,
                id: conversation.id,
              }),
            },
          })
          return
        }
        const agentConversationModel = url.pathname.match(
          /^\/api\/agent-conversations\/([A-Za-z0-9-]+)\/model$/,
        )
        if (agentConversationModel && request.method === 'POST') {
          const parsed = updateAgentConversationModelBodySchema.safeParse(
            await readBody({ request }),
          )
          if (!parsed.success)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Choose a model or effort to change.',
            })
          const conversation = await getAgentConversation({
            root: props.root,
            id: agentConversationModel[1],
          })
          const model = await resolveEnabledAgentModel({
            root: props.root,
            modelId: parsed.data.modelId ?? conversation.modelId,
          })
          const effort = parsed.data.effort ?? conversation.effort
          assertSupportedEffort({ model, effort })
          const readiness = agentModelRuntimeError({ model })
          if (readiness)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: readiness,
            })
          const updated = await updateAgentConversation({
            root: props.root,
            id: conversation.id,
            input: { modelId: model.id, effort },
          })
          sendJson({ response, status: 200, body: { conversation: updated } })
          return
        }
        const previewRoute = url.pathname.match(
          /^\/api\/previews\/(conversation|feature)\/([A-Za-z0-9-]+)(?:\/([A-Za-z0-9-]+))?$/,
        )
        if (previewRoute && request.method === 'GET') {
          const [, kind, first, second] = previewRoute
          sendJson({
            response,
            status: 200,
            body: await previews.status({ key: `${kind}:${first}:${second ?? ''}` }),
          })
          return
        }
        if (previewRoute && request.method === 'POST') {
          const [, kind, first, second] = previewRoute
          let workspace = props.root
          let label = 'Agent'
          if (kind === 'conversation' && !second) {
            const conversation = await getAgentConversation({
              root: props.root,
              id: first,
            })
            label = conversation.title ?? conversation.typeName
            if (conversation.agentWorktree !== false)
              workspace = (
                await ensureAgentWorktree({
                  root: props.root,
                  featureId: 'conversations',
                  agentId: first,
                })
              ).path
          } else if (kind === 'feature' && second) {
            const bundle = await loadFeatureBundle({ root: props.root, featureId: first })
            const agent = readFeatureAgents({ state: bundle.state }).agents.find(
              (candidate) => candidate.id === second,
            )
            if (!agent) throw new Error('Agent not found.')
            label = agent.name
            workspace = (
              await resolveAgentRuntimeRoot({ root: props.root, featureId: first, agent })
            ).root
          } else throw new Error('Invalid preview identity.')
          const preview = await previews.start({
            key: `${kind}:${first}:${second ?? ''}`,
            root: workspace,
            projectRoot: props.root,
            label,
          })
          sendJson({
            response,
            status: 200,
            body: { port: preview.port, error: preview.error ?? null },
          })
          return
        }
        const agentConversationRoute = url.pathname.match(
          /^\/api\/agent-conversations\/([A-Za-z0-9-]+)$/,
        )
        if (agentConversationRoute && request.method === 'GET') {
          sendJson({
            response,
            status: 200,
            body: await conversationRunner.inspect({
              conversationId: agentConversationRoute[1],
            }),
          })
          return
        }
        if (agentConversationRoute && request.method === 'DELETE') {
          const removed = await conversationRunner.remove({
            conversationId: agentConversationRoute[1],
          })
          previews.stop({ key: `conversation:${agentConversationRoute[1]}:` })
          sendJson({ response, status: 200, body: removed })
          return
        }
        if (url.pathname === '/api/agent-conversations' && request.method === 'GET') {
          sendJson({
            response,
            status: 200,
            body: await listAgentConversations({ root: props.root }),
          })
          return
        }
        if (url.pathname === '/api/agent-conversations' && request.method === 'POST') {
          const parsed = createAgentConversationBodySchema.safeParse(
            await readBody({ request }),
          )
          if (!parsed.success)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Choose an active agent type to start a conversation.',
            })
          const type = await getAgentType({ root: props.root, id: parsed.data.typeId })
          if (!isStartableAgentType({ type }))
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message:
                'The Agent Center type only starts conversations from a feature. Choose a custom type to start a general conversation.',
            })
          if (type.archivedAt)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message:
                'This agent type is archived. Choose an active type for a new conversation.',
            })
          const typeDefault = await resolveAgentTypeModelDefault({
            root: props.root,
            typeId: type.id,
            builtIn: Boolean(type.builtIn),
            typeModelId: type.defaultModelId,
            typeEffort: type.defaultEffort,
          })
          const model = await resolveEnabledAgentModel({
            root: props.root,
            modelId: parsed.data.modelId ?? typeDefault.modelId,
          })
          const effort = parsed.data.effort ?? typeDefault.effort
          assertSupportedEffort({ model, effort })
          const workspace = await workspaces.resolve(requestedWorkspace)
          const conversation = await createAgentConversation({
            root: props.root,
            input: {
              ...parsed.data,
              modelId: model.id,
              effort,
              workspaceId: workspace.id,
              ...(workspace.branch ? { workspaceBranch: workspace.branch } : {}),
            },
          })
          sendJson({ response, status: 201, body: { conversation } })
          return
        }
        if (url.pathname === '/api/agents/search' && request.method === 'POST') {
          const parsed = z
            .object({
              query: z.string().trim().min(2).max(200),
              featureId: z.string().trim().min(1).max(120).optional(),
            })
            .strict()
            .safeParse(await readBody({ request }))
          if (!parsed.success)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Enter at least two characters to search.',
            })
          const searchQuery = parsed.data.query
          const results: {
            featureId: string
            featureTitle: string
            agentId: string
            agentName: string
            excerpt: string
            matchedAt: string
          }[] = []
          const listing = await listFeatures({ root: props.root })
          for (const summary of listing.features) {
            if (parsed.data.featureId && summary.id !== parsed.data.featureId) continue
            const bundle = await loadFeatureBundle({
              root: props.root,
              featureId: summary.id,
            })
            const agents = readFeatureAgents({ state: bundle.state })
            for (const agent of agents.agents) {
              try {
                const messages = await runner.readAgentHistory({
                  featureId: summary.id,
                  agentId: agent.id,
                })
                let best: { excerpt: string; matchedAt: string } | null = null
                for (const message of messages) {
                  const index = searchMatchIndex(message.text, searchQuery)
                  if (index < 0) continue
                  const start = Math.max(0, index - 60)
                  const end = Math.min(
                    message.text.length,
                    index + searchQuery.length + 80,
                  )
                  const excerpt = message.text
                    .slice(start, end)
                    .replace(/\s+/g, ' ')
                    .trim()
                  if (!best || message.createdAt > best.matchedAt)
                    best = { excerpt, matchedAt: message.createdAt }
                }
                if (best)
                  results.push({
                    featureId: summary.id,
                    featureTitle: summary.title,
                    agentId: agent.id,
                    agentName: agent.name,
                    excerpt: best.excerpt,
                    matchedAt: best.matchedAt,
                  })
              } catch {
                /* An agent that is responding or has no readable history is skipped. */
              }
            }
          }
          results.sort((left, right) => right.matchedAt.localeCompare(left.matchedAt))
          // General conversations share the same search field, so their messages
          // are searched in the same request when no feature narrows the scope.
          const conversationResults: {
            conversationId: string
            excerpt: string
            matchedAt: string
          }[] = []
          if (!parsed.data.featureId) {
            const { conversations } = await listAgentConversations({ root: props.root })
            for (const conversation of conversations) {
              let best: { excerpt: string; matchedAt: string } | null = null
              for (const message of conversation.messages) {
                const index = searchMatchIndex(message.text, searchQuery)
                if (index < 0) continue
                const start = Math.max(0, index - 60)
                const end = Math.min(message.text.length, index + searchQuery.length + 80)
                const excerpt = message.text.slice(start, end).replace(/\s+/g, ' ').trim()
                if (!best || message.createdAt > best.matchedAt)
                  best = { excerpt, matchedAt: message.createdAt }
              }
              if (best)
                conversationResults.push({
                  conversationId: conversation.id,
                  excerpt: best.excerpt,
                  matchedAt: best.matchedAt,
                })
            }
            conversationResults.sort((left, right) =>
              right.matchedAt.localeCompare(left.matchedAt),
            )
          }
          sendJson({
            response,
            status: 200,
            body: {
              results: results.slice(0, 40),
              conversationResults: conversationResults.slice(0, 40),
            },
          })
          return
        }
        if (
          (url.pathname === '/api/agents' || url.pathname === '/api/agents/sidebar') &&
          request.method === 'GET'
        ) {
          const sidebar = url.pathname.endsWith('/sidebar')
          const [{ entries }, { summaries, errors: conversationErrors }] =
            await Promise.all([
              listFeatureEntries({ root: props.root }),
              conversationSummaries.list(),
            ])
          const bundles = entries.map(({ summary, bundle }) => ({
            feature: summary,
            bundle,
          }))
          const runs = sidebar
            ? undefined
            : (
                await Promise.all(
                  bundles.map(async ({ feature, bundle }) =>
                    Promise.all(
                      (bundle.state.agentRuns ?? []).map(async (run) => ({
                        // Only a transient run can change; reconciling settled history is pure cost on every poll.
                        ...(['starting', 'running'].includes(run.status)
                          ? await runner.reconcile({ featureId: feature.id, run })
                          : run),
                        featureId: feature.id,
                        featureTitle: feature.title,
                        taskTitle:
                          bundle.feature.tasks.find((task) => task.id === run.taskId)
                            ?.title ?? run.taskId,
                      })),
                    ),
                  ),
                )
              )
                .flat()
                .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
          const features = await Promise.all(
            bundles.map(async ({ feature, bundle }) => {
              const featureGoal =
                bundle.feature.discovery.desiredOutcome?.trim() ||
                bundle.feature.description?.trim()
              const agents = readFeatureAgents({
                state: bundle.state,
                legacyGoal: featureGoal
                  ? { name: bundle.feature.title, goal: featureGoal }
                  : undefined,
              })
              const active =
                agents.agents.find((agent) => agent.id === agents.activeAgentId) ??
                agents.agents[0]
              const latestTimestamp = (
                ...values: (string | undefined)[]
              ): string | undefined =>
                values
                  .filter((value): value is string => Boolean(value))
                  .sort()
                  .at(-1)
              const inboxAgents = await Promise.all(
                agents.agents.map(async (agent) => {
                  const latestRun = [...(bundle.state.agentRuns ?? [])]
                    .filter((run) => run.agentId === agent.id)
                    .sort((left, right) =>
                      right.startedAt.localeCompare(left.startedAt),
                    )[0]
                  const running = Boolean(
                    latestRun && ['starting', 'running'].includes(latestRun.status),
                  )
                  // Idle rows never need to start the runtime supervisor. Active
                  // rows still reconcile so a disconnected turn can settle.
                  const busy =
                    sidebar && !running && !agent.workingSince
                      ? false
                      : (await runner.featureAgentBusy({
                          featureId: feature.id,
                          agentId: agent.id,
                        })) || running
                  const lastAgentMessage = [...(agent.messages ?? [])]
                    .reverse()
                    .find((message) => message.role !== 'user')
                  const lastAgentActivityAt = latestTimestamp(
                    agent.lastAgentActivityAt,
                    latestRun?.finishedAt,
                    lastAgentMessage?.createdAt,
                  )
                  const lastActivityAt =
                    latestTimestamp(
                      agent.lastActivityAt,
                      agent.messages?.at(-1)?.createdAt,
                      latestRun?.startedAt,
                      latestRun?.finishedAt,
                    ) ??
                    agent.startedAt ??
                    agent.createdAt
                  const failed =
                    Boolean(agent.lastError) ||
                    (latestRun?.status === 'failed' &&
                      (!agent.lastAgentActivityAt ||
                        (latestRun.finishedAt ?? latestRun.startedAt) >=
                          agent.lastAgentActivityAt))
                  const unread = Boolean(
                    lastAgentActivityAt &&
                    (!agent.lastReadAt || lastAgentActivityAt > agent.lastReadAt),
                  )
                  return {
                    id: agent.id,
                    name: agent.name,
                    goal: agent.goal,
                    reasoningEffort: agent.reasoningEffort,
                    modelId: agent.modelId,
                    startedAt: agent.startedAt,
                    threadId: agent.threadId,
                    createdAt: agent.createdAt,
                    messageCount: agent.messages?.length ?? 0,
                    lastActivityAt,
                    lastAgentActivityAt,
                    lastReadAt: agent.lastReadAt,
                    pinnedAt: agent.pinnedAt,
                    archivedAt: agent.archivedAt,
                    workingSince: busy
                      ? (agent.workingSince ?? latestRun?.startedAt ?? lastActivityAt)
                      : undefined,
                    worktreeBranch: agent.worktreeBranch,
                    lastError: agent.lastError ?? latestRun?.error,
                    status: busy
                      ? 'working'
                      : failed
                        ? 'failed'
                        : lastAgentActivityAt
                          ? 'finished'
                          : 'idle',
                    unread,
                    busy,
                    active: agent.id === agents.activeAgentId,
                  }
                }),
              )
              return {
                id: feature.id,
                title: feature.title,
                description: feature.description,
                status: feature.status,
                tags: feature.tags,
                taskProgress: {
                  total: feature.taskProgress.total,
                  verified: feature.taskProgress.verified,
                },
                blockerCount: feature.blockerCount,
                pinnedAt: bundle.state.pinnedAt,
                agentCount: inboxAgents.filter(
                  (candidate) =>
                    !(
                      candidate.id === 'agent-1' &&
                      (candidate.messageCount ?? 0) === 0 &&
                      !candidate.lastAgentActivityAt
                    ),
                ).length,
                activeAgentName: active?.name ?? null,
                activeAgentId: agents.activeAgentId,
                agents: inboxAgents,
                updatedAt: bundle.state.updatedAt,
              }
            }),
          )
          let agentTypes: AgentType[] = []
          let typesError: string | null = null
          try {
            agentTypes = (
              await listAgentTypes({ root: props.root, includeArchived: true })
            ).types
          } catch (error) {
            // A corrupt types file must not take down the sidebar. Conversations
            // still group by their own prompt snapshot, and the error is surfaced.
            typesError = isAgentCenterError(error)
              ? error.message
              : error instanceof Error
                ? error.message
                : 'Agent types are unavailable.'
          }
          const agentConversations = {
            groups: groupAgentConversationSummaries({ types: agentTypes, summaries }),
            conversationErrors,
            typesError,
          }
          sendJson({
            response,
            status: 200,
            body: { runs, features, agentConversations },
          })
          return
        }
        if (url.pathname === '/api/notifications' && request.method === 'GET') {
          const scope = parseNotificationScope({
            kind: url.searchParams.get('scope'),
            featureId: url.searchParams.get('featureId'),
            agentId: url.searchParams.get('agentId'),
          })
          sendJson({
            response,
            status: 200,
            body: await listNotifications({
              root: props.root,
              scope,
              includeArchived: url.searchParams.get('includeArchived') === '1',
            }),
          })
          return
        }
        if (url.pathname === '/api/notifications/sync' && request.method === 'POST') {
          const parsed = notificationSyncBodySchema.safeParse(await readBody({ request }))
          if (!parsed.success)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Provide a valid notification scope.',
            })
          await syncAgentActivityNotifications({ root: props.root })
          await syncMergeReviews({ root: props.root })
          sendJson({
            response,
            status: 200,
            body: await listNotifications({
              root: props.root,
              scope: parsed.data.scope ?? { kind: 'global' },
              includeArchived: parsed.data.includeArchived,
            }),
          })
          return
        }
        if (url.pathname === '/api/notifications/archive' && request.method === 'POST') {
          const parsed = notificationArchiveBodySchema.safeParse(
            await readBody({ request }),
          )
          if (!parsed.success)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Choose which notifications to archive within this scope.',
            })
          sendJson({
            response,
            status: 200,
            body: await setNotificationsArchived({
              root: props.root,
              scope: parsed.data.scope,
              ...(parsed.data.ids ? { ids: parsed.data.ids } : {}),
              archived: parsed.data.action === 'archive',
              includeArchived: parsed.data.includeArchived,
            }),
          })
          return
        }
        const mergeReviewList = url.pathname.match(
          /^\/api\/features\/([a-z0-9-]+)\/merge-reviews$/,
        )
        if (mergeReviewList && request.method === 'GET') {
          sendJson({
            response,
            status: 200,
            body: {
              reviews: await listMergeReviews({
                root: props.root,
                featureId: mergeReviewList[1],
              }),
            },
          })
          return
        }
        const mergeReviewAction = url.pathname.match(
          /^\/api\/features\/([a-z0-9-]+)\/merge-reviews\/([A-Za-z0-9-]+)\/(approve|merge)$/,
        )
        if (mergeReviewAction && request.method === 'POST') {
          const parsed = mergeReviewActionBodySchema.safeParse(
            await readBody({ request }),
          )
          if (!parsed.success)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Identify who is approving the merge.',
            })
          const [, featureId, reviewId, action] = mergeReviewAction
          const input = {
            root: props.root,
            featureId,
            reviewId,
            approvedBy: parsed.data.approvedBy,
            ...(parsed.data.expectedPlanVersion
              ? { expectedPlanVersion: parsed.data.expectedPlanVersion }
              : {}),
            ...(parsed.data.expectedRevisionKey
              ? { expectedRevisionKey: parsed.data.expectedRevisionKey }
              : {}),
          }
          sendJson({
            response,
            status: 200,
            body:
              action === 'approve'
                ? await approveMergeReview(input)
                : await mergeApprovedReview(input),
          })
          return
        }
        const startImplementationMatch = url.pathname.match(
          /^\/api\/features\/([a-z0-9-]+)\/start-implementation$/,
        )
        if (startImplementationMatch && request.method === 'POST') {
          const featureId = startImplementationMatch[1]
          const rawBody = await readBody({ request })
          const parsed = z
            .object({
              modelId: z.string().trim().min(1).max(80).optional(),
              effort: z.string().trim().min(1).max(40).optional(),
            })
            .strict()
            .safeParse(rawBody ?? {})
          if (!parsed.success) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Choose a valid model or effort for the implementation agent.',
            })
          }
          const { detail } = await loadFeatureDetail({
            root: props.root,
            featureId,
            includeRepository: false,
          })
          if (detail.summary.status !== 'ready') {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidTransition,
              message:
                'Implementation can start only when the feature is ready and its plan is approved.',
            })
          }
          if (detail.feature.tasks.length === 0) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidTransition,
              message: 'This feature has no tasks to implement.',
            })
          }
          if (parsed.data.modelId) {
            const model = await resolveAgentModelConfig({
              root: props.root,
              id: parsed.data.modelId,
            }).catch(() => undefined)
            if (!model || model.id !== parsed.data.modelId) {
              throw new AgentCenterError({
                code: ERROR_CODES.invalidArguments,
                message: 'Choose an enabled model from Agent Center settings.',
              })
            }
          }
          const agents = await createFeatureAgent({
            root: props.root,
            featureId,
            requireNoExistingAgent: true,
            input: {
              name: 'Implementer',
              goal: `Implement the approved feature "${detail.feature.title}".`.slice(
                0,
                500,
              ),
              ...(parsed.data.modelId ? { modelId: parsed.data.modelId } : {}),
              ...(parsed.data.effort ? { effort: parsed.data.effort } : {}),
            },
          })
          const agentId = agents.activeAgentId
          const message = [
            `Implement the approved feature "${detail.feature.title}" (${featureId}).`,
            '',
            'Follow `.agents/skills/feature-implementation/SKILL.md`. Start with `"$AC_CLI" task ready ' +
              featureId +
              ' --json`, claim the first ready task, implement it, complete it, and continue through the plan until every task is verified or a real blocker remains.',
            'Do not approve plans, rubrics, or decisions. Report progress, files changed, tests run, and blockers in this conversation.',
          ].join('\n')
          try {
            await runner.sendFeature({ featureId, agentId, message })
            sendJson({ response, status: 200, body: { agentId, started: true } })
          } catch (error) {
            sendJson({
              response,
              status: 200,
              body: {
                agentId,
                started: false,
                error:
                  error instanceof Error
                    ? error.message
                    : 'The implementation agent did not start.',
              },
            })
          }
          return
        }

        const agentLaunch = url.pathname.match(
          /^\/api\/features\/([a-z0-9-]+)\/tasks\/(T-\d{2,})\/launch$/,
        )
        if (agentLaunch && request.method === 'POST') {
          const result = await runner.launch({
            featureId: agentLaunch[1],
            taskId: agentLaunch[2],
          })
          sendJson({ response, status: 201, body: result })
          return
        }
        const featureAgentList = url.pathname.match(
          /^\/api\/features\/([a-z0-9-]+)\/chat-agents$/,
        )
        if (featureAgentList && request.method === 'GET') {
          sendJson({
            response,
            status: 200,
            body: await listFeatureAgents({
              root: props.root,
              featureId: featureAgentList[1],
            }),
          })
          return
        }
        if (featureAgentList && request.method === 'POST') {
          const parsed = z
            .object({
              name: z.string().trim().min(1).max(80).optional(),
              goal: z.string().trim().min(1).max(500).optional(),
              modelId: z.string().min(1).max(80).optional(),
            })
            .strict()
            .safeParse(await readBody({ request }))
          if (!parsed.success)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Provide a valid agent name or model.',
            })
          if (parsed.data.modelId) {
            const model = await resolveAgentModelConfig({
              root: props.root,
              id: parsed.data.modelId,
            }).catch(() => undefined)
            if (!model || model.id !== parsed.data.modelId)
              throw new AgentCenterError({
                code: ERROR_CODES.invalidArguments,
                message: 'Choose an enabled model from Agent Center settings.',
              })
          }
          try {
            sendJson({
              response,
              status: 201,
              body: await createFeatureAgent({
                root: props.root,
                featureId: featureAgentList[1],
                input: parsed.data,
              }),
            })
          } catch (error) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message:
                error instanceof Error ? error.message : 'Could not create the agent.',
            })
          }
          return
        }
        const questionRoute = url.pathname.match(
          /^\/api\/features\/([a-z0-9-]+)\/chat-agents\/(agent-[a-z0-9-]+)\/questions\/([^/]+)$/,
        )
        if (questionRoute && request.method === 'POST') {
          const [, questionFeatureId, questionAgentId, questionId] = questionRoute
          const parsed = z
            .object({
              answers: z
                .array(
                  z.object({
                    id: z.string().min(1),
                    selected: z.array(z.string()),
                    custom: z.string().optional(),
                  }),
                )
                .optional(),
              cancelled: z.boolean().optional(),
            })
            .strict()
            .safeParse(await readBody({ request }))
          if (!parsed.success || (!parsed.data.answers && !parsed.data.cancelled))
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Answer the question or skip it.',
            })
          try {
            await runner.answerQuestion({
              featureId: questionFeatureId,
              agentId: questionAgentId,
              questionId: decodeURIComponent(questionId),
              answer: parsed.data.cancelled
                ? { cancelled: true }
                : { answers: parsed.data.answers },
            })
          } catch (error) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message:
                error instanceof Error ? error.message : 'Could not answer the question.',
            })
          }
          sendJson({
            response,
            status: 200,
            body: await runner.inspectFeature({
              featureId: questionFeatureId,
              agentId: questionAgentId,
            }),
          })
          return
        }
        const approvalRoute = url.pathname.match(
          /^\/api\/features\/([a-z0-9-]+)\/chat-agents\/(agent-[a-z0-9-]+)\/approvals\/([^/]+)$/,
        )
        if (approvalRoute && request.method === 'POST') {
          const [, approvalFeatureId, approvalAgentId, approvalId] = approvalRoute
          const parsed = z
            .object({ decision: z.enum(['accept', 'acceptForSession', 'decline']) })
            .strict()
            .safeParse(await readBody({ request }))
          if (!parsed.success)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Choose allow, always allow, or deny.',
            })
          try {
            await runner.respondToApproval({
              featureId: approvalFeatureId,
              agentId: approvalAgentId,
              approvalId: decodeURIComponent(approvalId),
              decision: parsed.data.decision,
            })
          } catch (error) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message:
                error instanceof Error ? error.message : 'Could not answer the approval.',
            })
          }
          sendJson({
            response,
            status: 200,
            body: await runner.inspectFeature({
              featureId: approvalFeatureId,
              agentId: approvalAgentId,
            }),
          })
          return
        }
        const featureAgentRoute = url.pathname.match(
          /^\/api\/features\/([a-z0-9-]+)\/chat-agents\/(agent-[a-z0-9-]+)(\/conversation|\/messages|\/model|\/active|\/inbox|\/effort)?$/,
        )
        if (featureAgentRoute) {
          const [, featureId, agentId, action] = featureAgentRoute
          const knownAgents = await listFeatureAgents({ root: props.root, featureId })
          if (!knownAgents.agents.some((agent) => agent.id === agentId))
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'The selected agent no longer exists.',
            })
          if (!action && request.method === 'GET') {
            sendJson({
              response,
              status: 200,
              body: await runner.inspectFeature({ featureId, agentId }),
            })
            return
          }
          if (action === '/conversation' && request.method === 'GET') {
            sendJson({
              response,
              status: 200,
              body: await runner.inspectFeature({ featureId, agentId }),
            })
            return
          }
          if (!action && request.method === 'POST') {
            const parsed = z
              .object({ name: z.string().trim().min(1).max(80) })
              .strict()
              .safeParse(await readBody({ request }))
            if (!parsed.success)
              throw new AgentCenterError({
                code: ERROR_CODES.invalidArguments,
                message: 'Provide a valid agent name.',
              })
            try {
              sendJson({
                response,
                status: 200,
                body: await renameFeatureAgent({
                  root: props.root,
                  featureId,
                  agentId,
                  name: parsed.data.name,
                }),
              })
            } catch (error) {
              throw new AgentCenterError({
                code: ERROR_CODES.invalidArguments,
                message:
                  error instanceof Error ? error.message : 'Could not rename the agent.',
              })
            }
            return
          }
          if (!action && request.method === 'DELETE') {
            try {
              const result = await runner.deleteAgent({ featureId, agentId })
              previews.stop({ key: `feature:${featureId}:${agentId}` })
              sendJson({ response, status: 200, body: result })
            } catch (error) {
              throw new AgentCenterError({
                code: ERROR_CODES.invalidArguments,
                message:
                  error instanceof Error ? error.message : 'Could not delete the agent.',
              })
            }
            return
          }
          if (action === '/active' && request.method === 'POST') {
            try {
              sendJson({
                response,
                status: 200,
                body: await setActiveFeatureAgent({
                  root: props.root,
                  featureId,
                  agentId,
                }),
              })
            } catch (error) {
              throw new AgentCenterError({
                code: ERROR_CODES.invalidArguments,
                message:
                  error instanceof Error ? error.message : 'Could not switch agents.',
              })
            }
            return
          }
          if (action === '/effort' && request.method === 'POST') {
            const parsed = z
              .object({ effort: z.string().trim().min(1).max(40) })
              .strict()
              .safeParse(await readBody({ request }))
            if (!parsed.success)
              throw new AgentCenterError({
                code: ERROR_CODES.invalidArguments,
                message: 'Choose an effort level for this model.',
              })
            const known = knownAgents.agents.find((agent) => agent.id === agentId)
            if (known) {
              const model = await resolveAgentModelConfig({
                root: props.root,
                id: known.modelId,
              })
              const efforts = model.efforts?.length
                ? model.efforts
                : ['low', 'medium', 'high']
              if (!efforts.includes(parsed.data.effort))
                throw new AgentCenterError({
                  code: ERROR_CODES.invalidArguments,
                  message: `${model.label} supports ${efforts.join(', ')} effort.`,
                })
            }
            try {
              sendJson({
                response,
                status: 200,
                body: await setFeatureAgentEffort({
                  root: props.root,
                  featureId,
                  agentId,
                  effort: parsed.data.effort,
                }),
              })
            } catch (error) {
              throw new AgentCenterError({
                code: ERROR_CODES.invalidArguments,
                message:
                  error instanceof Error
                    ? error.message
                    : 'Could not change the effort level.',
              })
            }
            return
          }
          if (action === '/inbox' && request.method === 'POST') {
            const parsed = z
              .object({
                action: z.enum([
                  'read',
                  'unread',
                  'pin',
                  'unpin',
                  'archive',
                  'unarchive',
                ]),
              })
              .strict()
              .safeParse(await readBody({ request }))
            if (!parsed.success)
              throw new AgentCenterError({
                code: ERROR_CODES.invalidArguments,
                message: 'Provide a valid inbox action.',
              })
            try {
              if (parsed.data.action === 'read')
                await markFeatureAgentRead({ root: props.root, featureId, agentId })
              else if (parsed.data.action === 'unread')
                await markFeatureAgentUnread({ root: props.root, featureId, agentId })
              else if (parsed.data.action === 'pin' || parsed.data.action === 'unpin')
                await setFeatureAgentPinned({
                  root: props.root,
                  featureId,
                  agentId,
                  pinned: parsed.data.action === 'pin',
                })
              else
                await setFeatureAgentArchived({
                  root: props.root,
                  featureId,
                  agentId,
                  archived: parsed.data.action === 'archive',
                })
              sendJson({
                response,
                status: 200,
                body: await listFeatureAgents({ root: props.root, featureId }),
              })
            } catch (error) {
              throw new AgentCenterError({
                code: ERROR_CODES.invalidArguments,
                message:
                  error instanceof Error
                    ? error.message
                    : 'Could not update the agent inbox.',
              })
            }
            return
          }
          if (action === '/model' && request.method === 'POST') {
            const parsed = z
              .object({ model: z.string().min(1).max(80) })
              .strict()
              .safeParse(await readBody({ request }))
            if (!parsed.success)
              throw new AgentCenterError({
                code: ERROR_CODES.invalidArguments,
                message: 'Choose an enabled model from Agent Center settings.',
              })
            const model = await resolveAgentModelConfig({
              root: props.root,
              id: parsed.data.model,
            }).catch(() => undefined)
            if (!model || model.id !== parsed.data.model)
              throw new AgentCenterError({
                code: ERROR_CODES.invalidArguments,
                message: 'Choose an enabled model from Agent Center settings.',
              })
            try {
              sendJson({
                response,
                status: 200,
                body: await runner.setModel({ featureId, agentId, modelId: model.id }),
              })
            } catch (error) {
              throw new AgentCenterError({
                code: ERROR_CODES.invalidArguments,
                message:
                  error instanceof Error ? error.message : 'Could not change the model.',
              })
            }
            return
          }
          if (action === '/messages' && request.method === 'POST') {
            const parsed = z
              .object({
                message: z.string().trim().max(12000),
                attachments: z
                  .array(
                    z
                      .object({
                        name: z.string().min(1).max(255),
                        data: z.string().max(6_000_000),
                      })
                      .strict(),
                  )
                  .max(5)
                  .optional(),
                model: z.string().min(1).max(80).optional(),
              })
              .strict()
              .safeParse(await readBody({ request, maxBytes: 6_100_000 }))
            if (
              !parsed.success ||
              (!parsed.data.message && !parsed.data.attachments?.length)
            )
              throw new AgentCenterError({
                code: ERROR_CODES.invalidArguments,
                message:
                  'Provide a message or up to five attachments within the size limit.',
              })
            const model = parsed.data.model
              ? await resolveAgentModelConfig({
                  root: props.root,
                  id: parsed.data.model,
                }).catch(() => undefined)
              : undefined
            if (parsed.data.model && (!model || model.id !== parsed.data.model))
              throw new AgentCenterError({
                code: ERROR_CODES.invalidArguments,
                message: 'Choose an enabled model from Agent Center settings.',
              })
            sendJson({
              response,
              status: 200,
              body: await runner.sendFeature({
                featureId,
                agentId,
                message: parsed.data.message,
                attachments: parsed.data.attachments,
                model: model?.id,
              }),
            })
            return
          }
        }
        const featureAgent = url.pathname.match(
          /^\/api\/features\/([a-z0-9-]+)\/agent(\/messages)?$/,
        )
        if (featureAgent && request.method === 'GET' && !featureAgent[2]) {
          sendJson({
            response,
            status: 200,
            body: await runner.inspectFeature({ featureId: featureAgent[1] }),
          })
          return
        }
        const agentRun = url.pathname.match(
          /^\/api\/features\/([a-z0-9-]+)\/agents\/([a-f0-9-]{36})(\/messages)?$/,
        )
        if (agentRun && request.method === 'GET' && !agentRun[3]) {
          const result = await runner.inspect({
            featureId: agentRun[1],
            runId: agentRun[2],
          })
          sendJson({ response, status: 200, body: result })
          return
        }
        const agentModel = url.pathname.match(
          /^\/api\/features\/([a-z0-9-]+)\/agent\/model$/,
        )
        if (agentModel && request.method === 'POST') {
          const parsed = z
            .object({ model: z.string().min(1).max(80) })
            .strict()
            .safeParse(await readBody({ request }))
          if (!parsed.success)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Choose an enabled model from Agent Center settings.',
            })
          const model = await resolveAgentModelConfig({
            root: props.root,
            id: parsed.data.model,
          }).catch(() => undefined)
          if (!model || model.id !== parsed.data.model)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Choose an enabled model from Agent Center settings.',
            })
          try {
            sendJson({
              response,
              status: 200,
              body: await runner.setModel({
                featureId: agentModel[1],
                modelId: model.id,
              }),
            })
          } catch (error) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message:
                error instanceof Error ? error.message : 'Could not change the model.',
            })
          }
          return
        }
        if (
          request.method === 'POST' &&
          ((agentRun && agentRun[3]) || (featureAgent && featureAgent[2]))
        ) {
          const parsed = z
            .object({
              message: z.string().trim().max(12000),
              attachments: z
                .array(
                  z
                    .object({
                      name: z.string().min(1).max(255),
                      data: z.string().max(6_000_000),
                    })
                    .strict(),
                )
                .max(5)
                .optional(),
              model: z.string().min(1).max(80).optional(),
            })
            .strict()
            .safeParse(await readBody({ request, maxBytes: 6_100_000 }))
          if (
            !parsed.success ||
            (!parsed.data.message && !parsed.data.attachments?.length)
          )
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message:
                'Provide a message or up to five attachments within the size limit.',
            })
          const model = parsed.data.model
            ? await resolveAgentModelConfig({
                root: props.root,
                id: parsed.data.model,
              }).catch(() => undefined)
            : undefined
          if (parsed.data.model && (!model || model.id !== parsed.data.model))
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Choose an enabled model from Agent Center settings.',
            })
          const result = featureAgent
            ? await runner.sendFeature({
                featureId: featureAgent[1],
                message: parsed.data.message,
                attachments: parsed.data.attachments,
                model: model?.id,
              })
            : await runner.send({
                featureId: agentRun![1],
                runId: agentRun![2],
                message: parsed.data.message,
                attachments: parsed.data.attachments,
              })
          sendJson({ response, status: 200, body: result })
          return
        }

        if (url.pathname === '/api/project/storage-scope' && request.method === 'GET') {
          const root = await realpath(props.root).catch(() => props.root)
          sendJson({
            response,
            status: 200,
            body: { scope: createHash('sha256').update(root).digest('hex') },
          })
          return
        }
        if (url.pathname === '/api/project/git-checkout' && request.method === 'GET') {
          sendJson({
            response,
            status: 200,
            body: await readGitCheckout({ root: await projectRoot() }),
          })
          return
        }
        if (url.pathname === '/api/project/config' && request.method === 'GET') {
          const root = await projectRoot()
          const refresh = url.searchParams.get('refresh') === '1'
          if (refresh) clearProjectConfigCache({ root })
          const result = await readProjectConfig({
            root,
            ...(refresh ? { refresh: true } : {}),
          })
          let featuresPath = result.config.features?.path ?? 'features'
          let featuresExists = false
          const diagnostics = [...result.diagnostics]
          if (result.diagnostics.length === 0) {
            try {
              const resolved = await resolveFeaturesRoot({
                root,
                ...(refresh ? { refresh: true } : {}),
              })
              featuresPath = resolved.featuresPath
              const info = await stat(resolved.featuresRoot).catch(() => null)
              featuresExists = Boolean(info?.isDirectory())
            } catch (error) {
              if (isAgentCenterError(error))
                diagnostics.push({
                  code: error.code,
                  message: error.message,
                  file: result.file ?? 'agent-center.config.ts',
                })
              else throw error
            }
          }
          await ensureProjectSchemaPackage({
            root,
            configFile: result.file ? resolve(root, result.file) : null,
            featuresDirectory: featuresExists ? join(root, featuresPath) : null,
            sourceDirectory: schemasPackageDirectory,
          }).catch(() => null)
          sendJson({
            response,
            status: 200,
            body: toProjectConfigView({
              root,
              result,
              featuresPath,
              featuresExists,
              defaultPreviewPort: defaultMainPreviewPort(),
              diagnostics,
            }),
          })
          return
        }
        if (url.pathname === '/api/project/config' && request.method === 'POST') {
          const parsed = projectConfigPatchSchema.safeParse(await readBody({ request }))
          if (!parsed.success)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message:
                parsed.error.issues[0]?.message ?? 'The project setting is invalid.',
            })
          try {
            const updated = await updateProjectConfig({
              root: await projectRoot(),
              patch: parsed.data,
            })
            broadcast({
              type: 'project-file-changed',
              path: updated.file,
              at: new Date().toISOString(),
            })
            sendJson({ response, status: 200, body: { ok: true, file: updated.file } })
          } catch (error) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message:
                error instanceof Error
                  ? error.message
                  : 'Could not update the project configuration.',
            })
          }
          return
        }
        // Notes belong to the project, not a workspace: they always use the
        // canonical checkout, next to agent-center.config.ts.
        if (url.pathname === '/api/project/notes' && request.method === 'GET') {
          sendJson({
            response,
            status: 200,
            body: await readProjectNotes({ root: props.root }),
          })
          return
        }
        if (url.pathname === '/api/project/notes/image' && request.method === 'POST') {
          if (request.headers['content-type'] !== 'application/octet-stream')
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Upload images as application/octet-stream.',
            })
          const chunks: Buffer[] = []
          let size = 0
          for await (const chunk of request) {
            const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
            size += bytes.length
            if (size > PROJECT_NOTES_IMAGE_MAX_BYTES)
              throw new AgentCenterError({
                code: ERROR_CODES.invalidArguments,
                message: 'Notes images must be at most 10 MiB.',
              })
            chunks.push(bytes)
          }
          sendJson({
            response,
            status: 200,
            body: await writeProjectNotesImage({
              root: props.root,
              fileName: url.searchParams.get('name') ?? 'image.png',
              bytes: Buffer.concat(chunks),
            }),
          })
          return
        }
        if (url.pathname === '/api/project/notes' && request.method === 'POST') {
          const body = (await readBody({
            request,
            maxBytes: PROJECT_NOTES_MAX_BYTES * 2,
          })) as { content?: unknown }
          if (typeof body.content !== 'string')
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Notes content must be a string.',
            })
          sendJson({
            response,
            status: 200,
            body: await writeProjectNotes({ root: props.root, content: body.content }),
          })
          return
        }
        if (url.pathname === '/api/project/file-search' && request.method === 'GET') {
          sendJson({
            response,
            status: 200,
            body: await searchProjectFiles({ root: await projectRoot() }),
          })
          return
        }
        if (url.pathname === '/api/project/files' && request.method === 'GET') {
          sendJson({
            response,
            status: 200,
            body: await listProjectFiles({
              root: await projectRoot(),
              path: url.searchParams.get('path') ?? '',
              includeIgnored: true,
            }),
          })
          return
        }
        if (url.pathname === '/api/project/media' && request.method === 'GET') {
          const path = url.searchParams.get('path') ?? ''
          const { media } = getProjectMedia({ path })
          if (!media) {
            sendJson({
              response,
              status: 404,
              body: { error: { message: 'Unsupported media type.' } },
            })
            return
          }
          const { handle, size } = await openProjectMedia({
            root: await projectRoot(),
            path,
          })
          let start = 0
          let end = size - 1
          const rangeHeader = request.headers.range
          if (rangeHeader) {
            const range = rangeHeader.match(/^bytes=(\d*)-(\d*)$/)
            if (range && (range[1] || range[2]) && size > 0) {
              if (range[1]) {
                start = Number(range[1])
                if (range[2]) end = Math.min(Number(range[2]), end)
              } else {
                start = Math.max(0, size - Number(range[2]))
              }
            } else {
              start = size
            }
            if (
              !Number.isSafeInteger(start) ||
              !Number.isSafeInteger(end) ||
              start > end ||
              start >= size
            ) {
              await handle.close()
              response.statusCode = 416
              response.setHeader('Content-Range', `bytes */${size}`)
              response.end()
              return
            }
            response.statusCode = 206
            response.setHeader('Content-Range', `bytes ${start}-${end}/${size}`)
          }
          response.setHeader('Content-Type', media.contentType)
          response.setHeader('X-Content-Type-Options', 'nosniff')
          response.setHeader('Cache-Control', 'no-store')
          response.setHeader('Accept-Ranges', 'bytes')
          response.setHeader('Content-Length', Math.max(0, end - start + 1))
          if (media.contentType === 'image/svg+xml')
            response.setHeader(
              'Content-Security-Policy',
              "default-src 'none'; style-src 'unsafe-inline'; sandbox",
            )
          if (size === 0) {
            await handle.close()
            response.end()
            return
          }
          const stream = handle.createReadStream({ start, end })
          stream.on('error', () => response.destroy())
          stream.pipe(response)
          return
        }
        if (url.pathname === '/api/project/file' && request.method === 'GET') {
          sendJson({
            response,
            status: 200,
            body: await readProjectFile({
              root: await projectRoot(),
              path: url.searchParams.get('path') ?? '',
            }),
          })
          return
        }
        if (url.pathname === '/api/project/file' && request.method === 'POST') {
          const input = z
            .object({
              path: z.string().min(1),
              text: z.string(),
              version: z.string().length(64),
            })
            .strict()
            .parse(await readBody({ request, maxBytes: 6 * 1024 * 1024 + 4096 }))
          const saved = await formatAndSaveProjectFile({
            root: await projectRoot(),
            ...input,
          })
          broadcast({
            type: 'project-file-changed',
            path: input.path,
            at: new Date().toISOString(),
          })
          sendJson({ response, status: 200, body: saved })
          return
        }
        if (
          url.pathname === '/api/project/file-definition' &&
          request.method === 'POST'
        ) {
          const input = z
            .object({
              path: z.string().min(1),
              text: z.string(),
              position: z.number().int().nonnegative(),
            })
            .strict()
            .parse(await readBody({ request, maxBytes: 6 * 1024 * 1024 + 4096 }))
          if (Buffer.byteLength(input.text, 'utf8') > 1024 * 1024)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'File is too large to check.',
            })
          sendJson({
            response,
            status: 200,
            body: await findProjectDefinition({ root: await projectRoot(), ...input }),
          })
          return
        }
        if (
          url.pathname === '/api/project/file-completion' &&
          request.method === 'POST'
        ) {
          const input = z
            .object({
              path: z.string().min(1),
              text: z.string(),
              position: z.number().int().nonnegative(),
            })
            .strict()
            .parse(await readBody({ request, maxBytes: 6 * 1024 * 1024 + 4096 }))
          if (Buffer.byteLength(input.text, 'utf8') > 1024 * 1024)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'File is too large to check.',
            })
          sendJson({
            response,
            status: 200,
            body: await findProjectCompletions({ root: await projectRoot(), ...input }),
          })
          return
        }
        if (url.pathname === '/api/project/file-hover' && request.method === 'POST') {
          const input = z
            .object({
              path: z.string().min(1),
              text: z.string(),
              position: z.number().int().nonnegative(),
            })
            .strict()
            .parse(await readBody({ request, maxBytes: 6 * 1024 * 1024 + 4096 }))
          sendJson({
            response,
            status: 200,
            body: await findProjectHover({ root: await projectRoot(), ...input }),
          })
          return
        }
        if (url.pathname === '/api/project/file-signature' && request.method === 'POST') {
          const input = z
            .object({
              path: z.string().min(1),
              text: z.string(),
              position: z.number().int().nonnegative(),
            })
            .strict()
            .parse(await readBody({ request, maxBytes: 6 * 1024 * 1024 + 4096 }))
          sendJson({
            response,
            status: 200,
            body: await findProjectSignatureHelp({ root: await projectRoot(), ...input }),
          })
          return
        }
        if (url.pathname === '/api/project/file-symbols' && request.method === 'POST') {
          const input = z
            .object({ path: z.string().min(1), text: z.string() })
            .strict()
            .parse(await readBody({ request, maxBytes: 6 * 1024 * 1024 + 4096 }))
          sendJson({
            response,
            status: 200,
            body: await findProjectDocumentSymbols({
              root: await projectRoot(),
              ...input,
            }),
          })
          return
        }
        if (
          url.pathname === '/api/project/file-code-actions' &&
          request.method === 'POST'
        ) {
          const input = z
            .object({
              path: z.string().min(1),
              text: z.string(),
              position: z.number().int().nonnegative(),
            })
            .strict()
            .parse(await readBody({ request, maxBytes: 6 * 1024 * 1024 + 4096 }))
          sendJson({
            response,
            status: 200,
            body: await findProjectCodeActions({ root: await projectRoot(), ...input }),
          })
          return
        }
        if (
          url.pathname === '/api/project/file-organize-imports' &&
          request.method === 'POST'
        ) {
          const input = z
            .object({ path: z.string().min(1), text: z.string() })
            .strict()
            .parse(await readBody({ request, maxBytes: 6 * 1024 * 1024 + 4096 }))
          sendJson({
            response,
            status: 200,
            body: await organizeProjectImports({ root: await projectRoot(), ...input }),
          })
          return
        }
        if (url.pathname === '/api/project/file-format' && request.method === 'POST') {
          const input = z
            .object({ path: z.string().min(1), text: z.string() })
            .strict()
            .parse(await readBody({ request, maxBytes: 6 * 1024 * 1024 + 4096 }))
          sendJson({
            response,
            status: 200,
            body: {
              text: await formatProjectFileText({ root: await projectRoot(), ...input }),
            },
          })
          return
        }
        if (
          url.pathname === '/api/project/file-diagnostics' &&
          request.method === 'POST'
        ) {
          const input = z
            .object({ path: z.string().min(1), text: z.string() })
            .strict()
            .parse(await readBody({ request, maxBytes: 6 * 1024 * 1024 + 4096 }))
          if (Buffer.byteLength(input.text, 'utf8') > 1024 * 1024)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'File is too large to check.',
            })
          sendJson({
            response,
            status: 200,
            body: await diagnoseProjectFile({ root: await projectRoot(), ...input }),
          })
          return
        }
        if (url.pathname === '/api/browser/suggestions' && request.method === 'GET') {
          sendJson({
            response,
            status: 200,
            body: await getBrowserSuggestions({ query: url.searchParams.get('q') ?? '' }),
          })
          return
        }
        if (url.pathname === '/api/project/npm-scripts' && request.method === 'GET') {
          sendJson({
            response,
            status: 200,
            body: await readNpmScripts({ root: await projectRoot() }),
          })
          return
        }
        if (url.pathname === '/api/project/shortcuts' && request.method === 'GET') {
          sendJson({
            response,
            status: 200,
            body: await readKeyboardShortcuts({ root: props.root }),
          })
          return
        }
        if (url.pathname === '/api/project/shortcuts' && request.method === 'POST') {
          const parsed = keyboardShortcutsResponseSchema.safeParse(
            await readBody({ request }),
          )
          if (!parsed.success)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Choose valid keyboard shortcuts.',
            })
          sendJson({
            response,
            status: 200,
            body: await writeKeyboardShortcuts({
              root: props.root,
              shortcuts: parsed.data.shortcuts,
            }),
          })
          return
        }
        if (
          url.pathname === '/api/project/inspector/setup' &&
          request.method === 'POST'
        ) {
          const { steps } = await setupProjectInspector({
            root: props.root,
            agentCenterUrl: `http://${request.headers.host ?? '127.0.0.1'}`,
          })
          sendJson({ response, status: 200, body: { steps } })
          return
        }
        if (url.pathname === '/api/project/preview-port' && request.method === 'GET') {
          const checkUrl = url.searchParams.get('url')
          if (!checkUrl) {
            const fallback = defaultMainPreviewUrl()
            const previewUrl = await mainPreviewUrl()
            const current = localPortOf({ url: previewUrl })
            const defaults = localPortOf({ url: fallback })
            const configured = (await readProjectConfig({ root: props.root })).config
              .preview?.port
            if (current.port === null || defaults.port === null)
              throw new AgentCenterError({
                code: ERROR_CODES.invalidArguments,
                message: 'The main preview needs a local http address.',
              })
            sendJson({
              response,
              status: 200,
              body: {
                url: previewUrl,
                port: current.port,
                defaultUrl: fallback,
                defaultPort: defaults.port,
                customized: Boolean(configured) || previewUrl !== fallback,
              },
            })
            return
          }
          const { port } = localPortOf({ url: checkUrl })
          if (port === null)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Choose a local http address to check.',
            })
          const ownership = await readPortOwnership({ root: props.root, port })
          const free =
            ownership.owner && !ownership.sameProject
              ? (await findFreePort({ from: port })).port
              : null
          sendJson({ response, status: 200, body: { ...ownership, freePort: free } })
          return
        }
        if (url.pathname === '/api/project/preview-port' && request.method === 'POST') {
          const input = z
            .object({ port: z.number().int().min(1).max(65535) })
            .strict()
            .parse(await readBody({ request }))
          const owner = await readPortOwnership({ root: props.root, port: input.port })
          if (owner.owner && !owner.sameProject)
            throw new AgentCenterError({
              code: ERROR_CODES.conflict,
              message: `Port ${input.port} is used by ${owner.owner.name}. Choose another port.`,
            })
          const fallback = defaultMainPreviewUrl()
          const defaultPort = defaultMainPreviewPort()
          await updateProjectConfig({
            root: props.root,
            patch: {
              preview: { port: input.port === defaultPort ? null : input.port },
            },
          })
          sendJson({
            response,
            status: 200,
            body: {
              url: applyPreviewPort({
                url: fallback,
                port: input.port === defaultPort ? null : input.port,
              }),
            },
          })
          return
        }
        if (url.pathname === '/api/project/workspaces' && request.method === 'GET') {
          const [listed, baseUrl] = await Promise.all([
            workspaces.listing(),
            mainPreviewUrl(),
          ])
          sendJson({
            response,
            status: 200,
            body: {
              name: listed.name,
              baseUrl,
              workspaces: listed.workspaces.map((workspace: ProjectWorkspace) => ({
                ...workspace,
                dev: devServers.get(workspace.id),
              })),
            },
          })
          return
        }

        if (
          url.pathname === '/api/project/workspaces/remove' &&
          request.method === 'POST'
        ) {
          const input = z
            .object({ workspaceId: z.string().min(1) })
            .strict()
            .parse(await readBody({ request }))
          const target = await workspaces.resolve(input.workspaceId)
          if (target.main)
            throw new AgentCenterError({
              code: ERROR_CODES.conflict,
              message: 'The main project checkout cannot be removed.',
            })
          await devServers.stop(input.workspaceId)
          await electronPreviews.stop(target.id)
          props.terminalLifecycle?.stopWorkspace?.(
            await workspaces.resolveRoot(input.workspaceId),
          )
          const result = await removeProjectWorktree({
            root: props.root,
            workspaceId: input.workspaceId,
          })
          await workspaces.list({ fresh: true })
          sendJson({ response, status: 200, body: result })
          return
        }

        if (url.pathname === '/api/workspaces/dev-servers' && request.method === 'GET') {
          sendJson({
            response,
            status: 200,
            body: {
              baseUrl: await mainPreviewUrl(),
              servers: devServers.views(),
            },
          })
          return
        }

        if (url.pathname === '/api/workspaces/dev-servers' && request.method === 'POST') {
          const input = z
            .object({
              workspaceId: z.string().min(1),
              action: z.enum(['start', 'stop', 'restart']),
            })
            .strict()
            .parse(await readBody({ request }))
          const workspace = await workspaces.resolve(input.workspaceId)
          if (workspace.main)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message:
                "Main uses the project's own development server. Start it outside Agent Center.",
            })
          if (input.action === 'stop') {
            sendJson({
              response,
              status: 200,
              body: { server: await devServers.stop(workspace.id) },
            })
            return
          }
          if (input.action === 'restart') await devServers.stop(workspace.id)
          const host = request.headers.host ?? ''
          const agentCenterUrl = /^(127\.0\.0\.1|localhost|\[::1\]):\d+$/.test(host)
            ? `http://${host}`
            : undefined
          sendJson({
            response,
            status: 200,
            body: {
              server: await devServers.start({
                workspaceId: workspace.id,
                root: workspace.path,
                name: workspace.name,
                ...(agentCenterUrl ? { agentCenterUrl } : {}),
              }),
            },
          })
          return
        }

        if (url.pathname === '/api/electron-preview' && request.method === 'GET') {
          const workspaceId = url.searchParams.get('workspaceId')?.trim() || 'main'
          const root = await workspaces.resolveRoot(workspaceId)
          sendJson({
            response,
            status: 200,
            body: {
              app: await detectElectronApp({ root }),
              preview: electronPreviews.get(workspaceId),
            },
          })
          return
        }

        if (url.pathname === '/api/electron-preview' && request.method === 'POST') {
          const input = z
            .object({
              workspaceId: z.string().min(1),
              action: z.enum(['start', 'stop', 'restart', 'show', 'select-target']),
              targetId: z.string().min(1).max(256).optional(),
            })
            .strict()
            .parse(await readBody({ request }))
          const workspace = await workspaces.resolve(input.workspaceId)
          const target = { workspaceId: workspace.id, checkout: workspace.path }
          let preview
          if (input.action === 'start') preview = await electronPreviews.start(target)
          else if (input.action === 'restart')
            preview = await electronPreviews.restart(target)
          else if (input.action === 'stop')
            preview = await electronPreviews.stop(workspace.id)
          else if (input.action === 'show') {
            await electronPreviews.show(workspace.id)
            preview = electronPreviews.get(workspace.id)
          } else {
            if (!input.targetId)
              throw new AgentCenterError({
                code: ERROR_CODES.invalidArguments,
                message: 'Choose a window to show.',
              })
            preview = await electronPreviews.selectTarget(workspace.id, input.targetId)
          }
          sendJson({ response, status: 200, body: { preview } })
          return
        }

        if (url.pathname === '/api/electron-preview/input' && request.method === 'POST') {
          const modifiers = z.number().int().min(0).max(15).optional()
          const input = z
            .object({
              workspaceId: z.string().min(1),
              event: z.discriminatedUnion('type', [
                z
                  .object({
                    type: z.literal('mouse'),
                    action: z.enum([
                      'mousePressed',
                      'mouseReleased',
                      'mouseMoved',
                      'mouseWheel',
                    ]),
                    x: z.number().finite(),
                    y: z.number().finite(),
                    button: z.enum(['none', 'left', 'middle', 'right']).optional(),
                    clickCount: z.number().int().min(0).max(3).optional(),
                    deltaX: z.number().finite().optional(),
                    deltaY: z.number().finite().optional(),
                    modifiers,
                  })
                  .strict(),
                z
                  .object({
                    type: z.literal('key'),
                    action: z.enum(['keyDown', 'keyUp', 'rawKeyDown', 'char']),
                    key: z.string().max(64).optional(),
                    code: z.string().max(64).optional(),
                    text: z.string().max(16).optional(),
                    keyCode: z.number().int().min(0).max(1024).optional(),
                    modifiers,
                  })
                  .strict(),
                z
                  .object({ type: z.literal('text'), text: z.string().max(10_000) })
                  .strict(),
              ]),
            })
            .strict()
            .parse(await readBody({ request }))
          const workspace = await workspaces.resolve(input.workspaceId)
          await electronPreviews.input(workspace.id, input.event)
          sendJson({ response, status: 200, body: { ok: true } })
          return
        }

        if (url.pathname === '/api/electron-preview/stream' && request.method === 'GET') {
          const workspace = await workspaces.resolve(url.searchParams.get('workspaceId'))
          response.writeHead(200, {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
            'X-Accel-Buffering': 'no',
          })
          const unsubscribe = electronPreviews.subscribe(workspace.id, (event) => {
            response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
          })
          const ping = setInterval(() => response.write(': ping\n\n'), 25_000)
          request.on('close', () => {
            clearInterval(ping)
            unsubscribe()
          })
          return
        }

        if (url.pathname === '/api/health' && request.method === 'GET') {
          sendJson({
            response,
            status: 200,
            body: { ok: true, root: props.root },
          })
          return
        }

        if (
          url.pathname === '/api/content' ||
          url.pathname === '/api/content/media' ||
          url.pathname === '/api/content/publishing' ||
          url.pathname === '/api/content/generation' ||
          url.pathname === '/api/writing' ||
          url.pathname === '/api/knowledge'
        ) {
          const writing = url.pathname === '/api/writing'
          const knowledge = url.pathname === '/api/knowledge'
          const host = request.headers.host ?? ''
          const origin = request.headers.origin
          if (!/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host) ||
              !/^(?:127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/.test(request.socket.remoteAddress ?? '') ||
              (origin && origin !== `http://${host}` && origin !== `https://${host}`) ||
              request.headers['sec-fetch-site'] === 'cross-site') {
            throw new AgentCenterError({
              code: ERROR_CODES.repositoryBoundary,
              message: 'The content and writing APIs require a same-origin loopback request.',
            })
          }
          if (url.pathname === '/api/content/media' && ['GET', 'HEAD'].includes(request.method ?? '')) {
            await serveContentMedia({ root: props.root, url, request, response })
            return
          }
          if (request.method !== 'POST') {
            sendJson({ response, status: 405, body: { error: { message: 'Use POST for this operation.' } } })
            return
          }
          response.setHeader('Cache-Control', 'no-store')
          if (url.pathname === '/api/content/publishing') {
            if (request.headers['content-type']?.split(';')[0] !== 'application/json')
              throw new AgentCenterError({ code: ERROR_CODES.invalidArguments, message: 'Use application/json for publishing.' })
            const token = request.headers['x-agent-center-publishing']
            const trusted = Boolean(publishingHostToken && typeof token === 'string' &&
              Buffer.byteLength(token) === Buffer.byteLength(publishingHostToken) &&
              timingSafeEqual(Buffer.from(token), Buffer.from(publishingHostToken)))
            const input = await readBody({ request, maxBytes: 512 * 1024 })
            sendJson({ response, status: 200, body: await publishingRequest({
              root: props.root, request: input, trusted,
              describe: trusted && request.headers['x-agent-center-publishing-stage'] === 'describe',
            }).catch((error: unknown) => {
              if (error instanceof PublishingFailure)
                throw new AgentCenterError({ code: ERROR_CODES.validationFailed, message: error.message })
              throw error
            }) })
            return
          }
          if (url.pathname === '/api/content/generation') {
            if (request.headers['content-type']?.split(';')[0] !== 'application/json')
              throw new AgentCenterError({
                code: ERROR_CODES.invalidArguments,
                message: 'Use application/json for content generation.',
              })
            const input = await readBody({ request, maxBytes: 2 * 1024 * 1024 })
            sendJson({
              response,
              status: 200,
              body: await contentGenerationRequest({ root: props.root, request: input }),
            })
            return
          }
          if (writing || knowledge) {
            if (request.headers['content-type']?.split(';')[0] !== 'application/json')
              throw new AgentCenterError({
                code: ERROR_CODES.invalidArguments,
                message: 'Use application/json for writing and knowledge requests.',
              })
            const input = await readBody({ request, maxBytes: writingRequestLimit })
            const projectId = url.searchParams.get('projectId') ?? undefined
            const root = writing && projectId
              ? (await resolveContentProjects({ root: props.root, projectId })).project.repositoryRoot
              : props.root
            sendJson({
              response,
              status: 200,
              body: writing
                ? await writingRequest({ root, request: input })
                : await knowledgeRequest({ root, request: input }),
            })
            return
          }
          let input: unknown
          let attachment: Buffer | undefined
          if (url.pathname === '/api/content/media') {
            if (request.headers['content-type'] !== 'application/octet-stream')
              throw new AgentCenterError({ code: ERROR_CODES.invalidArguments, message: 'Upload media as application/octet-stream.' })
            const chunks: Buffer[] = []
            let size = 0
            for await (const chunk of request) {
              const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
              size += bytes.length
              if (size > mediaLimit)
                throw new AgentCenterError({ code: ERROR_CODES.invalidArguments, message: 'Media exceeds the 100 MiB limit.' })
              chunks.push(bytes)
            }
            attachment = Buffer.concat(chunks)
            input = {
              operation: 'mutate',
              projectId: url.searchParams.get('projectId') ?? undefined,
              mutation: {
                action: 'attach',
                id: url.searchParams.get('id'),
                expected: url.searchParams.get('expected'),
                name: url.searchParams.get('name'),
              },
            }
          } else {
            if (request.headers['content-type']?.split(';')[0] !== 'application/json')
              throw new AgentCenterError({ code: ERROR_CODES.invalidArguments, message: 'Use application/json for content requests.' })
            input = await readBody({ request, maxBytes: 6 * 1024 * 1024 })
          }
          sendJson({ response, status: 200, body: await contentRequest({ root: props.root, request: input, attachment }) })
          return
        }

        if (url.pathname === '/api/database/health' && request.method === 'GET') {
          // Health metadata only: no rows and no SQL reach the renderer.
          const databasePath = resolveDatabasePath({}).databasePath
          getDatabase({ databasePath, repositoryRoot: props.root })
          sendJson({
            response,
            status: 200,
            body: {
              pid: process.pid,
              ...inspectDatabase({ databasePath, repositoryRoot: props.root }).health,
            },
          })
          return
        }

        if (url.pathname === '/api/identity' && request.method === 'GET') {
          sendJson({
            response,
            status: 200,
            body: resolveGitIdentity({ root: props.root }),
          })
          return
        }

        if (url.pathname === '/api/events' && request.method === 'GET') {
          response.writeHead(200, {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
            'X-Accel-Buffering': 'no',
          })
          response.write(
            `data: ${JSON.stringify({ type: 'connected', at: new Date().toISOString() })}\n\n`,
          )
          clients.add(response)
          const ping = setInterval(() => {
            try {
              response.write(': ping\n\n')
            } catch {
              clients.delete(response)
            }
          }, 25_000)
          request.on('close', () => {
            clearInterval(ping)
            clients.delete(response)
          })
          return
        }

        if (url.pathname === '/api/inspector/open' && request.method === 'POST') {
          const input = z
            .object({
              file: z.string().min(1),
              line: z.number().int().positive().optional(),
              column: z.number().int().positive().optional(),
            })
            .strict()
            .parse(await readBody({ request }))
          const root = await realpath(await projectRoot())
          const candidate = isAbsolute(input.file) ? input.file : join(root, input.file)
          const target = await realpath(candidate).catch(() => null)
          if (!target)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'The inspected file no longer exists.',
            })
          const path = relative(root, target)
          if (
            !path ||
            path === '..' ||
            path.startsWith(`..${sep}`) ||
            isAbsolute(path) ||
            path.split(sep).includes('.git')
          )
            throw new AgentCenterError({
              code: ERROR_CODES.repositoryBoundary,
              message: 'The inspected file is outside the project.',
            })
          const normalized = path.split(sep).join('/')
          broadcast({
            type: 'open-file',
            path: normalized,
            ...(input.line ? { line: input.line } : {}),
            ...(input.column ? { column: input.column } : {}),
            at: new Date().toISOString(),
          })
          sendJson({
            response,
            status: 200,
            body: {
              path: normalized,
              ...(input.line ? { line: input.line } : {}),
              ...(input.column ? { column: input.column } : {}),
            },
          })
          return
        }

        if (url.pathname === '/api/features' && request.method === 'POST') {
          const parsed = createFeatureBodySchema.safeParse(await readBody({ request }))
          if (!parsed.success) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: `The feature request is invalid: ${parsed.error.issues
                .map((issue) => `${issue.path.join('.') || 'input'} ${issue.message}`)
                .join('; ')}`,
            })
          }
          const created = await createFeatureDraft({
            root: props.root,
            ...(parsed.data.title ? { title: parsed.data.title } : {}),
            ...(parsed.data.description ? { description: parsed.data.description } : {}),
            ...(parsed.data.brief ? { brief: parsed.data.brief } : {}),
          })
          let planning: {
            started: boolean
            error?: string
            agentId?: string
            model?: string
            effort?: string
          } = { started: false }
          if (parsed.data.startPlanning !== false) {
            try {
              const settings = await listAgentModelSettings({ root: props.root })
              const enabled = settings.models.filter((model) => model.enabled)
              const requested = parsed.data.model
                ? enabled.find((model) => model.id === parsed.data.model)
                : undefined
              if (parsed.data.model && !requested) {
                throw new AgentCenterError({
                  code: ERROR_CODES.invalidArguments,
                  message: 'Choose an enabled model from Agent Center settings.',
                })
              }
              const preferredModelId = settings.planningModelId ?? settings.defaultModelId
              const preferredEffort = settings.planningEffort ?? settings.defaultEffort
              const model =
                requested ??
                enabled.find((candidate) => candidate.id === preferredModelId) ??
                enabled[0]
              if (!model) {
                throw new AgentCenterError({
                  code: ERROR_CODES.invalidArguments,
                  message:
                    'Enable at least one AI model in Agent Center settings before planning.',
                })
              }
              const efforts = model.efforts?.length
                ? model.efforts
                : ['low', 'medium', 'high']
              const effort =
                parsed.data.effort && efforts.includes(parsed.data.effort)
                  ? parsed.data.effort
                  : efforts.includes(preferredEffort)
                    ? preferredEffort
                    : model.defaultEffort && efforts.includes(model.defaultEffort)
                      ? model.defaultEffort
                      : efforts.includes('medium')
                        ? 'medium'
                        : efforts[0]
              const agents = await createFeatureAgent({
                root: props.root,
                featureId: created.featureId,
                input: {
                  name: 'Planner',
                  ...(parsed.data.brief ? { goal: parsed.data.brief.slice(0, 500) } : {}),
                  modelId: model.id,
                  effort,
                },
              })
              await runner.sendFeature({
                featureId: created.featureId,
                agentId: agents.activeAgentId,
                model: model.id,
                message: planningPrompt({
                  featureId: created.featureId,
                  featurePath: relative(props.root, created.featureDirectory)
                    .split(sep)
                    .join('/'),
                  title: created.feature.title,
                  ...(parsed.data.description
                    ? { description: parsed.data.description }
                    : {}),
                  ...(parsed.data.brief ? { brief: parsed.data.brief } : {}),
                }),
              })
              planning = {
                started: true,
                agentId: agents.activeAgentId,
                model: model.id,
                effort,
              }
            } catch (error) {
              planning = {
                started: false,
                error:
                  error instanceof Error
                    ? error.message
                    : 'The planning agent did not start.',
              }
            }
          }
          sendJson({
            response,
            status: 201,
            body: {
              featureId: created.featureId,
              planVersion: created.planVersion,
              feature: {
                id: created.feature.id,
                title: created.feature.title,
                status: created.feature.status,
              },
              planning,
            },
          })
          return
        }

        const archiveRoute = url.pathname.match(
          /^\/api\/features\/([a-z0-9-]+)\/(archive|unarchive)$/,
        )
        if (archiveRoute && request.method === 'POST') {
          const body = await readBody({ request })
          const parsed = z
            .object({
              by: z.string().trim().min(1).max(120),
              reason: z.string().trim().min(1).max(500),
            })
            .strict()
            .safeParse(body)
          if (!parsed.success)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Archiving needs a human name and a reason.',
            })
          const result =
            archiveRoute[2] === 'archive'
              ? await archiveFeature({
                  root: props.root,
                  featureId: archiveRoute[1]!,
                  by: parsed.data.by,
                  reason: parsed.data.reason,
                })
              : await unarchiveFeature({
                  root: props.root,
                  featureId: archiveRoute[1]!,
                  by: parsed.data.by,
                  reason: parsed.data.reason,
                })
          sendJson({
            response,
            status: 200,
            body: {
              featureId: archiveRoute[1],
              status: result.status,
              revision: result.state.revision,
            },
          })
          return
        }
        if (url.pathname === '/api/features' && request.method === 'GET') {
          const result = await listFeatures({
            root: props.root,
            includeArchived: url.searchParams.get('includeArchived') === 'true',
          })
          sendJson({ response, status: 200, body: result })
          return
        }

        if (url.pathname === '/api/composer/files' && request.method === 'GET') {
          sendJson({
            response,
            status: 200,
            body: {
              files: await listComposerFiles({
                root: props.root,
                query: url.searchParams.get('q') ?? '',
              }),
            },
          })
          return
        }
        if (url.pathname === '/api/composer/skills' && request.method === 'GET') {
          sendJson({
            response,
            status: 200,
            body: { skills: await listComposerSkills({ root: props.root }) },
          })
          return
        }
        const stopAgentRoute = url.pathname.match(
          /^\/api\/features\/([a-z0-9-]+)\/chat-agents\/(agent-[a-z0-9-]+)\/stop$/,
        )
        if (stopAgentRoute && request.method === 'POST') {
          try {
            await runner.stopAgent({
              featureId: stopAgentRoute[1],
              agentId: stopAgentRoute[2],
            })
          } catch (error) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message:
                error instanceof Error ? error.message : 'Could not stop the agent.',
            })
          }
          sendJson({
            response,
            status: 200,
            body: await runner.inspectFeature({
              featureId: stopAgentRoute[1],
              agentId: stopAgentRoute[2],
            }),
          })
          return
        }
        const agentImageRoute = url.pathname.match(
          /^\/api\/features\/([a-z0-9-]+)\/chat-agents\/(agent-[a-z0-9-]+)\/image$/,
        )
        if (agentImageRoute && request.method === 'GET') {
          const [, imageFeatureId, imageAgentId] = agentImageRoute
          const requestedPath = url.searchParams.get('path') ?? ''
          if (!requestedPath)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Missing image path.',
            })
          const imageTypes: Record<string, string> = {
            '.png': 'image/png',
            '.jpg': 'image/jpeg',
            '.jpeg': 'image/jpeg',
            '.gif': 'image/gif',
            '.webp': 'image/webp',
            '.svg': 'image/svg+xml',
            '.avif': 'image/avif',
            '.bmp': 'image/bmp',
          }
          const agents = await listFeatureAgents({
            root: props.root,
            featureId: imageFeatureId,
          })
          const agent = agents.agents.find((candidate) => candidate.id === imageAgentId)
          if (!agent)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'The selected agent no longer exists.',
            })
          const worktree = agent.worktreeBranch
            ? await ensureAgentWorktree({
                root: props.root,
                featureId: imageFeatureId,
                agentId: imageAgentId,
                branch: agent.worktreeBranch,
              })
            : null
          const bases = [worktree?.isolated ? worktree.path : null, props.root].filter(
            (base): base is string => Boolean(base),
          )
          for (const base of bases) {
            const resolved = isAbsolute(requestedPath)
              ? requestedPath
              : join(base, requestedPath)
            const relativePath = relative(base, resolved)
            if (
              !relativePath ||
              relativePath.startsWith('..') ||
              isAbsolute(relativePath)
            )
              continue
            const contentType = imageTypes[extname(resolved).toLowerCase()]
            if (!contentType) continue
            const info = await stat(resolved).catch(() => null)
            if (!info?.isFile()) continue
            response.writeHead(200, {
              'Content-Type': contentType,
              'Cache-Control': 'no-store',
            })
            createReadStream(resolved).pipe(response)
            return
          }
          throw new AgentCenterError({
            code: ERROR_CODES.invalidArguments,
            message: 'Image not found in this agent workspace.',
          })
        }
        const attachmentRoute = url.pathname.match(
          /^\/api\/features\/([a-z0-9-]+)\/attachments$/,
        )
        if (attachmentRoute && request.method === 'GET') {
          const featureId = attachmentRoute[1]
          const name = basename(url.searchParams.get('name') ?? '')
          if (!name)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Missing attachment name.',
            })
          const { featuresRoot } = await resolveFeaturesRoot({ root: props.root })
          const parent = join(featuresRoot, featureId, '.agent-center', 'attachments')
          const ref = url.searchParams.get('ref')
          let found: { path: string; mtimeMs: number } | null = null
          if (ref) {
            if (!/^message-[A-Za-z0-9]+\/\d+-[A-Za-z0-9._-]+$/.test(ref))
              throw new AgentCenterError({
                code: ERROR_CODES.invalidArguments,
                message: 'Invalid attachment reference.',
              })
            const target = join(parent, ref)
            const realParent = await realpath(parent).catch(() => '')
            const realTarget = await realpath(target).catch(() => '')
            const within = relative(realParent, realTarget)
            const info =
              realParent &&
              realTarget &&
              within &&
              !within.startsWith('..') &&
              !isAbsolute(within)
                ? await stat(realTarget).catch(() => null)
                : null
            if (info?.isFile()) found = { path: realTarget, mtimeMs: info.mtimeMs }
          }
          const dirs = ref
            ? []
            : await readdir(parent, { withFileTypes: true }).catch(() => [])
          for (const dir of dirs) {
            if (!dir.isDirectory()) continue
            const files = await readdir(join(parent, dir.name), {
              withFileTypes: true,
            }).catch(() => [])
            for (const file of files) {
              if (
                !file.isFile() ||
                (file.name !== name && !file.name.endsWith(`-${name}`))
              )
                continue
              const path = join(parent, dir.name, file.name)
              const info = await stat(path).catch(() => null)
              if (info?.isFile() && (!found || info.mtimeMs > found.mtimeMs))
                found = { path, mtimeMs: info.mtimeMs }
            }
          }
          if (!found)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Attachment not found.',
            })
          const types: Record<string, string> = {
            '.png': 'image/png',
            '.jpg': 'image/jpeg',
            '.jpeg': 'image/jpeg',
            '.gif': 'image/gif',
            '.webp': 'image/webp',
            '.svg': 'image/svg+xml',
            '.avif': 'image/avif',
            '.bmp': 'image/bmp',
          }
          response.writeHead(200, {
            'Content-Type':
              types[extname(found.path).toLowerCase()] ?? 'application/octet-stream',
            'Cache-Control': 'no-store',
            'Content-Disposition': `inline; filename="${name.replace(/"/g, '')}"`,
          })
          createReadStream(found.path).pipe(response)
          return
        }
        const agentSourceControl = url.pathname.match(
          /^\/api\/features\/([a-z0-9-]+)\/chat-agents\/(agent-[a-z0-9-]+)\/source-control\/(status|diff|media|generate-message|commit|push|branches|branch|discard)$/,
        )
        if (agentSourceControl) {
          const [, sourceFeatureId, sourceAgentId, sourceAction] = agentSourceControl
          const agents = await listFeatureAgents({
            root: props.root,
            featureId: sourceFeatureId,
          })
          const agent = agents.agents.find((candidate) => candidate.id === sourceAgentId)
          if (!agent)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'The selected agent no longer exists.',
            })
          const worktree = agent.worktreeBranch
            ? await ensureAgentWorktree({
                root: props.root,
                featureId: sourceFeatureId,
                agentId: sourceAgentId,
                branch: agent.worktreeBranch,
              })
            : null
          await handleSourceControl({
            action: sourceAction,
            root: worktree?.isolated ? worktree.path : props.root,
            settingsRoot: props.root,
            request,
            response,
            url,
          })
          return
        }
        const globalSourceControl = url.pathname.match(
          /^\/api\/source-control\/(status|diff|media|generate-message|commit|push|branches|branch|discard)$/,
        )
        if (globalSourceControl) {
          await handleSourceControl({
            action: globalSourceControl[1],
            root: await projectRoot(),
            settingsRoot: props.root,
            request,
            response,
            url,
          })
          return
        }
        const featurePinMatch = url.pathname.match(/^\/api\/features\/([a-z0-9-]+)\/pin$/)
        if (featurePinMatch && request.method === 'POST') {
          const parsed = z
            .object({ pinned: z.boolean() })
            .strict()
            .safeParse(await readBody({ request }))
          if (!parsed.success)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Provide pinned: true or false.',
            })
          sendJson({
            response,
            status: 200,
            body: await setFeaturePinned({
              root: props.root,
              featureId: featurePinMatch[1],
              pinned: parsed.data.pinned,
            }),
          })
          return
        }

        const removalPreview = url.pathname.match(
          /^\/api\/features\/([a-z0-9-]+)\/removal-preview$/,
        )
        if (removalPreview && request.method === 'GET') {
          const inspection = await inspectFeatureRemoval({
            root: props.root,
            featureId: removalPreview[1],
          })
          sendJson({ response, status: 200, body: inspection })
          return
        }
        const featureMatch = url.pathname.match(/^\/api\/features\/([a-z0-9-]+)$/)
        if (featureMatch && request.method === 'DELETE') {
          const parsed = removeFeatureBodySchema.safeParse(await readBody({ request }))
          if (!parsed.success || parsed.data.featureId !== featureMatch[1]) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message:
                'Removing a feature requires confirm: true and the matching featureId.',
            })
          }
          const inspection = await inspectFeatureRemoval({
            root: props.root,
            featureId: featureMatch[1],
          })
          if (inspection.revision !== parsed.data.revision)
            throw new AgentCenterError({
              code: ERROR_CODES.conflict,
              message:
                'The feature worktrees or branches changed. Review the updated removal details.',
            })
          const agents = await listFeatureAgents({
            root: props.root,
            featureId: featureMatch[1],
          })
          for (const agent of agents.agents) {
            if (agent.workingSince)
              await runner.stopAgent({ featureId: featureMatch[1], agentId: agent.id })
            previews.stop({ key: `feature:${featureMatch[1]}:${agent.id}` })
          }
          for (const workspace of inspection.worktrees) {
            await devServers.stop(workspace.id)
            props.terminalLifecycle?.stopWorkspace?.(
              await workspaces.resolveRoot(workspace.id),
            )
          }
          const removed = await removeFeature({
            root: props.root,
            featureId: featureMatch[1],
            expectedRevision: inspection.revision,
          })
          sendJson({ response, status: 200, body: removed })
          return
        }
        if (featureMatch && request.method === 'GET') {
          const { detail } = await loadFeatureDetail({
            root: props.root,
            featureId: featureMatch[1],
            includeRepository: true,
          })
          sendJson({ response, status: 200, body: { feature: detail } })
          return
        }

        // The feature chat's pinned checklist: task ids, titles, and effective status only.
        const featureTasksMatch = url.pathname.match(
          /^\/api\/features\/([a-z0-9-]+)\/tasks$/,
        )
        if (featureTasksMatch && request.method === 'GET') {
          const { detail } = await loadFeatureDetail({
            root: props.root,
            featureId: featureTasksMatch[1],
            includeRepository: false,
          })
          sendJson({
            response,
            status: 200,
            body: {
              tasks: detail.tasks.map((task) => ({
                id: task.task.id,
                title: task.task.title,
                status: task.effectiveStatus,
              })),
            },
          })
          return
        }

        const planDiffMatch = url.pathname.match(
          /^\/api\/features\/([a-z0-9-]+)\/plan-diff$/,
        )
        if (planDiffMatch && request.method === 'GET') {
          const bundle = await loadFeatureBundle({
            root: props.root,
            featureId: planDiffMatch[1],
          })
          const latestApproval = [...bundle.state.plan.approvals].sort((left, right) =>
            right.approvedAt.localeCompare(left.approvedAt),
          )[0]
          const diff = await readFeaturePlanDiff({
            root: props.root,
            featureId: planDiffMatch[1],
            approvedAt: latestApproval?.approvedAt,
          })
          sendJson({
            response,
            status: 200,
            body: {
              featureId: planDiffMatch[1],
              approvedAt: latestApproval?.approvedAt ?? null,
              ...diff,
            },
          })
          return
        }

        const historyMatch = url.pathname.match(
          /^\/api\/features\/([a-z0-9-]+)\/history$/,
        )
        if (historyMatch && request.method === 'GET') {
          const bundle = await loadFeatureBundle({
            root: props.root,
            featureId: historyMatch[1],
          })
          const history = await readFeatureHistory({
            root: props.root,
            featureId: historyMatch[1],
          })
          sendJson({
            response,
            status: 200,
            body: {
              ...history,
              featureTitle: bundle.feature.title,
              currentPlanVersion: bundle.planVersion,
            },
          })
          return
        }

        const architectureMatch = url.pathname.match(
          /^\/api\/features\/([a-z0-9-]+)\/architecture$/,
        )
        if (architectureMatch && request.method === 'GET') {
          const { detail } = await loadFeatureDetail({
            root: props.root,
            featureId: architectureMatch[1],
            includeRepository: true,
          })
          sendJson({
            response,
            status: 200,
            body: {
              featureId: detail.summary.id,
              planVersion: detail.planVersion,
              repository: detail.repository ?? null,
            },
          })
          return
        }

        const contextMatch = url.pathname.match(
          /^\/api\/features\/([a-z0-9-]+)\/tasks\/(T-\d{2,})\/context$/,
        )
        if (contextMatch && request.method === 'GET') {
          const bundle = await loadFeatureBundle({
            root: props.root,
            featureId: contextMatch[1],
          })
          const { context } = buildTaskContext({
            feature: bundle.feature,
            state: bundle.state,
            planVersion: bundle.planVersion,
            taskId: contextMatch[2],
          })
          sendJson({ response, status: 200, body: { context } })
          return
        }

        const planApprovalMatch = url.pathname.match(
          /^\/api\/features\/([a-z0-9-]+)\/approve$/,
        )
        if (planApprovalMatch && request.method === 'POST') {
          const parsed = planApprovalBodySchema.safeParse(await readBody({ request }))
          if (!parsed.success) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: `Approval request failed validation: ${parsed.error.issues
                .map((issue) => `${issue.path.map(String).join('.')}: ${issue.message}`)
                .join('; ')}`,
            })
          }
          const bundle = await loadFeatureBundle({
            root: props.root,
            featureId: planApprovalMatch[1],
          })
          const { detail: approvalDetail } = await loadFeatureDetail({
            root: props.root,
            featureId: planApprovalMatch[1],
            includeRepository: true,
          })
          const repositoryFindings = approvalDetail.validation.findings.filter(
            (finding) => finding.source === 'repository',
          )
          const mutated = await mutateFeatureState({
            activityRoot: props.root,
            featureId: bundle.feature.id,
            stateFile: bundle.stateFile,
            mutate: (state) => {
              const result = approvePlan({
                feature: bundle.feature,
                state,
                planVersion: bundle.planVersion,
                approvedBy: parsed.data.approvedBy,
                ...(parsed.data.note ? { note: parsed.data.note } : {}),
                acknowledgedAssumptionIds: parsed.data.acknowledgedAssumptionIds,
                checklist: parsed.data.checklist,
                approveRubrics: parsed.data.approveRubrics,
                additionalFindings: repositoryFindings,
              })
              return { state: result.state, result }
            },
          })
          sendJson({
            response,
            status: 200,
            body: {
              featureId: bundle.feature.id,
              planVersion: mutated.result.approval.planVersion,
              approval: mutated.result.approval,
              rubricApprovals: mutated.result.rubricApprovals,
              revision: mutated.state.revision,
            },
          })
          return
        }

        const questionMatch = url.pathname.match(
          /^\/api\/features\/([a-z0-9-]+)\/questions\/(Q-\d{2,})\/(answer|remove)$/,
        )
        if (questionMatch && request.method === 'POST') {
          const action = questionMatch[3]
          const body = await readBody({ request })
          const parsed =
            action === 'remove'
              ? questionRemoveBodySchema.safeParse(body)
              : questionAnswerBodySchema.safeParse(body)
          if (!parsed.success) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Question changes require confirmHuman: true and valid fields.',
            })
          }
          const featureId = questionMatch[1]
          const questionId = questionMatch[2]
          if (action === 'remove') {
            const removedBy =
              (parsed.data as { removedBy?: string }).removedBy?.trim() || 'human'
            const result = await removeOpenQuestion({
              root: props.root,
              featureId,
              questionId,
              removedBy,
            })
            sendJson({
              response,
              status: 200,
              body: {
                featureId,
                planVersion: result.planVersion,
                questions: result.questions,
              },
            })
            return
          }
          const data = parsed.data as { answer: string; resolvedBy: string }
          const result = await answerOpenQuestion({
            root: props.root,
            featureId,
            questionId,
            answer: data.answer,
            resolvedBy: data.resolvedBy,
          })
          sendJson({
            response,
            status: 200,
            body: {
              featureId,
              planVersion: result.planVersion,
              questions: result.questions,
            },
          })
          return
        }

        const sectionApprovalMatch = url.pathname.match(
          /^\/api\/features\/([a-z0-9-]+)\/sections\/(summary|flow|architecture|tasks|evals)\/(approve|revoke)$/,
        )
        if (sectionApprovalMatch && request.method === 'POST') {
          const action = sectionApprovalMatch[3]
          const body = await readBody({ request })
          const parsed =
            action === 'revoke'
              ? sectionRevokeBodySchema.safeParse(body)
              : sectionApprovalBodySchema.safeParse(body)
          if (!parsed.success) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message:
                'Section approval requires confirmHuman: true and an approver name.',
            })
          }
          const bundle = await loadFeatureBundle({
            root: props.root,
            featureId: sectionApprovalMatch[1],
          })
          const section = sectionApprovalMatch[2] as
            | 'summary'
            | 'flow'
            | 'architecture'
            | 'tasks'
            | 'evals'
          const approvedBy =
            action === 'approve' && 'approvedBy' in parsed.data
              ? String(parsed.data.approvedBy)
              : undefined
          const note =
            action === 'approve' && 'note' in parsed.data
              ? String(parsed.data.note)
              : undefined
          const mutated = await mutateFeatureState({
            activityRoot: props.root,
            featureId: bundle.feature.id,
            stateFile: bundle.stateFile,
            mutate: (
              state,
            ): {
              state: FeatureState
              result: { approval?: SectionApproval; revoked: boolean }
            } => {
              if (action === 'revoke') {
                const result = revokeSection({
                  state,
                  planVersion: bundle.planVersion,
                  section,
                })
                return { state: result.state, result: { revoked: result.revoked } }
              }
              const result = approveSection({
                state,
                planVersion: bundle.planVersion,
                section,
                approvedBy: approvedBy ?? '',
                ...(note ? { note } : {}),
              })
              return {
                state: result.state,
                result: { approval: result.approval, revoked: false },
              }
            },
          })
          sendJson({
            response,
            status: 200,
            body: {
              featureId: bundle.feature.id,
              result: mutated.result,
              revision: mutated.state.revision,
            },
          })
          return
        }

        const rubricRevokeMatch = url.pathname.match(
          /^\/api\/features\/([a-z0-9-]+)\/rubrics\/revoke$/,
        )
        if (rubricRevokeMatch && request.method === 'POST') {
          const parsed = sectionRevokeBodySchema.safeParse(await readBody({ request }))
          if (!parsed.success) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Rubric revocation requires confirmHuman: true.',
            })
          }
          const bundle = await loadFeatureBundle({
            root: props.root,
            featureId: rubricRevokeMatch[1],
          })
          const mutated = await mutateFeatureState({
            activityRoot: props.root,
            featureId: bundle.feature.id,
            stateFile: bundle.stateFile,
            mutate: (state) => {
              const result = revokeCurrentRubricApprovals({
                feature: bundle.feature,
                state,
              })
              return { state: result.state, result: result.revoked }
            },
          })
          sendJson({
            response,
            status: 200,
            body: { revoked: mutated.result, revision: mutated.state.revision },
          })
          return
        }

        const rubricApprovalMatch = url.pathname.match(
          /^\/api\/features\/([a-z0-9-]+)\/rubrics\/(RUB-\d{2,})\/approve$/,
        )
        if (rubricApprovalMatch && request.method === 'POST') {
          const parsed = rubricApprovalBodySchema.safeParse(await readBody({ request }))
          if (!parsed.success) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message:
                'Rubric approval requires confirmHuman: true and an approver name.',
            })
          }
          const bundle = await loadFeatureBundle({
            root: props.root,
            featureId: rubricApprovalMatch[1],
          })
          const mutated = await mutateFeatureState({
            activityRoot: props.root,
            featureId: bundle.feature.id,
            stateFile: bundle.stateFile,
            mutate: (state) => {
              const result = approveRubric({
                feature: bundle.feature,
                state,
                planVersion: bundle.planVersion,
                rubricId: rubricApprovalMatch[2],
                approvedBy: parsed.data.approvedBy,
                ...(parsed.data.note ? { note: parsed.data.note } : {}),
              })
              return { state: result.state, result: result.approval }
            },
          })
          sendJson({
            response,
            status: 200,
            body: {
              featureId: bundle.feature.id,
              approval: mutated.result,
              revision: mutated.state.revision,
            },
          })
          return
        }

        const renameMatch = url.pathname.match(/^\/api\/features\/([a-z0-9-]+)\/title$/)
        if (renameMatch && request.method === 'POST') {
          const parsed = renameFeatureBodySchema.safeParse(await readBody({ request }))
          if (!parsed.success) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'A feature title under 160 characters is required.',
            })
          }
          const result = await renameFeature({
            root: props.root,
            featureId: renameMatch[1],
            title: parsed.data.title,
          })
          sendJson({ response, status: 200, body: result })
          return
        }

        const decisionDraftCreateMatch = url.pathname.match(
          /^\/api\/features\/([a-z0-9-]+)\/decision-drafts$/,
        )
        if (decisionDraftCreateMatch && request.method === 'POST') {
          const rawBody = await readBody({ request })
          const body = (
            typeof rawBody === 'object' && rawBody !== null ? rawBody : {}
          ) as Record<string, unknown>
          const authoredBy =
            typeof body.authoredBy === 'string' && body.authoredBy.trim()
              ? body.authoredBy.trim()
              : 'human'
          const parsed = decisionDraftCreateBodySchema.safeParse(body)
          if (!parsed.success) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: `Decision draft is invalid: ${parsed.error.issues
                .map((issue) => `${issue.path.join('.') || 'input'} ${issue.message}`)
                .join('; ')}`,
            })
          }
          const { authoredBy: _authoredBy, ...input } = parsed.data
          const bundle = await loadFeatureBundle({
            root: props.root,
            featureId: decisionDraftCreateMatch[1],
          })
          const mutated = await mutateFeatureState({
            activityRoot: props.root,
            featureId: bundle.feature.id,
            stateFile: bundle.stateFile,
            mutate: (state) => {
              const result = proposeDecisionDraft({
                feature: bundle.feature,
                state,
                input,
                author: { type: 'human', id: authoredBy },
                planVersion: bundle.planVersion,
              })
              return { state: result.state, result: result.draft }
            },
          })
          const impact = previewPlanImpact({
            feature: bundle.feature,
            state: { ...bundle.state, decisions: mutated.state.decisions },
            draft: mutated.result,
          })
          sendJson({
            response,
            status: 200,
            body: {
              featureId: bundle.feature.id,
              draft: mutated.result,
              planImpact: impact,
              revision: mutated.state.revision,
            },
          })
          return
        }

        const decisionDraftActionMatch = url.pathname.match(
          /^\/api\/features\/([a-z0-9-]+)\/decision-drafts\/(D-\d{2,})\/(accept|reject)$/,
        )
        if (decisionDraftActionMatch && request.method === 'POST') {
          const featureId = decisionDraftActionMatch[1]
          const draftId = decisionDraftActionMatch[2]
          const action = decisionDraftActionMatch[3]
          if (action === 'accept') {
            const parsed = decisionDraftAcceptBodySchema.safeParse(
              await readBody({ request }),
            )
            if (!parsed.success) {
              throw new AgentCenterError({
                code: ERROR_CODES.invalidArguments,
                message:
                  'Accepting a draft requires confirmHuman: true and an acceptor name.',
              })
            }
            const result = await acceptDecisionDraft({
              root: props.root,
              featureId,
              draftId,
              acceptedBy: parsed.data.acceptedBy,
              approve: parsed.data.approve === true,
              ...(parsed.data.note ? { note: parsed.data.note } : {}),
            })
            sendJson({ response, status: 200, body: result })
            return
          }
          const parsed = decisionDraftRejectBodySchema.safeParse(
            await readBody({ request }),
          )
          if (!parsed.success) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message:
                'Rejecting a draft requires confirmHuman: true and a reviewer name.',
            })
          }
          const bundle = await loadFeatureBundle({ root: props.root, featureId })
          const mutated = await mutateFeatureState({
            activityRoot: props.root,
            featureId,
            stateFile: bundle.stateFile,
            mutate: (state) => {
              const result = rejectDecisionDraft({
                state,
                draftId,
                reviewedBy: parsed.data.reviewedBy,
                ...(parsed.data.note ? { note: parsed.data.note } : {}),
              })
              return { state: result.state, result: result.draft }
            },
          })
          sendJson({
            response,
            status: 200,
            body: { featureId, draft: mutated.result, revision: mutated.state.revision },
          })
          return
        }

        const approvalSummaryMatch = url.pathname.match(
          /^\/api\/features\/([a-z0-9-]+)\/approval$/,
        )
        if (approvalSummaryMatch && request.method === 'GET') {
          const bundle = await loadFeatureBundle({
            root: props.root,
            featureId: approvalSummaryMatch[1],
          })
          const approval = resolvePlanApproval({
            planVersion: bundle.planVersion,
            approvals: bundle.state.plan.approvals,
            sectionApprovals: bundle.state.sectionApprovals,
          })
          const latestApproval = [...bundle.state.plan.approvals].sort((left, right) =>
            right.approvedAt.localeCompare(left.approvedAt),
          )[0]
          const changedSections = approval.stale
            ? changedPlanSections({
                feature: bundle.feature,
                snapshot: latestApproval?.planSnapshot,
              })
            : []
          sendJson({
            response,
            status: 200,
            body: {
              featureId: bundle.feature.id,
              planVersion: bundle.planVersion,
              approved: approval.approved,
              stale: approval.stale,
              changedSections,
              approvedBy: approval.currentApproval?.approvedBy ?? null,
              approvedAt: approval.currentApproval?.approvedAt ?? null,
              openDrafts: bundle.state.decisions.drafts.filter(
                (draft) => draft.status === 'draft',
              ).length,
            },
          })
          return
        }

        const decisionApprovalMatch = url.pathname.match(
          /^\/api\/features\/([a-z0-9-]+)\/decisions\/(D-\d{2,})\/approve$/,
        )
        if (decisionApprovalMatch && request.method === 'POST') {
          const parsed = decisionApprovalBodySchema.safeParse(await readBody({ request }))
          if (!parsed.success) {
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message:
                'Decision approval requires confirmHuman: true and an approver name.',
            })
          }
          const bundle = await loadFeatureBundle({
            root: props.root,
            featureId: decisionApprovalMatch[1],
          })
          const mutated = await mutateFeatureState({
            activityRoot: props.root,
            featureId: bundle.feature.id,
            stateFile: bundle.stateFile,
            mutate: (state) => {
              const result = approveDecision({
                feature: bundle.feature,
                state,
                decisionId: decisionApprovalMatch[2],
                approvedBy: parsed.data.approvedBy,
                ...(parsed.data.note ? { note: parsed.data.note } : {}),
              })
              return { state: result.state, result: result.approval }
            },
          })
          sendJson({
            response,
            status: 200,
            body: {
              featureId: bundle.feature.id,
              approval: mutated.result,
              revision: mutated.state.revision,
            },
          })
          return
        }

        sendJson({
          response,
          status: 404,
          body: { error: { code: 'E_NOT_FOUND', message: 'Unknown API route.' } },
        })
      } catch (error) {
        sendError({ response, error })
      }
    })
  }

  const bindAgentCenterUrl = (options: {
    server: {
      address: () => string | { port: number } | null
      once: (event: 'listening', callback: () => void) => unknown
    } | null
    port?: number
  }) => {
    const update = () => {
      const address = options.server?.address()
      const port = typeof address === 'object' && address ? address.port : options.port
      if (port) process.env.AGENT_CENTER_URL = `http://127.0.0.1:${port}`
    }
    update()
    options.server?.once('listening', update)
  }
  const startPreview = (options: PreviewApiOptions): void => {
    bindAgentCenterUrl({
      server: options.server.httpServer,
      port: options.server.config.preview.port,
    })
    attach(options.mount)
    const publishing = schedulePublishingWorker({ root: props.root })
    const activityReconciliation = scheduleActivityReconciliation({
      root: props.root,
      initialDelayMs: 750,
    })
    watchProjectFiles(activityReconciliation.changed)
    let closed = false
    void (async () => {
      const resolved = await resolveFeaturesRoot({ root: props.root }).catch(() => null)
      if (closed || !resolved) return
      const config = await readProjectConfig({ root: props.root }).catch(() => null)
      await ensureProjectSchemaPackage({
        root: props.root,
        configFile: config?.file ? resolve(props.root, config.file) : null,
        featuresDirectory: resolved.featuresRoot,
        sourceDirectory: schemasPackageDirectory,
      }).catch(() => null)
      const info = await stat(resolved.featuresRoot).catch(() => null)
      if (closed || !info?.isDirectory()) return
      watcher = watch(resolved.featuresRoot, { recursive: true }, (_event, filename) => {
        if (!filename) return
        scheduleBroadcast(filename)
        activityReconciliation.changed(resolve(resolved.featuresRoot, filename))
      })
      watcher.on('error', () => undefined)
    })().catch(() => undefined)
    options.server.httpServer.on('close', () => {
      closed = true
      publishing.stop()
      activityReconciliation.stop()
      closeWatcher()
      previews.close()
      devServers.close()
      electronPreviews.close()
      runner.close()
      conversationRunner.close()
    })
  }
  return {
    name: 'agent-center-api',
    async configureServer(server) {
      bindAgentCenterUrl({ server: server.httpServer, port: server.config.server.port })
      attach((handle) => server.middlewares.use(handle))
      const publishing = schedulePublishingWorker({ root: props.root })
      const activityReconciliation = scheduleActivityReconciliation({ root: props.root })
      const resolved = await resolveFeaturesRoot({ root: props.root }).catch(() => null)
      const featuresRoot = resolved?.featuresRoot
      const config = await readProjectConfig({ root: props.root }).catch(() => null)
      const configFile = config?.file
      const configPath = configFile
        ? await realpath(resolve(props.root, configFile)).catch(() =>
            resolve(props.root, configFile),
          )
        : undefined
      await ensureProjectSchemaPackage({
        root: props.root,
        configFile: configPath ?? null,
        featuresDirectory: resolved?.featuresRoot ?? null,
        sourceDirectory: schemasPackageDirectory,
      }).catch(() => null)
      const conversationDirectory = resolve(props.root, '.agent-center/conversations')
      server.watcher.add(conversationDirectory)
      if (featuresRoot) server.watcher.add(featuresRoot)
      if (configPath) server.watcher.add(configPath)
      const onChange = (path: string): void => {
        const normalized = resolve(path)
        if (
          (normalized.startsWith(`${conversationDirectory}${sep}`) &&
            normalized.endsWith('.json')) ||
          (featuresRoot &&
            normalized.startsWith(`${featuresRoot}${sep}`) &&
            (normalized.endsWith(`${sep}state.json`) || normalized.endsWith('.ts')))
        )
          activityReconciliation.changed(normalized)
        if (configPath && normalized === configPath) {
          clearProjectConfigCache({ root: props.root })
          scheduleBroadcast(path)
          return
        }
        if (
          featuresRoot &&
          (normalized === featuresRoot || normalized.startsWith(`${featuresRoot}${sep}`))
        )
          scheduleBroadcast(path)
      }
      server.watcher.on('all', (_event, path) => onChange(path))
      watchProjectFiles(activityReconciliation.changed)
      server.httpServer?.on('close', () => {
        publishing.stop()
        activityReconciliation.stop()
        closeWatcher()
        previews.close()
        devServers.close()
        electronPreviews.close()
        runner.close()
        conversationRunner.close()
      })
    },
    startPreview,
    configurePreviewServer(server) {
      startPreview({ server, mount: (handle) => server.middlewares.use(handle) })
    },
  }
}
