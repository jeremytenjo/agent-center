import { resolveHighRiskPaths } from '../../../../core/tasks/deriveTaskRisk/deriveTaskRisk'
import { createReadStream } from 'node:fs'
import { realpath, stat } from 'node:fs/promises'
import { extname, isAbsolute, relative, sep } from 'node:path'
import { z } from 'zod'
import { archiveFeature } from '../../../../core/features/archiveFeature/archiveFeature'
import { unarchiveFeature } from '../../../../core/features/unarchiveFeature/unarchiveFeature'
import { readFeatureHistory } from '../../../../core/history/readFeatureHistory/readFeatureHistory'
import { readFeaturePlanDiff } from '../../../../core/history/readFeaturePlanDiff/readFeaturePlanDiff'
import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import { loadFeatureBundle } from '../../../../core/features/loadFeatureBundle/loadFeatureBundle'
import { createFeatureDraft } from '../../../../core/features/createFeatureDraft/createFeatureDraft'
import { removeFeature } from '../../../../core/features/removeFeature/removeFeature'
import { inspectFeatureRemoval } from '../../../../core/features/inspectFeatureRemoval/inspectFeatureRemoval'
import { setFeaturePinned } from '../../../../core/features/setFeaturePinned/setFeaturePinned'
import { loadFeatureDetail } from '../../../../core/features/loadFeatureDetail/loadFeatureDetail'
import { listFeatures } from '../../../../core/features/listFeatures/listFeatures'
import { listAgentModelSettings } from '../../../../core/agents/agentModelSettings/agentModelSettings'
import {
  createFeatureAgent,
  listFeatureAgents,
} from '../../../../core/agents/featureAgents/featureAgents'
import { buildTaskContext } from '../../../../core/context/buildTaskContext/buildTaskContext'
import { resolveRepositoryPath } from '../../../../core/repositories/repositoryScanner/scanRepository/scanRepository'
import { readBody, sendJson } from '../../http/http'
import type { Route } from '../../routeContext/routeContext'

const removeFeatureBodySchema = z
  .object({
    confirm: z.literal(true),
    featureId: z.string(),
    revision: z.string().length(64),
  })
  .strict()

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

export const featureRoutes: Route[] = [
  {
    method: 'GET',
    path: /^\/api\/features\/([a-z0-9-]+)\/evidence\/((?:P?RUN)-[A-Za-z0-9-]+)\/(EV-\d{2,})$/,
    handle: async ({ request, response, options, match: evidenceMedia }) => {
      const bundle = await loadFeatureBundle({
        root: options.root,
        featureId: evidenceMedia[1],
      })
      const run = [...bundle.state.evaluationRuns, ...bundle.state.productionRuns].find(
        (item) => item.runId === evidenceMedia[2],
      )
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
      const root = await realpath(options.root)
      const path = isAbsolute(evidence.path)
        ? relative(options.root, evidence.path)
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
    },
  },
  {
    method: 'POST',
    path: '/api/features',
    handle: async ({ request, response, options, runner }) => {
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
        root: options.root,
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
          const settings = await listAgentModelSettings({ root: options.root })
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
            root: options.root,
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
              featurePath: relative(options.root, created.featureDirectory)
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
    },
  },
  {
    method: 'POST',
    path: /^\/api\/features\/([a-z0-9-]+)\/(archive|unarchive)$/,
    handle: async ({ request, response, options, match: archiveRoute }) => {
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
              root: options.root,
              featureId: archiveRoute[1]!,
              by: parsed.data.by,
              reason: parsed.data.reason,
            })
          : await unarchiveFeature({
              root: options.root,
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
    },
  },
  {
    method: 'GET',
    path: '/api/features',
    handle: async ({ response, url, options }) => {
      const result = await listFeatures({
        root: options.root,
        includeArchived: url.searchParams.get('includeArchived') === 'true',
      })
      sendJson({ response, status: 200, body: result })
    },
  },
  {
    method: 'POST',
    path: /^\/api\/features\/([a-z0-9-]+)\/pin$/,
    handle: async ({ request, response, options, match: featurePinMatch }) => {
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
          root: options.root,
          featureId: featurePinMatch[1],
          pinned: parsed.data.pinned,
        }),
      })
    },
  },
  {
    method: 'GET',
    path: /^\/api\/features\/([a-z0-9-]+)\/removal-preview$/,
    handle: async ({ response, options, match: removalPreview }) => {
      const inspection = await inspectFeatureRemoval({
        root: options.root,
        featureId: removalPreview[1],
      })
      sendJson({ response, status: 200, body: inspection })
    },
  },
  {
    method: 'DELETE',
    path: /^\/api\/features\/([a-z0-9-]+)$/,
    handle: async ({
      request,
      response,
      options,
      previews,
      workspaces,
      devServers,
      runner,
      match: featureMatch,
    }) => {
      const parsed = removeFeatureBodySchema.safeParse(await readBody({ request }))
      if (!parsed.success || parsed.data.featureId !== featureMatch[1]) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message:
            'Removing a feature requires confirm: true and the matching featureId.',
        })
      }
      const inspection = await inspectFeatureRemoval({
        root: options.root,
        featureId: featureMatch[1],
      })
      if (inspection.revision !== parsed.data.revision)
        throw new AgentCenterError({
          code: ERROR_CODES.conflict,
          message:
            'The feature worktrees or branches changed. Review the updated removal details.',
        })
      const agents = await listFeatureAgents({
        root: options.root,
        featureId: featureMatch[1],
      })
      for (const agent of agents.agents) {
        if (agent.workingSince)
          await runner.stopAgent({ featureId: featureMatch[1], agentId: agent.id })
        previews.stop({ key: `feature:${featureMatch[1]}:${agent.id}` })
      }
      for (const workspace of inspection.worktrees) {
        await devServers.stop(workspace.id)
        options.terminalLifecycle?.stopWorkspace?.(
          await workspaces.resolveRoot(workspace.id),
        )
      }
      const removed = await removeFeature({
        root: options.root,
        featureId: featureMatch[1],
        expectedRevision: inspection.revision,
      })
      sendJson({ response, status: 200, body: removed })
    },
  },
  {
    method: 'GET',
    path: /^\/api\/features\/([a-z0-9-]+)$/,
    handle: async ({ response, options, match: featureMatch }) => {
      const { detail } = await loadFeatureDetail({
        root: options.root,
        featureId: featureMatch[1],
        includeRepository: true,
      })
      sendJson({ response, status: 200, body: { feature: detail } })
    },
  },
  // The feature chat's pinned checklist: task ids, titles, and effective status only.
  {
    method: 'GET',
    path: /^\/api\/features\/([a-z0-9-]+)\/tasks$/,
    handle: async ({ response, options, match: featureTasksMatch }) => {
      const { detail } = await loadFeatureDetail({
        root: options.root,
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
    },
  },
  {
    method: 'GET',
    path: /^\/api\/features\/([a-z0-9-]+)\/plan-diff$/,
    handle: async ({ response, options, match: planDiffMatch }) => {
      const bundle = await loadFeatureBundle({
        root: options.root,
        featureId: planDiffMatch[1],
      })
      const latestApproval = [...bundle.state.plan.approvals].sort((left, right) =>
        right.approvedAt.localeCompare(left.approvedAt),
      )[0]
      const diff = await readFeaturePlanDiff({
        root: options.root,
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
    },
  },
  {
    method: 'GET',
    path: /^\/api\/features\/([a-z0-9-]+)\/history$/,
    handle: async ({ response, options, match: historyMatch }) => {
      const bundle = await loadFeatureBundle({
        root: options.root,
        featureId: historyMatch[1],
      })
      const history = await readFeatureHistory({
        root: options.root,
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
    },
  },
  {
    method: 'GET',
    path: /^\/api\/features\/([a-z0-9-]+)\/architecture$/,
    handle: async ({ response, options, match: architectureMatch }) => {
      const { detail } = await loadFeatureDetail({
        root: options.root,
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
    },
  },
  {
    method: 'GET',
    path: /^\/api\/features\/([a-z0-9-]+)\/tasks\/(T-\d{2,})\/context$/,
    handle: async ({ response, options, match: contextMatch }) => {
      const bundle = await loadFeatureBundle({
        root: options.root,
        featureId: contextMatch[1],
      })
      const { context } = buildTaskContext({
        feature: bundle.feature,
        state: bundle.state,
        planVersion: bundle.planVersion,
        taskId: contextMatch[2],
        highRiskPaths: await resolveHighRiskPaths({ root: options.root }),
      })
      sendJson({ response, status: 200, body: { context } })
    },
  },
]
