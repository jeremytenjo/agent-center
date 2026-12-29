import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import { saveEmailDraftSchema } from '../../../../schemas/email.schema'
import { sendJson } from '../../../../server/api/http/http'
import type { Route, RouteProps } from '../../../../server/api/routeContext/routeContext'
import {
  deleteEmailDraft,
  openEmailDraft,
  saveEmailDraft,
} from '../../core/emailDrafts/emailDrafts'
import { EMAIL_ATTACHMENT_BODY_LIMIT, emailRoot, parse } from '../emailRoutes/emailRoutes'

const draftPath = /^\/api\/email\/drafts\/([A-Za-z0-9_-]{1,200})$/
const threadDraftPath = /^\/api\/email\/threads\/([A-Za-z0-9_-]{1,200})\/draft$/

const accountIdOf = (props: RouteProps, action: string) => {
  const accountId = props.url.searchParams.get('accountId')?.trim() ?? ''
  if (!accountId)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: `Pass ?accountId= to ${action}.`,
    })
  return accountId
}
const done = (props: RouteProps, body: unknown) => {
  props.broadcast({ type: 'email-changed', at: new Date().toISOString() })
  sendJson({ response: props.response, status: 200, body })
}

/** Gmail drafts: Save draft in the composer, and the Drafts folder's drafts. */
export const emailDraftRoutes: Route[] = [
  {
    method: 'POST',
    path: '/api/email/drafts',
    handle: async (props) => {
      const input = await parse({
        schema: saveEmailDraftSchema,
        request: props.request,
        maxBytes: EMAIL_ATTACHMENT_BODY_LIMIT,
      })
      done(props, await saveEmailDraft({ root: emailRoot(props), ...input }))
    },
  },
  {
    // The Drafts folder lists threads, so a draft opens by its thread.
    method: 'GET',
    path: threadDraftPath,
    handle: async (props) =>
      sendJson({
        response: props.response,
        status: 200,
        body: await openEmailDraft({
          root: emailRoot(props),
          accountId: accountIdOf(props, 'open a draft'),
          threadId: threadDraftPath.exec(props.url.pathname)![1]!,
        }),
      }),
  },
  {
    method: 'DELETE',
    path: draftPath,
    handle: async (props) =>
      done(
        props,
        await deleteEmailDraft({
          root: emailRoot(props),
          accountId: accountIdOf(props, 'delete a draft'),
          draftId: draftPath.exec(props.url.pathname)![1]!,
        }),
      ),
  },
]
