const GMAIL_API = 'https://gmail.googleapis.com/gmail/v1/users/me'

type GmailHeader = { name?: string; value?: string }
type GmailPart = {
  mimeType?: string
  filename?: string
  body?: { data?: string; size?: number }
  parts?: GmailPart[]
}
type GmailApiMessage = {
  id: string
  threadId: string
  labelIds?: string[]
  snippet?: string
  internalDate?: string
  payload?: GmailPart & { headers?: GmailHeader[] }
}

export type GmailMessageSummary = {
  id: string
  threadId: string
  from: string
  to: string
  subject: string
  date: string
  snippet: string
  labelIds: string[]
}

export type GmailMessageDetail = GmailMessageSummary & {
  body: string
  attachments: { filename: string; mimeType: string; size: number }[]
}

async function gmailGet<T>(props: { accessToken: string; path: string }): Promise<T> {
  const response = await fetch(`${GMAIL_API}${props.path}`, {
    headers: { Authorization: `Bearer ${props.accessToken}` },
    signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) {
    const text = await response.text().catch(() => '')
    throw new Error(`Gmail API answered ${response.status}: ${text.slice(0, 200)}`)
  }
  return (await response.json()) as T
}

const header = (headers: GmailHeader[] | undefined, name: string): string =>
  headers?.find((item) => item.name?.toLowerCase() === name.toLowerCase())?.value ?? ''

const decodeBase64Url = (data: string): string =>
  Buffer.from(data.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')

const stripHtml = (html: string): string =>
  html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim()

function extractBodyAndAttachments(props: { payload?: GmailPart }): {
  body: string
  attachments: { filename: string; mimeType: string; size: number }[]
} {
  const plainParts: string[] = []
  const htmlParts: string[] = []
  const attachments: { filename: string; mimeType: string; size: number }[] = []

  const visit = (part: GmailPart | undefined): void => {
    if (!part) return
    if (part.filename) {
      attachments.push({
        filename: part.filename,
        mimeType: part.mimeType ?? 'application/octet-stream',
        size: part.body?.size ?? 0,
      })
    }
    if (part.body?.data) {
      const decoded = decodeBase64Url(part.body.data)
      if (part.mimeType === 'text/plain') plainParts.push(decoded)
      else if (part.mimeType === 'text/html') htmlParts.push(stripHtml(decoded))
    }
    part.parts?.forEach(visit)
  }

  visit(props.payload)
  const raw = plainParts.length ? plainParts.join('\n\n') : htmlParts.join('\n\n')
  return {
    body: raw.trim().slice(0, 16_000),
    attachments,
  }
}

function toSummary(message: GmailApiMessage): GmailMessageSummary {
  const headers = message.payload?.headers
  return {
    id: message.id,
    threadId: message.threadId,
    from: header(headers, 'From'),
    to: header(headers, 'To'),
    subject: header(headers, 'Subject') || '(no subject)',
    date: header(headers, 'Date'),
    snippet: message.snippet ?? '',
    labelIds: message.labelIds ?? [],
  }
}

export async function getGmailProfile(props: {
  accessToken: string
}): Promise<{ email: string }> {
  const data = await gmailGet<{ emailAddress: string }>({
    accessToken: props.accessToken,
    path: '/profile',
  })
  return { email: data.emailAddress }
}

export async function listGmailLabels(props: {
  accessToken: string
}): Promise<{ labels: { id: string; name: string; type?: string }[] }> {
  const data = await gmailGet<{
    labels?: { id: string; name: string; type?: string }[]
  }>({
    accessToken: props.accessToken,
    path: '/labels',
  })
  return { labels: data.labels ?? [] }
}

export async function searchGmailMessages(props: {
  accessToken: string
  query: string
  maxResults?: number
}): Promise<{ messages: GmailMessageSummary[] }> {
  const limit = Math.min(Math.max(props.maxResults ?? 15, 1), 30)
  const params = new URLSearchParams({
    q: props.query,
    maxResults: String(limit),
  })
  const listed = await gmailGet<{ messages?: { id: string }[] }>({
    accessToken: props.accessToken,
    path: `/messages?${params}`,
  })
  const ids = listed.messages ?? []
  const details = await Promise.all(
    ids.map((item) =>
      gmailGet<GmailApiMessage>({
        accessToken: props.accessToken,
        path: `/messages/${encodeURIComponent(item.id)}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=Date`,
      }).then(toSummary),
    ),
  )
  return { messages: details }
}

export async function getGmailMessage(props: {
  accessToken: string
  id: string
}): Promise<{ message: GmailMessageDetail }> {
  const raw = await gmailGet<GmailApiMessage>({
    accessToken: props.accessToken,
    path: `/messages/${encodeURIComponent(props.id)}?format=full`,
  })
  const extracted = extractBodyAndAttachments({ payload: raw.payload })
  return {
    message: {
      ...toSummary(raw),
      body: extracted.body,
      attachments: extracted.attachments,
    },
  }
}

export async function getGmailThread(props: {
  accessToken: string
  id: string
}): Promise<{ messages: GmailMessageDetail[] }> {
  const raw = await gmailGet<{ messages?: GmailApiMessage[] }>({
    accessToken: props.accessToken,
    path: `/threads/${encodeURIComponent(props.id)}?format=full`,
  })
  return {
    messages: (raw.messages ?? []).map((message) => {
      const extracted = extractBodyAndAttachments({ payload: message.payload })
      return {
        ...toSummary(message),
        body: extracted.body,
        attachments: extracted.attachments,
      }
    }),
  }
}
