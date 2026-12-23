import {
  diagnoseProjectFile,
  formatAndSaveProjectFile,
  formatProjectFileText,
} from '../../../fileEditing/fileEditing'
import {
  findProjectCodeActions,
  findProjectDocumentSymbols,
  organizeProjectImports,
} from '../../../fileEditing/projectTypeScriptService/projectTypeScriptService'
import {
  findProjectCompletions,
  findProjectDefinition,
  findProjectHover,
  findProjectSignatureHelp,
} from '../../../fileEditing/projectTypeScriptService/typeScriptQueries/typeScriptQueries'
import { searchProjectFiles } from '../../../../core/repositories/searchProjectFiles/searchProjectFiles'
import { readProjectFile } from '../../../../core/repositories/projectFiles/projectFiles'
import { z } from 'zod'
import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import { readBody, sendJson } from '../../http/http'
import type { Route } from '../../routeContext/routeContext'

export const projectFileRoutes: Route[] = [
  {
    method: 'GET',
    path: '/api/project/file-search',
    handle: async ({ response, projectRoot }) => {
      sendJson({
        response,
        status: 200,
        body: await searchProjectFiles({ root: await projectRoot() }),
      })
    },
  },
  {
    method: 'GET',
    path: '/api/project/file',
    handle: async ({ response, url, projectRoot }) => {
      sendJson({
        response,
        status: 200,
        body: await readProjectFile({
          root: await projectRoot(),
          path: url.searchParams.get('path') ?? '',
        }),
      })
    },
  },
  {
    method: 'POST',
    path: '/api/project/file',
    handle: async ({ request, response, projectRoot, broadcast }) => {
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
    },
  },
  {
    method: 'POST',
    path: '/api/project/file-definition',
    handle: async ({ request, response, projectRoot }) => {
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
    },
  },
  {
    method: 'POST',
    path: '/api/project/file-completion',
    handle: async ({ request, response, projectRoot }) => {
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
    },
  },
  {
    method: 'POST',
    path: '/api/project/file-hover',
    handle: async ({ request, response, projectRoot }) => {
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
    },
  },
  {
    method: 'POST',
    path: '/api/project/file-signature',
    handle: async ({ request, response, projectRoot }) => {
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
    },
  },
  {
    method: 'POST',
    path: '/api/project/file-symbols',
    handle: async ({ request, response, projectRoot }) => {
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
    },
  },
  {
    method: 'POST',
    path: '/api/project/file-code-actions',
    handle: async ({ request, response, projectRoot }) => {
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
    },
  },
  {
    method: 'POST',
    path: '/api/project/file-organize-imports',
    handle: async ({ request, response, projectRoot }) => {
      const input = z
        .object({ path: z.string().min(1), text: z.string() })
        .strict()
        .parse(await readBody({ request, maxBytes: 6 * 1024 * 1024 + 4096 }))
      sendJson({
        response,
        status: 200,
        body: await organizeProjectImports({ root: await projectRoot(), ...input }),
      })
    },
  },
  {
    method: 'POST',
    path: '/api/project/file-format',
    handle: async ({ request, response, projectRoot }) => {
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
    },
  },
  {
    method: 'POST',
    path: '/api/project/file-diagnostics',
    handle: async ({ request, response, projectRoot }) => {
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
    },
  },
]
