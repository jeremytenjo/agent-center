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
import { invalidOnFailure } from '../invalidArguments/invalidArguments'

export async function handleSourceControl(props: {
  action: string
  root: string
  settingsRoot: string
  request: IncomingMessage
  response: ServerResponse
  url: URL
}): Promise<void> {
  const { action, root, settingsRoot, request, response, url } = props
  const send = async (fallback: string, operation: () => Promise<unknown>) =>
    sendJson({ response, status: 200, body: await invalidOnFailure(fallback, operation) })
  if (action === 'status' && request.method === 'GET') {
    sendJson({ response, status: 200, body: await getSourceControlStatus({ root }) })
    return
  }
  if (action === 'diff' && request.method === 'GET')
    return send('Could not read the diff.', () =>
      readSourceControlDiff({ root, path: url.searchParams.get('path') ?? '' }),
    )
  if (action === 'media' && request.method === 'GET') {
    const media = await invalidOnFailure('Could not read the file.', () =>
      readSourceControlMedia({
        root,
        path: url.searchParams.get('path') ?? '',
        side: url.searchParams.get('side') === 'head' ? 'head' : 'working',
      }),
    )
    sendMedia({ response, media })
    return
  }
  if (action === 'generate-message' && request.method === 'POST')
    return send('Could not generate a commit message.', () =>
      generateSourceControlMessage({ root, settingsRoot }),
    )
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
    return send('Could not commit the changes.', () =>
      commitSourceControl({ root, message: parsed.data.message }),
    )
  }
  if (action === 'push' && request.method === 'POST')
    return send('Could not push the branch.', () => pushSourceControl({ root }))
  if (action === 'branches' && request.method === 'GET')
    return send('Could not list branches.', () => listSourceControlBranches({ root }))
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
    return send('Could not switch branches.', () =>
      switchSourceControlBranch({
        root,
        name: parsed.data.name,
        create: parsed.data.create,
      }),
    )
  }
  if (action === 'discard' && request.method === 'POST')
    return send('Could not discard the changes.', () =>
      discardSourceControlChanges({ root }),
    )
  throw new AgentCenterError({
    code: ERROR_CODES.invalidArguments,
    message: 'Unknown source control action.',
  })
}

/** Sends a file's bytes; an SVG gets a policy that blocks its scripts. */
function sendMedia(props: {
  response: ServerResponse
  media: Awaited<ReturnType<typeof readSourceControlMedia>>
}): void {
  const { response, media } = props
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
}
