import { z } from 'zod'

import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import { readBody, sendJson } from '../../../../server/api/http/http'
import type { Route, RouteProps } from '../../../../server/api/routeContext/routeContext'
import {
  hqChartSpecSchema,
  hqEntryKindSchema,
  hqFolderCreateSchema,
  hqPageCreateSchema,
  hqPageIdSchema,
  hqPageImportantSchema,
  hqPageMoveSchema,
  hqPageRenameSchema,
  hqPageWriteSchema,
} from '../../../../schemas/hq.schema'
import {
  createHqFolder,
  createHqPage,
  deleteHqPage,
  listHqPages,
  orderHqPages,
  readHqPage,
  renameHqPage,
  saveHqPage,
  setHqPageImportant,
} from '../../core/hqPages/hqPages'
import {
  deleteHqChart,
  listHqCharts,
  readHqChart,
  readHqDashboard,
  saveHqChart,
  seedHqCharts,
  writeHqDashboard,
} from '../../core/hqCharts/hqCharts'
import {
  deletePosthogKey,
  writePosthogKey,
} from '../../core/posthogKeychain/posthogKeychain'
import { HQ_IMAGE_MAX_BYTES, writeHqImage } from '../../core/hqImages/hqImages'
import { hqProjectId } from '../../core/hqProjectId/hqProjectId'
import { listHqEntries } from '../../core/hqEntries/hqEntries'
import {
  readHqAnalyticsConnection,
  runHqChart,
  runHqQuery,
  saveHqPosthogSettings,
} from '../../core/posthogQuery/posthogQuery'
import { resolveHqDirectory } from '../../core/hqDirectory/hqDirectory'

/**
 * HQ endpoints. Pages and entries always use the canonical checkout, next to
 * agent-center.config.ts, like the old notes did. PostHog keys go to the
 * Keychain and never come back to the client.
 */

const chartPath = (suffix = '') =>
  new RegExp(`^/api/hq/charts/([a-z0-9][a-z0-9-]{0,79})${suffix}$`)

const parse = async <T>(props: {
  schema: z.ZodType<T>
  request: RouteProps['request']
  message?: string
  maxBytes?: number
}): Promise<T> => {
  const parsed = props.schema.safeParse(
    await readBody({ request: props.request, maxBytes: props.maxBytes }),
  )
  if (!parsed.success)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message:
        props.message ??
        parsed.error.issues
          .slice(0, 3)
          .map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`)
          .join('; '),
    })
  return parsed.data
}

const pageId = (props: RouteProps): string => {
  const parsed = hqPageIdSchema.safeParse(props.url.searchParams.get('id') ?? '')
  if (!parsed.success)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'Name the page with ?id=, such as ?id=roadmap/q1.',
    })
  return parsed.data
}

const changed = (props: RouteProps) =>
  props.broadcast({ type: 'hq-changed', at: new Date().toISOString() })

const send = (props: RouteProps, body: unknown) =>
  sendJson({ response: props.response, status: 200, body })

const LARGE_BODY = 3 * 1024 * 1024

export const hqRoutes: Route[] = [
  {
    method: 'GET',
    path: '/api/hq/project',
    handle: async (props) => {
      const hq = await resolveHqDirectory({ root: props.options.root })
      send(props, {
        project: { id: hqProjectId({ path: hq.root }).id, directory: hq.relative },
      })
    },
  },
  {
    method: 'GET',
    path: '/api/hq/pages',
    handle: async (props) => send(props, await listHqPages({ root: props.options.root })),
  },
  {
    method: 'POST',
    path: '/api/hq/pages',
    handle: async (props) => {
      const input = await parse({
        schema: hqPageCreateSchema,
        request: props.request,
        maxBytes: LARGE_BODY,
      })
      const result = await createHqPage({ root: props.options.root, ...input })
      changed(props)
      send(props, result)
    },
  },
  {
    method: 'POST',
    path: '/api/hq/folders',
    handle: async (props) => {
      const input = await parse({
        schema: hqFolderCreateSchema,
        request: props.request,
      })
      const result = await createHqFolder({ root: props.options.root, ...input })
      changed(props)
      send(props, result)
    },
  },
  {
    method: 'POST',
    path: '/api/hq/pages/order',
    handle: async (props) => {
      const input = await parse({ schema: hqPageMoveSchema, request: props.request })
      const result = await orderHqPages({ root: props.options.root, order: input.order })
      changed(props)
      send(props, result)
    },
  },
  {
    method: 'GET',
    path: '/api/hq/page',
    handle: async (props) =>
      send(props, await readHqPage({ root: props.options.root, id: pageId(props) })),
  },
  {
    method: 'POST',
    path: '/api/hq/page',
    handle: async (props) => {
      const id = pageId(props)
      const input = await parse({
        schema: hqPageWriteSchema,
        request: props.request,
        maxBytes: LARGE_BODY,
      })
      const result = await saveHqPage({ root: props.options.root, id, ...input })
      changed(props)
      send(props, result)
    },
  },
  {
    method: 'POST',
    path: '/api/hq/page/important',
    handle: async (props) => {
      const input = await parse({ schema: hqPageImportantSchema, request: props.request })
      const result = await setHqPageImportant({
        root: props.options.root,
        id: pageId(props),
        important: input.important,
      })
      changed(props)
      send(props, result)
    },
  },
  {
    method: 'POST',
    path: '/api/hq/page/rename',
    handle: async (props) => {
      const input = await parse({ schema: hqPageRenameSchema, request: props.request })
      const result = await renameHqPage({
        root: props.options.root,
        id: pageId(props),
        title: input.title,
      })
      changed(props)
      send(props, result)
    },
  },
  {
    method: 'DELETE',
    path: '/api/hq/page',
    handle: async (props) => {
      const result = await deleteHqPage({ root: props.options.root, id: pageId(props) })
      changed(props)
      send(props, result)
    },
  },
  {
    method: 'POST',
    path: '/api/hq/page/image',
    handle: async (props) => {
      if (props.request.headers['content-type'] !== 'application/octet-stream')
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Upload images as application/octet-stream.',
        })
      const id = pageId(props)
      const chunks: Buffer[] = []
      let size = 0
      for await (const chunk of props.request) {
        const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
        size += bytes.length
        if (size > HQ_IMAGE_MAX_BYTES)
          throw new AgentCenterError({
            code: ERROR_CODES.invalidArguments,
            message: 'HQ images must be at most 10 MiB.',
          })
        chunks.push(bytes)
      }
      send(
        props,
        await writeHqImage({
          root: props.options.root,
          pageId: id,
          fileName: props.url.searchParams.get('name') ?? 'image.png',
          bytes: Buffer.concat(chunks),
        }),
      )
    },
  },
  {
    method: 'GET',
    path: '/api/hq/entries',
    handle: async (props) => {
      const kind = hqEntryKindSchema.safeParse(props.url.searchParams.get('kind'))
      send(
        props,
        await listHqEntries({
          root: props.options.root,
          ...(kind.success ? { kind: kind.data } : {}),
        }),
      )
    },
  },
  {
    method: 'GET',
    path: '/api/hq/analytics',
    handle: async (props) => {
      const root = props.options.root
      const [{ connection }, { dashboard }, { charts }] = await Promise.all([
        readHqAnalyticsConnection({ root }),
        readHqDashboard({ root }),
        listHqCharts({ root }),
      ])
      send(props, {
        analytics: {
          settings: connection.settings,
          hasKey: connection.hasKey,
          dashboard,
          charts,
        },
      })
    },
  },
  {
    method: 'POST',
    path: '/api/hq/analytics/settings',
    handle: async (props) => {
      const body = await readBody({ request: props.request })
      const result = await saveHqPosthogSettings({
        root: props.options.root,
        settings: body,
      })
      changed(props)
      send(props, result)
    },
  },
  {
    method: 'POST',
    path: '/api/hq/analytics/key',
    handle: async (props) => {
      const input = await parse({
        schema: z.object({ key: z.string().trim().min(1).max(400) }).strict(),
        request: props.request,
        message: 'Paste a PostHog personal API key.',
      })
      const hq = await resolveHqDirectory({ root: props.options.root })
      await writePosthogKey({
        projectId: hqProjectId({ path: hq.root }).id,
        key: input.key,
      })
      changed(props)
      send(props, { saved: true })
    },
  },
  {
    method: 'DELETE',
    path: '/api/hq/analytics/key',
    handle: async (props) => {
      const hq = await resolveHqDirectory({ root: props.options.root })
      await deletePosthogKey({ projectId: hqProjectId({ path: hq.root }).id })
      changed(props)
      send(props, { deleted: true })
    },
  },
  {
    method: 'POST',
    path: '/api/hq/analytics/seed',
    handle: async (props) => {
      const result = await seedHqCharts({ root: props.options.root })
      changed(props)
      send(props, result)
    },
  },
  {
    method: 'POST',
    path: '/api/hq/dashboard',
    handle: async (props) => {
      const body = await readBody({ request: props.request })
      const result = await writeHqDashboard({ root: props.options.root, dashboard: body })
      changed(props)
      send(props, result)
    },
  },
  {
    method: 'POST',
    path: '/api/hq/charts',
    handle: async (props) => {
      const chart = await parse({ schema: hqChartSpecSchema, request: props.request })
      const result = await saveHqChart({ root: props.options.root, chart })
      changed(props)
      send(props, result)
    },
  },
  {
    method: 'GET',
    path: chartPath('/data'),
    handle: async (props) => {
      const id = chartPath('/data').exec(props.url.pathname)![1]!
      send(props, await runHqChart({ root: props.options.root, id }))
    },
  },
  {
    method: 'GET',
    path: chartPath(),
    handle: async (props) => {
      const id = chartPath().exec(props.url.pathname)![1]!
      send(props, await readHqChart({ root: props.options.root, id }))
    },
  },
  {
    method: 'DELETE',
    path: chartPath(),
    handle: async (props) => {
      const id = chartPath().exec(props.url.pathname)![1]!
      const result = await deleteHqChart({ root: props.options.root, id })
      changed(props)
      send(props, result)
    },
  },
  {
    method: 'POST',
    path: '/api/hq/query',
    handle: async (props) => {
      const input = await parse({
        schema: z.object({ query: z.string().trim().min(1).max(8_000) }).strict(),
        request: props.request,
        message: 'Write a HogQL query.',
      })
      send(props, await runHqQuery({ root: props.options.root, query: input.query }))
    },
  },
]
