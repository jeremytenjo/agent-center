import type { IncomingMessage, ServerResponse } from 'node:http'
import { z } from 'zod'
import { AgentCenterError, ERROR_CODES } from '../../../core/errors/AgentCenterError'
import {
  commitSourceControl,
  discardSourceControlChanges,
  getSourceControlStatus,
  listSourceControlBranches,
  pushSourceControl,
  readSourceControlDiff,
  readSourceControlMedia,
  switchSourceControlBranch,
} from '../../../core/sourceControl/sourceControl'
import { generateSourceControlMessage } from '../../../core/sourceControl/generateCommitMessage'
import { readBody, sendJson } from '../http/http'

export async function handleSourceControl(props: {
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
