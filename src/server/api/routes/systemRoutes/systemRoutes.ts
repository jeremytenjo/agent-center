import { getBrowserSuggestions } from '../../../browserSuggestions/browserSuggestions'
import { TerminalProcessNotFoundError } from '../../../terminalPlugin/terminalProcesses/terminalProcesses'
import {
  terminateTerminalProcessSchema,
  terminalProcessesViewSchema,
} from '../../../../schemas/terminalProcess.schema'
import { realpath } from 'node:fs/promises'
import { basename, isAbsolute, join, relative, sep } from 'node:path'
import { z } from 'zod'
import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import { resolveGitIdentity } from '../../../../core/repositories/resolveGitIdentity/resolveGitIdentity'
import {
  closeAllDatabases,
  getDatabase,
} from '../../../../core/database/databaseConnection/databaseConnection'
import { inspectDatabase } from '../../../../core/database/inspectDatabase/inspectDatabase'
import { resolveDatabasePath } from '../../../../core/database/resolveDatabasePath/resolveDatabasePath'
import {
  readComputerUseStatus,
  writeComputerUseSettings,
} from '../../../../core/agents/computerUse/computerUse'
import { updateComputerUseSchema } from '../../../../schemas/computerUse.schema'
import { convertImageToJpeg } from '../../../attachments/convertImageToJpeg/convertImageToJpeg'
import { readBody, sendJson } from '../../http/http'
import type { Route } from '../../routeContext/routeContext'

const agentCenterHome = (): string => process.env.AGENT_CENTER_HOME ?? process.cwd()

const convertImageSchema = z.object({ data: z.base64().min(1) })
const maxConvertImageBytes = 64 * 1024 * 1024

export const systemRoutes: Route[] = [
  {
    method: 'POST',
    path: '/api/attachments/convert-image',
    handle: async ({ request, response }) => {
      const { data } = convertImageSchema.parse(
        await readBody({
          request,
          maxBytes: Math.ceil(maxConvertImageBytes / 3) * 4 + 1024,
        }),
      )
      const jpeg = await convertImageToJpeg({ data: Buffer.from(data, 'base64') })
      sendJson({ response, status: 200, body: { data: jpeg.toString('base64') } })
    },
  },
  {
    method: 'GET',
    path: '/api/computer-use',
    handle: ({ response }) => {
      sendJson({
        response,
        status: 200,
        body: readComputerUseStatus({ home: agentCenterHome() }).status,
      })
    },
  },
  {
    method: 'POST',
    path: '/api/computer-use',
    handle: async ({ request, response }) => {
      const settings = updateComputerUseSchema.parse(await readBody({ request }))
      await writeComputerUseSettings({ settings })
      sendJson({
        response,
        status: 200,
        body: readComputerUseStatus({ home: agentCenterHome() }).status,
      })
    },
  },
  {
    method: 'POST',
    path: '/api/desktop/shutdown',
    when: () => process.env.AGENT_CENTER_DESKTOP === '1',
    handle: ({ response, previews, devServers }) => {
      previews.close()
      devServers.close()
      // The process exits next; close the database so SQLite checkpoints its WAL.
      closeAllDatabases()
      sendJson({ response, status: 200, body: { ok: true } })
    },
  },
  {
    method: 'GET',
    path: '/api/desktop/previews',
    when: () => process.env.AGENT_CENTER_DESKTOP === '1',
    handle: async ({ response, previews }) => {
      sendJson({ response, status: 200, body: await previews.list() })
    },
  },
  {
    method: 'POST',
    path: '/api/desktop/previews',
    when: () => process.env.AGENT_CENTER_DESKTOP === '1',
    handle: async ({ request, response, previews }) => {
      const input = z
        .object({ key: z.string().max(256), action: z.enum(['stop', 'start']) })
        .strict()
        .parse(await readBody({ request }))
      if (input.action === 'stop') await previews.pause({ key: input.key })
      else await previews.resume({ key: input.key })
      sendJson({ response, status: 200, body: await previews.list() })
    },
  },
  {
    method: 'GET',
    path: '/api/terminal/processes',
    handle: async ({ response, options }) => {
      const processes = options.terminalLifecycle?.processes ?? null
      sendJson({
        response,
        status: 200,
        body: terminalProcessesViewSchema.parse({
          available: Boolean(processes),
          project: {
            name: basename(options.root) || 'Project',
            root: options.root,
          },
          processes: processes ? await processes.list() : [],
        }),
      })
    },
  },
  {
    method: 'POST',
    path: '/api/terminal/processes/terminate',
    handle: async ({ request, response, options }) => {
      const parsed = terminateTerminalProcessSchema.safeParse(await readBody({ request }))
      if (!parsed.success) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'A terminal session id is required.',
        })
      }
      const processes = options.terminalLifecycle?.processes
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
    },
  },
  {
    method: 'POST',
    path: '/api/review-pages/prepare',
    handle: async ({ request, response, reviewServer }) => {
      const parsed = z
        .object({ target: z.literal('expo') })
        .strict()
        .safeParse(await readBody({ request }))
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'A known review target is required.',
        })
      const result = await reviewServer().ensureReady()
      sendJson({ response, status: 200, body: result })
    },
  },
  {
    method: 'GET',
    path: '/api/browser/suggestions',
    handle: async ({ response, url }) => {
      sendJson({
        response,
        status: 200,
        body: await getBrowserSuggestions({ query: url.searchParams.get('q') ?? '' }),
      })
    },
  },
  {
    method: 'GET',
    path: '/api/health',
    handle: ({ response, options }) => {
      sendJson({
        response,
        status: 200,
        body: { ok: true, root: options.root },
      })
    },
  },
  {
    method: 'GET',
    path: '/api/database/health',
    handle: ({ response, options }) => {
      // Health metadata only: no rows and no SQL reach the renderer.
      const databasePath = resolveDatabasePath({}).databasePath
      getDatabase({ databasePath, repositoryRoot: options.root })
      sendJson({
        response,
        status: 200,
        body: {
          pid: process.pid,
          ...inspectDatabase({ databasePath, repositoryRoot: options.root }).health,
        },
      })
    },
  },
  {
    method: 'GET',
    path: '/api/identity',
    handle: ({ response, options }) => {
      sendJson({
        response,
        status: 200,
        body: resolveGitIdentity({ root: options.root }),
      })
    },
  },
  {
    method: 'GET',
    path: '/api/events',
    handle: ({ request, response, clients }) => {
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
    },
  },
  {
    method: 'POST',
    path: '/api/inspector/open',
    handle: async ({ request, response, projectRoot, broadcast }) => {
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
    },
  },
]
