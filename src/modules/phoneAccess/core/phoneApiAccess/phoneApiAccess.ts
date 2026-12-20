const conversation = '/api/agent-conversations/[A-Za-z0-9-]+'
const feature = '/api/features/[a-z0-9-]+'
const featureAgent = `${feature}/chat-agents/agent-[a-z0-9-]+`

/**
 * The project API a paired phone may call: conversations and what the phone
 * needs to start one, and features to read with their agents' chats. Everything
 * else (files, terminals, Git, project config, plan, rubric, decision and
 * section approvals, merges, launching tasks, source control, provider
 * accounts, publishing) is refused before it reaches the project server.
 * HQ pages and journal entries may be read and saved (an approved decision,
 * see docs/hq.md); HQ deletes, images, analytics, charts and PostHog keys may not.
 * Named diagnostics and notification inbox actions are also available.
 * Conversations running a handoff still need the desktop host token for
 * approvals, which the gateway never adds.
 */
const allowed: { method: string; path: RegExp }[] = [
  { method: 'GET', path: /^\/api\/health$/ },
  { method: 'GET', path: /^\/api\/events$/ },
  { method: 'GET', path: /^\/api\/agent-types$/ },
  { method: 'GET', path: /^\/api\/agent-models$/ },
  // The conversation list: feature rows and agent conversations together (D-06),
  // the same data as the feature and conversation reads above.
  { method: 'GET', path: /^\/api\/agents\/sidebar$/ },
  { method: 'POST', path: /^\/api\/agents\/search$/ },
  { method: 'GET', path: /^\/api\/agent-conversations$/ },
  { method: 'POST', path: /^\/api\/agent-conversations$/ },
  { method: 'GET', path: new RegExp(`^${conversation}$`) },
  { method: 'GET', path: new RegExp(`^${conversation}/attachments/[a-f0-9-]+$`) },
  {
    method: 'POST',
    path: new RegExp(
      `^${conversation}/(messages|stop|inbox|title|questions/[A-Za-z0-9-]+|approvals/[^/]+)$`,
    ),
  },
  { method: 'GET', path: /^\/api\/features$/ },
  { method: 'GET', path: new RegExp(`^${feature}/(tasks|chat-agents)$`) },
  { method: 'POST', path: new RegExp(`^${feature}/pin$`) },
  { method: 'GET', path: new RegExp(`^${featureAgent}/conversation$`) },
  {
    method: 'POST',
    path: new RegExp(
      `^${featureAgent}/(messages|stop|inbox|questions/[^/]+|approvals/[^/]+)$`,
    ),
  },
  { method: 'GET', path: /^\/api\/hq\/(pages|entries)$/ },
  { method: 'POST', path: /^\/api\/hq\/pages$/ },
  { method: 'GET', path: /^\/api\/hq\/page$/ },
  { method: 'POST', path: /^\/api\/hq\/page$/ },
  { method: 'GET', path: /^\/api\/notifications$/ },
  { method: 'POST', path: /^\/api\/notifications\/(sync|archive|read)$/ },
  // Diagnostics have their own bounded actions and resolve registered servers.
  { method: 'GET', path: /^\/api\/debug\/projects$/ },
  {
    method: 'GET',
    path: /^\/api\/debug\/(?:project\/[a-f0-9-]{36}\/)?(overview|project-servers|agent-processes|terminal-processes|background-jobs|network|database|logs|worktrees|app-updates)$/,
  },
  {
    method: 'POST',
    path: /^\/api\/debug\/(?:project\/[a-f0-9-]{36}\/)?action$/,
  },
]

const job = '/api/jobs/(?!scheduled-runs(?:/|$))[a-z0-9][a-z0-9-]{0,63}'
const emailThread = '/api/email/threads/[A-Za-z0-9_-]{1,200}'

/** Extra routes allowed only on `/personal/api/*` (Personal Assistant Jobs & Email). */
const personalAllowed: { method: string; path: RegExp }[] = [
  { method: 'GET', path: /^\/api\/jobs$/ },
  { method: 'GET', path: new RegExp(`^${job}$`) },
  { method: 'POST', path: new RegExp(`^${job}/(on|run)$`) },
  { method: 'GET', path: /^\/api\/email\/accounts$/ },
  { method: 'GET', path: /^\/api\/email\/threads$/ },
  { method: 'GET', path: /^\/api\/email\/contacts$/ },
  { method: 'GET', path: /^\/api\/email\/contact-photos$/ },
  { method: 'GET', path: /^\/api\/email\/contact-photo$/ },
  { method: 'GET', path: new RegExp(`^${emailThread}$`) },
  {
    method: 'GET',
    path: new RegExp(
      `^${emailThread}/messages/[A-Za-z0-9_-]{1,200}/attachments/\\d{1,4}$`,
    ),
  },
  {
    method: 'POST',
    path: new RegExp(
      `^${emailThread}/(reply|archive|unarchive|trash|untrash|labels|conversation)$`,
    ),
  },
  { method: 'POST', path: /^\/api\/email\/send$/ },
  { method: 'POST', path: /^\/api\/email\/agent-search$/ },
]

export function isPhoneApiRequestAllowed(props: { method: string; pathname: string }): {
  allowed: boolean
} {
  const method = props.method.toUpperCase()
  return {
    allowed: allowed.some(
      (rule) => rule.method === method && rule.path.test(props.pathname),
    ),
  }
}

export function isPersonalPhoneApiRequestAllowed(props: {
  method: string
  pathname: string
}): { allowed: boolean } {
  if (isPhoneApiRequestAllowed(props).allowed) return { allowed: true }
  const method = props.method.toUpperCase()
  return {
    allowed: personalAllowed.some(
      (rule) => rule.method === method && rule.path.test(props.pathname),
    ),
  }
}
