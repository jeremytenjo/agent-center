import { z } from 'zod'

export const emailFolderSchema = z.enum([
  'inbox',
  'unread',
  'drafts',
  'sent',
  'trash',
  'all',
])
export type EmailFolder = z.infer<typeof emailFolderSchema>

export const emailCliKindSchema = z.enum(['antigravity', 'gog', 'gws', 'gmail'])
export type EmailCliKind = z.infer<typeof emailCliKindSchema>

export const emailAccountSchema = z
  .object({
    id: z.string().min(1).max(120),
    label: z.string().min(1).max(200),
    email: z.string().max(200).optional(),
    mode: z.enum(['oauth', 'cli']),
    cli: emailCliKindSchema.optional(),
    binaryPath: z.string().max(500).optional(),
    connectedAt: z.string(),
  })
  .strict()
export type EmailAccount = z.infer<typeof emailAccountSchema>

export const emailThreadSummarySchema = z
  .object({
    id: z.string(),
    subject: z.string(),
    snippet: z.string(),
    from: z.string(),
    to: z.string(),
    /** Everyone in the thread except the account, most recent first. */
    participants: z.array(z.string()).optional(),
    date: z.string(),
    messageCount: z.number().int().min(1),
    unread: z.boolean(),
    starred: z.boolean(),
    labelIds: z.array(z.string()),
  })
  .strict()
export type EmailThreadSummary = z.infer<typeof emailThreadSummarySchema>

export const emailAttachmentSchema = z
  .object({
    filename: z.string(),
    mimeType: z.string(),
    size: z.number(),
  })
  .strict()

export const emailMessageSchema = z
  .object({
    id: z.string(),
    threadId: z.string(),
    from: z.string(),
    to: z.string(),
    cc: z.string().optional(),
    replyTo: z.string().optional(),
    subject: z.string(),
    date: z.string(),
    snippet: z.string(),
    body: z.string(),
    html: z.string().optional(),
    rawMime: z.string().optional(),
    messageIdHeader: z.string().optional(),
    references: z.string().optional(),
    labelIds: z.array(z.string()),
    attachments: z.array(emailAttachmentSchema),
  })
  .strict()
export type EmailMessage = z.infer<typeof emailMessageSchema>

export const connectEmailCliSchema = z
  .object({
    cli: emailCliKindSchema,
    account: z.string().trim().max(200).optional(),
    label: z.string().trim().max(200).optional(),
  })
  .strict()

export const modifyEmailLabelsSchema = z
  .object({
    accountId: z.string().min(1).max(120),
    unread: z.boolean().optional(),
    starred: z.boolean().optional(),
  })
  .strict()

export const emailOutgoingAttachmentSchema = z
  .object({
    filename: z.string().trim().min(1).max(255),
    mimeType: z.string().trim().min(1).max(200),
    dataBase64: z.string().min(1).max(35_000_000),
  })
  .strict()
export type EmailOutgoingAttachment = z.infer<typeof emailOutgoingAttachmentSchema>

const gmailDraftIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,200}$/)

/** A Gmail draft to create, or to update when it has a `draftId`. Any field may be empty. */
export const saveEmailDraftSchema = z
  .object({
    accountId: z.string().min(1).max(120),
    draftId: gmailDraftIdSchema.optional(),
    to: z.string().trim().max(500).optional(),
    cc: z.string().trim().max(500).optional(),
    bcc: z.string().trim().max(500).optional(),
    subject: z.string().trim().max(500).optional(),
    body: z.string().trim().max(100_000),
    attachments: z.array(emailOutgoingAttachmentSchema).max(10).optional(),
  })
  .strict()
export type SaveEmailDraftInput = z.infer<typeof saveEmailDraftSchema>
export const savedEmailDraftSchema = z.object({ draftId: gmailDraftIdSchema })

/** A Gmail draft opened in the composer. */
export const emailDraftSchema = z.object({
  draftId: gmailDraftIdSchema,
  to: z.string(),
  cc: z.string(),
  bcc: z.string(),
  subject: z.string(),
  body: z.string(),
  attachments: z.array(emailOutgoingAttachmentSchema),
})
export type EmailDraft = z.infer<typeof emailDraftSchema>

export const emailReplyModeSchema = z.enum(['reply-all', 'reply'])
export type EmailReplyMode = z.infer<typeof emailReplyModeSchema>

export const emailReplyTargetSchema = z
  .object({
    messageId: z.string().min(1),
    to: z.string().min(1),
    cc: z.string(),
  })
  .strict()
export type EmailReplyTarget = z.infer<typeof emailReplyTargetSchema>

export const replyEmailSchema = z
  .object({
    accountId: z.string().min(1).max(120),
    body: z.string().trim().max(100_000),
    to: z.string().trim().max(500).optional(),
    cc: z.string().trim().max(2_000).optional(),
    replyAll: z.boolean().optional(),
    reviewedTarget: emailReplyTargetSchema.optional(),
    subject: z.string().trim().max(500).optional(),
    attachments: z.array(emailOutgoingAttachmentSchema).max(10).optional(),
  })
  .strict()
  .refine(
    (value) => value.body.length > 0 || (value.attachments?.length ?? 0) > 0,
    'Write a message or attach a file.',
  )

export const sendEmailSchema = z
  .object({
    accountId: z.string().min(1).max(120),
    to: z.string().trim().min(1).max(500),
    cc: z.string().trim().max(500).optional(),
    bcc: z.string().trim().max(500).optional(),
    subject: z.string().trim().min(1).max(500),
    body: z.string().trim().max(100_000),
    attachments: z.array(emailOutgoingAttachmentSchema).max(10).optional(),
  })
  .strict()
  .refine(
    (value) => value.body.length > 0 || (value.attachments?.length ?? 0) > 0,
    'Write a message or attach a file.',
  )

export const emailThreadActionSchema = z
  .object({
    accountId: z.string().min(1).max(120),
  })
  .strict()

export const emailContactSchema = z
  .object({
    email: z.string(),
    name: z.string(),
  })
  .strict()
export type EmailContact = z.infer<typeof emailContactSchema>

/**
 * `ok` searched the account's Google contacts. `reconnect` means the stored
 * sign-in predates the contacts permission, `enable-api` that the People API
 * is off in the OAuth client's Google Cloud project, and `unavailable` that the
 * connection cannot search contacts.
 */
export const emailContactSearchStatusSchema = z.enum([
  'ok',
  'reconnect',
  'enable-api',
  'unavailable',
])
export type EmailContactSearchStatus = z.infer<typeof emailContactSearchStatusSchema>

export const emailContactSearchSchema = z
  .object({
    contacts: z.array(emailContactSchema),
    status: emailContactSearchStatusSchema,
  })
  .strict()
export type EmailContactSearch = z.infer<typeof emailContactSearchSchema>

export const emailContactPhotosSchema = z
  .object({
    emails: z.array(z.string()),
    status: emailContactSearchStatusSchema,
  })
  .strict()
export type EmailContactPhotos = z.infer<typeof emailContactPhotosSchema>

/** A natural-language request for the email agent to find threads in one account. */
export const emailAgentSearchInputSchema = z
  .object({
    accountId: z.string().min(1).max(120),
    request: z.string().trim().min(1).max(500),
  })
  .strict()
export type EmailAgentSearchInput = z.infer<typeof emailAgentSearchInputSchema>

/** A thread the email agent picked, with its one-line reason. */
export const emailAgentMatchSchema = emailThreadSummarySchema
  .extend({ reason: z.string() })
  .strict()
export type EmailAgentMatch = z.infer<typeof emailAgentMatchSchema>

/** What the email agent found: its answer, the Gmail queries it ran, and the threads it picked. */
export const emailAgentSearchResultSchema = z
  .object({
    summary: z.string(),
    queries: z.array(z.string()),
    threads: z.array(emailAgentMatchSchema),
  })
  .strict()
export type EmailAgentSearchResult = z.infer<typeof emailAgentSearchResultSchema>

/** Stored email settings: the model and effort the email agent searches with. Unset means the main default model. */
export const undoSendSecondsSchema = z.union([
  z.literal(0),
  z.literal(5),
  z.literal(10),
  z.literal(20),
  z.literal(30),
])
export const emailSettingsSchema = z
  .object({
    undoSendSeconds: undoSendSecondsSchema.optional(),
    schemaVersion: z.literal(1),
    agentSearchModelId: z.string().min(1).max(64).optional(),
    agentSearchEffort: z.string().trim().min(1).max(40).optional(),
  })
  .strict()
export type EmailSettings = z.infer<typeof emailSettingsSchema>

/** A change to the email settings; `null` goes back to the default. */
export const updateEmailSettingsSchema = z
  .object({
    undoSendSeconds: undoSendSecondsSchema.optional(),
    agentSearchModelId: z.string().min(1).max(64).nullable().optional(),
    agentSearchEffort: z.string().trim().min(1).max(40).nullable().optional(),
  })
  .strict()
export type UpdateEmailSettings = z.infer<typeof updateEmailSettingsSchema>

/** The email settings as the settings page shows them, with the models it may choose. */
export const emailSettingsViewSchema = z
  .object({
    undoSendSeconds: undoSendSecondsSchema.optional(),
    agentSearch: z
      .object({
        modelId: z.string(),
        effort: z.string(),
        efforts: z.array(z.string()),
        usesDefault: z.boolean(),
      })
      .strict(),
    models: z.array(
      z.object({ id: z.string(), label: z.string(), providerName: z.string() }).strict(),
    ),
  })
  .strict()
export type EmailSettingsView = z.infer<typeof emailSettingsViewSchema>

/** Id prefix of the agent conversation attached to an email thread (`email-<hash>`). */
export const EMAIL_CONVERSATION_ID_PREFIX = 'email-'

/** True for the agent conversation the email client attaches to a thread. */
export const isEmailConversationId = (id: string): boolean =>
  /^email-[0-9a-f]{16}$/.test(id)

export const outboxDraftSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('message'), input: sendEmailSchema }),
  z.object({
    kind: z.literal('reply'),
    threadId: z.string().regex(/^[A-Za-z0-9_-]{1,200}$/),
    input: replyEmailSchema,
  }),
])
export type OutboxDraft = z.infer<typeof outboxDraftSchema>
export const outboxItemSchema = z.object({
  id: z.string().uuid(),
  due: z.number(),
  seconds: z.number(),
  status: z.enum([
    'pending',
    'sending',
    'sent',
    'draft',
    'failed',
    'uncertain',
    'overdue',
  ]),
  label: z.string(),
})
export type OutboxItem = z.infer<typeof outboxItemSchema>
export const outboxListSchema = z.object({ items: z.array(outboxItemSchema) })
export const emailSubmissionSchema = z.union([
  z.object({ sent: z.literal(true) }),
  z.object({ queued: outboxItemSchema }),
])
export const outboxActionSchema = z
  .object({ id: z.string().uuid(), action: z.enum(['undo', 'send', 'open', 'discard']) })
  .strict()
