import type { Route } from '../../../routeContext/routeContext'
import {
  AgentCenterError,
  ERROR_CODES,
} from '../../../../../core/errors/AgentCenterError'
import { listFeatureAgents } from '../../../../../core/agents/featureAgents/featureAgents'
import { ensureAgentWorktree } from '../../../../../core/agents/agentWorktrees/agentWorktrees'
import { isAbsolute, join, relative, extname, basename } from 'node:path'
import { stat, realpath, readdir } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { resolveFeaturesRoot } from '../../../../../core/repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import { handleSourceControl } from '../../../handleSourceControl/handleSourceControl'

export const featureAgentMediaRoutes: Route[] = [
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
