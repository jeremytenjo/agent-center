import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { z } from 'zod'

const run = promisify(execFile)

export const GMAIL_KEYCHAIN_SERVICE = 'Agent Center Personal Gmail'
export const GMAIL_KEYCHAIN_ACCOUNT = 'default'

export const gmailTokensSchema = z
  .object({
    accessToken: z.string().min(1),
    refreshToken: z.string().min(1),
    expiresAt: z.number(),
    clientId: z.string().min(1),
    clientSecret: z.string().min(1).optional(),
  })
  .strict()

export type GmailTokens = z.infer<typeof gmailTokensSchema>

function assertMac(): void {
  if (process.platform !== 'darwin')
    throw new Error('Gmail Keychain storage is currently supported on macOS.')
}

/** Reads stored Gmail OAuth tokens from macOS Keychain, or null when absent. */
export async function readGmailTokens(
  props: { account?: string } = {},
): Promise<{ tokens: GmailTokens | null }> {
  assertMac()
  const account = props.account || GMAIL_KEYCHAIN_ACCOUNT
  try {
    const { stdout } = await run('security', [
      'find-generic-password',
      '-s',
      GMAIL_KEYCHAIN_SERVICE,
      '-a',
      account,
      '-w',
    ])
    const parsed = gmailTokensSchema.safeParse(JSON.parse(stdout.trim()))
    return { tokens: parsed.success ? parsed.data : null }
  } catch {
    return { tokens: null }
  }
}

/** Saves Gmail OAuth tokens into macOS Keychain (never on disk in plain text). */
export async function writeGmailTokens(props: {
  tokens: GmailTokens
  account?: string
}): Promise<void> {
  assertMac()
  const account = props.account || GMAIL_KEYCHAIN_ACCOUNT
  const valid = gmailTokensSchema.parse(props.tokens)
  await run('security', [
    'add-generic-password',
    '-U',
    '-s',
    GMAIL_KEYCHAIN_SERVICE,
    '-a',
    account,
    '-w',
    JSON.stringify(valid),
  ])
}

/** Deletes stored Gmail OAuth tokens from macOS Keychain. */
export async function deleteGmailTokens(
  props: { account?: string } = {},
): Promise<void> {
  assertMac()
  const account = props.account || GMAIL_KEYCHAIN_ACCOUNT
  await run('security', [
    'delete-generic-password',
    '-s',
    GMAIL_KEYCHAIN_SERVICE,
    '-a',
    account,
  ]).catch(() => undefined)
}
