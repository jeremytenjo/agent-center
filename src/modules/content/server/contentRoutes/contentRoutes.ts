import { runDailyContent } from '../dailyContentRuns/dailyContentRuns'
import { timingSafeEqual } from 'node:crypto'
import { PublishingFailure } from '../../core/publishing/publishingAdapters/publishingAdapters'
import { publishingRequest } from '../../core/publishing/publishingRequest/publishingRequest'
import { runPublishingWorker } from '../../core/publishing/runPublishingWorker/runPublishingWorker'
import { autoSchedulePublishingPlan } from '../../core/publishing/autoSchedulePlan/autoSchedulePlan'
import { resolveActivityProject } from '../../../../core/activity/projectActivity/projectActivity'
import { isTrustedHostRequest } from '../../../handoffs/server/handoffRoutes/handoffRoutes'
import { contentGenerationRequest } from '../../core/content/contentGenerationRequest/contentGenerationRequest'
import { knowledgeRequest } from '../../../../core/knowledge/knowledgeRequest/knowledgeRequest'
import { resolveContentProjects } from '../../core/content/resolveContentProjects/resolveContentProjects'
import { serveContentMedia } from '../serveContentMedia/serveContentMedia'
import { runDuePortfolioPublishes } from '../portfolioRuns/portfolioRuns'
import {
  writingRequest,
  writingRequestLimit,
} from '../../core/writing/writingRequest/writingRequest'
import { contentRequest } from '../../core/content/contentRequest/contentRequest'
import { mediaLimit } from '../../core/content/contentRepository/utils/contentMarkdown'
import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import { readBody, sendJson } from '../../../../server/api/http/http'
import type { Route } from '../../../../server/api/routeContext/routeContext'

export const contentRoutes: Route[] = [
  {
    method: 'POST',
    path: '/api/content/generation/scheduled-runs',
    handle: async ({
      request,
      response,
      options,
      publishingHostToken,
      conversationRunner,
    }) => {
      if (!isTrustedHostRequest({ request, hostToken: publishingHostToken }).trusted)
        throw new AgentCenterError({
          code: ERROR_CODES.repositoryBoundary,
          message: 'Only the desktop scheduler generates daily drafts.',
        })
      sendJson({
        response,
        status: 200,
        body: await runDailyContent({ root: options.root, conversationRunner }),
      })
    },
  },
  {
    // Sends this project's due scheduled posts. Only the desktop scheduler
    // calls it; publishing now starts the worker from the publishing request.
    method: 'POST',
    path: '/api/content/publishing/scheduled-runs',
    handle: async ({
      request,
      response,
      options,
      publishingHostToken,
      conversationRunner,
    }) => {
      if (!isTrustedHostRequest({ request, hostToken: publishingHostToken }).trusted)
        throw new AgentCenterError({
          code: ERROR_CODES.repositoryBoundary,
          message: 'Only the Agent Center desktop host sends scheduled posts.',
        })
      const { project } = await resolveActivityProject({ root: options.root })
      const { processed } = await runPublishingWorker({ project })
      const { started } = await runDuePortfolioPublishes({
        root: options.root,
        project,
        conversationRunner,
      })
      sendJson({ response, status: 200, body: { processed, portfolio: started } })
    },
  },
  {
    // Schedules an agent's publishing plan when automatic scheduling is on.
    // Only the desktop scheduler calls it, after the plan file changes.
    method: 'POST',
    path: '/api/content/publishing/scheduled-plan',
    handle: async ({ request, response, options, publishingHostToken }) => {
      if (!isTrustedHostRequest({ request, hostToken: publishingHostToken }).trusted)
        throw new AgentCenterError({
          code: ERROR_CODES.repositoryBoundary,
          message: 'Only the Agent Center desktop host schedules planned posts.',
        })
      const result = await autoSchedulePublishingPlan({ root: options.root })
      sendJson({ response, status: 200, body: result })
    },
  },
  {
    path: [
      '/api/content',
      '/api/content/media',
      '/api/content/publishing',
      '/api/content/generation',
      '/api/writing',
      '/api/knowledge',
    ],
    handle: async ({ request, response, url, options, publishingHostToken }) => {
      const writing = url.pathname === '/api/writing'
      const knowledge = url.pathname === '/api/knowledge'
      const host = request.headers.host ?? ''
      const origin = request.headers.origin
      if (
        !/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host) ||
        !/^(?:127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/.test(
          request.socket.remoteAddress ?? '',
        ) ||
        (origin && origin !== `http://${host}` && origin !== `https://${host}`) ||
        request.headers['sec-fetch-site'] === 'cross-site'
      ) {
        throw new AgentCenterError({
          code: ERROR_CODES.repositoryBoundary,
          message: 'The content and writing APIs require a same-origin loopback request.',
        })
      }
      if (
        url.pathname === '/api/content/media' &&
        ['GET', 'HEAD'].includes(request.method ?? '')
      ) {
        await serveContentMedia({ root: options.root, url, request, response })
        return
      }
      if (request.method !== 'POST') {
        sendJson({
          response,
          status: 405,
          body: { error: { message: 'Use POST for this operation.' } },
        })
        return
      }
      response.setHeader('Cache-Control', 'no-store')
      if (url.pathname === '/api/content/publishing') {
        if (request.headers['content-type']?.split(';')[0] !== 'application/json')
          throw new AgentCenterError({
            code: ERROR_CODES.invalidArguments,
            message: 'Use application/json for publishing.',
          })
        const token = request.headers['x-agent-center-publishing']
        const trusted = Boolean(
          publishingHostToken &&
          typeof token === 'string' &&
          Buffer.byteLength(token) === Buffer.byteLength(publishingHostToken) &&
          timingSafeEqual(Buffer.from(token), Buffer.from(publishingHostToken)),
        )
        const input = await readBody({ request, maxBytes: 512 * 1024 })
        sendJson({
          response,
          status: 200,
          body: await publishingRequest({
            root: options.root,
            request: input,
            trusted,
            describe:
              trusted &&
              request.headers['x-agent-center-publishing-stage'] === 'describe',
          }).catch((error: unknown) => {
            if (error instanceof PublishingFailure)
              throw new AgentCenterError({
                code: ERROR_CODES.validationFailed,
                message: error.message,
              })
            throw error
          }),
        })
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
          body: await contentGenerationRequest({ root: options.root, request: input }),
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
        const root =
          writing && projectId
            ? (await resolveContentProjects({ root: options.root, projectId })).project
                .repositoryRoot
            : options.root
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
          throw new AgentCenterError({
            code: ERROR_CODES.invalidArguments,
            message: 'Upload media as application/octet-stream.',
          })
        const chunks: Buffer[] = []
        let size = 0
        for await (const chunk of request) {
          const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
          size += bytes.length
          if (size > mediaLimit)
            throw new AgentCenterError({
              code: ERROR_CODES.invalidArguments,
              message: 'Media exceeds the 100 MiB limit.',
            })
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
          throw new AgentCenterError({
            code: ERROR_CODES.invalidArguments,
            message: 'Use application/json for content requests.',
          })
        input = await readBody({ request, maxBytes: 6 * 1024 * 1024 })
      }
      sendJson({
        response,
        status: 200,
        body: await contentRequest({ root: options.root, request: input, attachment }),
      })
    },
  },
]
