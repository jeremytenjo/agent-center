import type { ReactNode } from 'react'

import { emailThreadPath, EmailShellProvider, type EmailShell } from '../../../email/ui'
import { phoneHref } from '../phoneRoute/phoneRoute'
import { preloadPhoneEndpoint } from '../utils/phoneSwr/phoneSwr'

/**
 * The phone's email shell: the Personal Assistant scope its gateway serves,
 * touch layout, and navigation by URL. Everything else is the shared email UI.
 */
const phoneEmailShell: EmailShell = {
  scope: 'personal',
  touch: true,
  threadHref: ({ accountId, threadId }) =>
    phoneHref({ name: 'emailThread', accountId, threadId }),
  preloadThread: ({ accountId, threadId }) =>
    preloadPhoneEndpoint({
      scope: 'personal',
      path: emailThreadPath({ accountId, threadId }),
    }),
  openConversation: ({ accountId, threadId, conversationId }) => {
    window.location.hash = phoneHref({
      name: 'emailAgent',
      accountId,
      threadId,
      conversationId,
    })
  },
}

export function PhoneEmailShell(props: { children: ReactNode }) {
  return <EmailShellProvider shell={phoneEmailShell}>{props.children}</EmailShellProvider>
}
