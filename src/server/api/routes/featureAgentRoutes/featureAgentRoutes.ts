import { resolveFeaturesRoot } from '../../../../core/repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import { maxAttachmentRequestBytes } from '../../../../modules/conversations/core/chatAttachments/chatAttachments'
import { createReadStream } from 'node:fs'
import { readdir, realpath, stat } from 'node:fs/promises'
import { basename, extname, isAbsolute, join, relative } from 'node:path'
import { z } from 'zod'
import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import { resolveAgentModelConfig } from '../../../../core/agents/agentModelSettings/agentModelSettings'
import { ensureAgentWorktree } from '../../../../core/agents/agentWorktrees/agentWorktrees'
import {
  createFeatureAgent,
  listFeatureAgents,
  markFeatureAgentRead,
  markFeatureAgentUnread,
  renameFeatureAgent,
  setActiveFeatureAgent,
  setFeatureAgentArchived,
  setFeatureAgentEffort,
  setFeatureAgentPinned,
} from '../../../../core/agents/featureAgents/featureAgents'
import { readBody, sendJson } from '../../http/http'
import { handleSourceControl } from '../../handleSourceControl/handleSourceControl'
import { nextRoute, type Route } from '../../routeContext/routeContext'

export const featureAgentRoutes: Route[] = [
  {
    method: 'GET',
    path: /^\/api\/features\/([a-z0-9-]+)\/chat-agents$/,
    handle: async ({ response, options, match: featureAgentList }) => {
      sendJson({
        response,
        status: 200,
        body: await listFeatureAgents({
          root: options.root,
          featureId: featureAgentList[1],
        }),
      })
    },
  },
  {
    method: 'POST',
    path: /^\/api\/features\/([a-z0-9-]+)\/chat-agents$/,
    handle: async ({ request, response, options, match: featureAgentList }) => {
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
          root: options.root,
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
            root: options.root,
            featureId: featureAgentList[1],
            input: parsed.data,
          }),
        })
      } catch (error) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: error instanceof Error ? error.message : 'Could not create the agent.',
        })
      }
    },
  },
  {
    method: 'POST',
    path: /^\/api\/features\/([a-z0-9-]+)\/chat-agents\/(agent-[a-z0-9-]+)\/questions\/([^/]+)$/,
    handle: async ({ request, response, runner, match: questionRoute }) => {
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
    },
  },
  {
    method: 'POST',
    path: /^\/api\/features\/([a-z0-9-]+)\/chat-agents\/(agent-[a-z0-9-]+)\/approvals\/([^/]+)$/,
    handle: async ({ request, response, runner, match: approvalRoute }) => {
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
    },
  },
  {
    path: /^\/api\/features\/([a-z0-9-]+)\/chat-agents\/(agent-[a-z0-9-]+)(\/conversation|\/messages|\/model|\/active|\/inbox|\/effort)?$/,
    handle: async ({
      request,
      response,
      options,
      previews,
      runner,
      match: featureAgentRoute,
    }) => {
      const [, featureId, agentId, action] = featureAgentRoute
      const knownAgents = await listFeatureAgents({ root: options.root, featureId })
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
              root: options.root,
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
              root: options.root,
              featureId,
              agentId,
            }),
          })
        } catch (error) {
          throw new AgentCenterError({
            code: ERROR_CODES.invalidArguments,
            message: error instanceof Error ? error.message : 'Could not switch agents.',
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
            root: options.root,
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
              root: options.root,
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
            action: z.enum(['read', 'unread', 'pin', 'unpin', 'archive', 'unarchive']),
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
            await markFeatureAgentRead({ root: options.root, featureId, agentId })
          else if (parsed.data.action === 'unread')
            await markFeatureAgentUnread({ root: options.root, featureId, agentId })
          else if (parsed.data.action === 'pin' || parsed.data.action === 'unpin')
            await setFeatureAgentPinned({
              root: options.root,
              featureId,
              agentId,
              pinned: parsed.data.action === 'pin',
            })
          else
            await setFeatureAgentArchived({
              root: options.root,
              featureId,
              agentId,
              archived: parsed.data.action === 'archive',
            })
          sendJson({
            response,
            status: 200,
            body: await listFeatureAgents({ root: options.root, featureId }),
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
          root: options.root,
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
                    data: z.string(),
                  })
                  .strict(),
              )
              .optional(),
            model: z.string().min(1).max(80).optional(),
          })
          .strict()
          .safeParse(await readBody({ request, maxBytes: maxAttachmentRequestBytes }))
        if (!parsed.success || (!parsed.data.message && !parsed.data.attachments?.length))
          throw new AgentCenterError({
            code: ERROR_CODES.invalidArguments,
            message: 'Provide a message or attachments within the size limit.',
          })
        const model = parsed.data.model
          ? await resolveAgentModelConfig({
              root: options.root,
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
      // No action here answers this method: a later route may.
      return nextRoute
    },
  },
  {
    method: 'GET',
    path: /^\/api\/features\/([a-z0-9-]+)\/agent(\/messages)?$/,
    when: ({ match: featureAgent }) => !featureAgent[2],
    handle: async ({ response, runner, match: featureAgent }) => {
      sendJson({
        response,
        status: 200,
        body: await runner.inspectFeature({ featureId: featureAgent[1] }),
      })
    },
  },
  {
    method: 'GET',
    path: /^\/api\/features\/([a-z0-9-]+)\/agents\/([a-f0-9-]{36})(\/messages)?$/,
    when: ({ match: agentRun }) => !agentRun[3],
    handle: async ({ response, runner, match: agentRun }) => {
      const result = await runner.inspect({
        featureId: agentRun[1],
        runId: agentRun[2],
      })
      sendJson({ response, status: 200, body: result })
    },
  },
  {
    method: 'POST',
    path: /^\/api\/features\/([a-z0-9-]+)\/agent\/model$/,
    handle: async ({ request, response, options, runner, match: agentModel }) => {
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
        root: options.root,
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
          message: error instanceof Error ? error.message : 'Could not change the model.',
        })
      }
    },
  },
  {
    method: 'POST',
    // A message to the feature agent, or to one of its runs.
    path: /^\/api\/features\/[a-z0-9-]+\/(?:agent|agents\/[a-f0-9-]{36})\/messages$/,
    handle: async ({ request, response, url, options, runner }) => {
      const featureAgent = url.pathname.match(
        /^\/api\/features\/([a-z0-9-]+)\/agent(\/messages)?$/,
      )
      const agentRun = url.pathname.match(
        /^\/api\/features\/([a-z0-9-]+)\/agents\/([a-f0-9-]{36})(\/messages)?$/,
      )
      const parsed = z
        .object({
          message: z.string().trim().max(12000),
          attachments: z
            .array(
              z
                .object({
                  name: z.string().min(1).max(255),
                  data: z.string(),
                })
                .strict(),
            )
            .optional(),
          model: z.string().min(1).max(80).optional(),
        })
        .strict()
        .safeParse(await readBody({ request, maxBytes: maxAttachmentRequestBytes }))
      if (!parsed.success || (!parsed.data.message && !parsed.data.attachments?.length))
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Provide a message or attachments within the size limit.',
        })
      const model = parsed.data.model
        ? await resolveAgentModelConfig({
            root: options.root,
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
    },
  },
  {
    method: 'POST',
    path: /^\/api\/features\/([a-z0-9-]+)\/chat-agents\/(agent-[a-z0-9-]+)\/stop$/,
    handle: async ({ response, runner, match: stopAgentRoute }) => {
      try {
        await runner.stopAgent({
          featureId: stopAgentRoute[1],
          agentId: stopAgentRoute[2],
        })
      } catch (error) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: error instanceof Error ? error.message : 'Could not stop the agent.',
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
    },
  },
  {
    method: 'GET',
    path: /^\/api\/features\/([a-z0-9-]+)\/chat-agents\/(agent-[a-z0-9-]+)\/image$/,
    handle: async ({ response, url, options, match: agentImageRoute }) => {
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
        root: options.root,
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
            root: options.root,
            featureId: imageFeatureId,
            agentId: imageAgentId,
            branch: agent.worktreeBranch,
          })
        : null
      const bases = [worktree?.isolated ? worktree.path : null, options.root].filter(
        (base): base is string => Boolean(base),
      )
      for (const base of bases) {
        const resolved = isAbsolute(requestedPath)
          ? requestedPath
          : join(base, requestedPath)
        const relativePath = relative(base, resolved)
        if (!relativePath || relativePath.startsWith('..') || isAbsolute(relativePath))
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
    },
  },
  {
    method: 'GET',
    path: /^\/api\/features\/([a-z0-9-]+)\/attachments$/,
    handle: async ({ response, url, options, match: attachmentRoute }) => {
      const featureId = attachmentRoute[1]
      const name = basename(url.searchParams.get('name') ?? '')
      if (!name)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Missing attachment name.',
        })
      const { featuresRoot } = await resolveFeaturesRoot({ root: options.root })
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
          if (!file.isFile() || (file.name !== name && !file.name.endsWith(`-${name}`)))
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
    },
  },
  {
    path: /^\/api\/features\/([a-z0-9-]+)\/chat-agents\/(agent-[a-z0-9-]+)\/source-control\/(status|diff|media|generate-message|commit|push|branches|branch|discard)$/,
    handle: async ({ request, response, url, options, match: agentSourceControl }) => {
      const [, sourceFeatureId, sourceAgentId, sourceAction] = agentSourceControl
      const agents = await listFeatureAgents({
        root: options.root,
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
            root: options.root,
            featureId: sourceFeatureId,
            agentId: sourceAgentId,
            branch: agent.worktreeBranch,
          })
        : null
      await handleSourceControl({
        action: sourceAction,
        root: worktree?.isolated ? worktree.path : options.root,
        settingsRoot: options.root,
        request,
        response,
        url,
      })
    },
  },
]
