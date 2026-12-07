import { setupProjectInspector } from '../../../inspector/projectInspectorSetup/projectInspectorSetup'
import { type ProjectWorkspace } from '../../../../core/repositories/listProjectWorkspaces/listProjectWorkspaces'
import { removeProjectWorktree } from '../../../../core/repositories/removeProjectWorktree/removeProjectWorktree'
import {
  listProjectFiles,
  openProjectMedia,
} from '../../../../core/repositories/projectFiles/projectFiles'
import { getProjectMedia } from '../../../../lib/projectMedia/projectMedia'
import { applyPreviewPort } from '../../../../lib/mainAppUrl/mainAppUrl'
import {
  clearProjectConfigCache,
  readProjectConfig,
  toProjectConfigView,
  updateProjectConfig,
} from '../../../../core/repositories/projectConfig/projectConfig'
import { resolveFeaturesRoot } from '../../../../core/repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import {
  PROJECT_NOTES_IMAGE_MAX_BYTES,
  PROJECT_NOTES_MAX_BYTES,
  readProjectNotes,
  writeProjectNotes,
  writeProjectNotesImage,
} from '../../../../core/repositories/projectNotes/projectNotes'
import { ensureProjectSchemaPackage } from '../../../../core/repositories/projectSchemaPackage/projectSchemaPackage'
import {
  readKeyboardShortcuts,
  writeKeyboardShortcuts,
} from '../../../../core/repositories/keyboardShortcuts/keyboardShortcuts'
import { readNpmScripts } from '../../../../core/repositories/npmScripts/npmScripts'
import { realpath, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { keyboardShortcutsResponseSchema } from '../../../../schemas/keyboardShortcut.schema'
import { projectConfigPatchSchema } from '../../../../schemas/projectConfig.schema'
import {
  AgentCenterError,
  ERROR_CODES,
  isAgentCenterError,
} from '../../../../core/errors/AgentCenterError'
import { readGitCheckout } from '../../../../core/sourceControl/sourceControl'
import { initializeGitRepository } from '../../../../core/sourceControl/initializeGitRepository'
import { ensureDefaultProjectConfig } from '../../../../core/repositories/projectConfig/ensureDefaultProjectConfig'
import {
  findFreePort,
  localPortOf,
  readPortOwnership,
} from '../../../../core/repositories/portOwner/portOwner'
import { readBody, sendJson } from '../../http/http'
import type { Route } from '../../routeContext/routeContext'

export const projectRoutes: Route[] = [
  {
    method: 'GET',
    path: '/api/project/storage-scope',
    handle: async ({ response, options }) => {
      const root = await realpath(options.root).catch(() => options.root)
      sendJson({
        response,
        status: 200,
        body: { scope: createHash('sha256').update(root).digest('hex') },
      })
    },
  },
  {
    method: 'GET',
    path: '/api/project/git-checkout',
    handle: async ({ response, projectRoot }) => {
      sendJson({
        response,
        status: 200,
        body: await readGitCheckout({ root: await projectRoot() }),
      })
    },
  },
  {
    method: 'GET',
    path: '/api/project/config',
    handle: async ({
      response,
      url,
      projectRoot,
      schemasPackageDirectory,
      defaultMainPreviewPort,
    }) => {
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
    },
  },
  {
    method: 'POST',
    path: '/api/project/config',
    handle: async ({ request, response, projectRoot, broadcast }) => {
      const parsed = projectConfigPatchSchema.safeParse(await readBody({ request }))
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: parsed.error.issues[0]?.message ?? 'The project setting is invalid.',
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
    },
  },
  {
    method: 'POST',
    path: '/api/project/config/default',
    // Setup belongs to the project, so the default goes to the canonical checkout.
    handle: async ({ response, options, broadcast }) => {
      const result = await ensureDefaultProjectConfig({ root: options.root })
      if (result.created && result.file)
        broadcast({
          type: 'project-file-changed',
          path: result.file,
          at: new Date().toISOString(),
        })
      sendJson({ response, status: 200, body: result })
    },
  },
  {
    method: 'POST',
    path: '/api/project/git-init',
    handle: async ({ response, options }) => {
      sendJson({
        response,
        status: 200,
        body: await initializeGitRepository({ root: options.root }),
      })
    },
  },
  // Notes belong to the project, not a workspace: they always use the
  // canonical checkout, next to agent-center.config.ts.
  {
    method: 'GET',
    path: '/api/project/notes',
    handle: async ({ response, options }) => {
      sendJson({
        response,
        status: 200,
        body: await readProjectNotes({ root: options.root }),
      })
    },
  },
  {
    method: 'POST',
    path: '/api/project/notes/image',
    handle: async ({ request, response, url, options }) => {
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
          root: options.root,
          fileName: url.searchParams.get('name') ?? 'image.png',
          bytes: Buffer.concat(chunks),
        }),
      })
    },
  },
  {
    method: 'POST',
    path: '/api/project/notes',
    handle: async ({ request, response, options }) => {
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
        body: await writeProjectNotes({ root: options.root, content: body.content }),
      })
    },
  },
  {
    method: 'GET',
    path: '/api/project/files',
    handle: async ({ response, url, projectRoot }) => {
      sendJson({
        response,
        status: 200,
        body: await listProjectFiles({
          root: await projectRoot(),
          path: url.searchParams.get('path') ?? '',
          includeIgnored: true,
        }),
      })
    },
  },
  {
    method: 'GET',
    path: '/api/project/media',
    handle: async ({ request, response, url, projectRoot }) => {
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
    },
  },
  {
    method: 'GET',
    path: '/api/project/npm-scripts',
    handle: async ({ response, projectRoot }) => {
      sendJson({
        response,
        status: 200,
        body: await readNpmScripts({ root: await projectRoot() }),
      })
    },
  },
  {
    method: 'GET',
    path: '/api/project/shortcuts',
    handle: async ({ response, options }) => {
      sendJson({
        response,
        status: 200,
        body: await readKeyboardShortcuts({ root: options.root }),
      })
    },
  },
  {
    method: 'POST',
    path: '/api/project/shortcuts',
    handle: async ({ request, response, options }) => {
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
          root: options.root,
          shortcuts: parsed.data.shortcuts,
        }),
      })
    },
  },
  {
    method: 'POST',
    path: '/api/project/inspector/setup',
    handle: async ({ request, response, options }) => {
      const { steps } = await setupProjectInspector({
        root: options.root,
        agentCenterUrl: `http://${request.headers.host ?? '127.0.0.1'}`,
      })
      sendJson({ response, status: 200, body: { steps } })
    },
  },
  {
    method: 'GET',
    path: '/api/project/preview-port',
    handle: async ({ response, url, options, defaultMainPreviewUrl, mainPreviewUrl }) => {
      const checkUrl = url.searchParams.get('url')
      if (!checkUrl) {
        const fallback = defaultMainPreviewUrl()
        const previewUrl = await mainPreviewUrl()
        const current = localPortOf({ url: previewUrl })
        const defaults = localPortOf({ url: fallback })
        const configured = (await readProjectConfig({ root: options.root })).config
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
      const ownership = await readPortOwnership({ root: options.root, port })
      const free =
        ownership.owner && !ownership.sameProject
          ? (await findFreePort({ from: port })).port
          : null
      sendJson({ response, status: 200, body: { ...ownership, freePort: free } })
    },
  },
  {
    method: 'POST',
    path: '/api/project/preview-port',
    handle: async ({
      request,
      response,
      options,
      defaultMainPreviewUrl,
      defaultMainPreviewPort,
    }) => {
      const input = z
        .object({ port: z.number().int().min(1).max(65535) })
        .strict()
        .parse(await readBody({ request }))
      const owner = await readPortOwnership({ root: options.root, port: input.port })
      if (owner.owner && !owner.sameProject)
        throw new AgentCenterError({
          code: ERROR_CODES.conflict,
          message: `Port ${input.port} is used by ${owner.owner.name}. Choose another port.`,
        })
      const fallback = defaultMainPreviewUrl()
      const defaultPort = defaultMainPreviewPort()
      await updateProjectConfig({
        root: options.root,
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
    },
  },
  {
    method: 'GET',
    path: '/api/project/workspaces',
    handle: async ({ response, workspaces, devServers, mainPreviewUrl }) => {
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
    },
  },
  {
    method: 'POST',
    path: '/api/project/workspaces/remove',
    handle: async ({
      request,
      response,
      options,
      workspaces,
      devServers,
      electronPreviews,
    }) => {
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
      options.terminalLifecycle?.stopWorkspace?.(
        await workspaces.resolveRoot(input.workspaceId),
      )
      const result = await removeProjectWorktree({
        root: options.root,
        workspaceId: input.workspaceId,
      })
      await workspaces.list({ fresh: true })
      sendJson({ response, status: 200, body: result })
    },
  },
]
