import { BrowserWindow, dialog, shell } from 'electron'
import { z } from 'zod'

import {
  deleteGmailTokens,
  writeGmailTokens,
} from '../../src/modules/personalConnections/core/gmailKeychain/gmailKeychain'
import {
  detectLocalGmailClis,
  gmailCliKindSchema,
  readPersonalConnections,
  writePersonalConnections,
  type EmailStoredAccount,
} from '../../src/modules/personalConnections/core/gmailStore/gmailStore'
import { getGmailProfile } from '../../src/modules/personalConnections/core/gmailClient/gmailClient'
import {
  getValidGmailAccessToken,
  GMAIL_MODIFY_SCOPE,
  GOOGLE_CONTACTS_SCOPE,
  runGmailOAuth,
} from '../../src/modules/personalConnections/core/gmailOAuth/gmailOAuth'
import { ipcRouteFor, type IpcEvent } from '../ipcRoutes/ipcRoute'

const connectInputSchema = z.strictObject({
  clientId: z.string().trim().min(6).max(200),
  clientSecret: z.string().trim().min(1).max(200).optional(),
})

const connectCliInputSchema = z.strictObject({
  cli: gmailCliKindSchema,
  binaryPath: z.string().trim().min(1).max(500).optional(),
  account: z.string().trim().min(1).max(200).optional(),
})

const NOT_OPEN = 'Open Agent Center to manage personal connections.'
const route = ipcRouteFor<{ window: BrowserWindow }>()

/** Only the page itself manages connections, never a frame inside it. */
function mainFrameOnly(event: IpcEvent): void {
  if (event.senderFrame !== event.sender.mainFrame) throw new Error(NOT_OPEN)
}

/**
 * Desktop IPC for Personal Assistant connections (Gmail OAuth + Keychain).
 * Runs only from an Agent Center window; never exposed to the phone gateway or
 * to agents.
 */
export function personalConnectionsRoutes(props: { settingsRoot: () => string }) {
  return [
    route({
      channel: 'personalConnections:gmail-status',
      mode: 'invoke',
      sender: 'window',
      denied: NOT_OPEN,
      handle: async ({ event }) => {
        mainFrameOnly(event)
        const { connections } = await readPersonalConnections({
          root: props.settingsRoot(),
        })
        const { clis } = detectLocalGmailClis()
        return {
          connected: Boolean(connections.gmail),
          detectedClis: clis,
          ...connections.gmail,
        }
      },
    }),
    route({
      channel: 'personalConnections:gmail-connect-cli',
      mode: 'invoke',
      sender: 'window',
      denied: NOT_OPEN,
      args: [z.unknown()],
      handle: async ({ event, args: [input] }) => {
        mainFrameOnly(event)
        const parsed = connectCliInputSchema.parse(input)
        const root = props.settingsRoot()
        const { connections } = await readPersonalConnections({ root })
        const gmail = {
          mode: 'cli' as const,
          cli: parsed.cli,
          ...(parsed.binaryPath ? { binaryPath: parsed.binaryPath } : {}),
          ...(parsed.account ? { account: parsed.account } : {}),
          connectedAt: new Date().toISOString(),
        }
        await writePersonalConnections({ root, connections: { ...connections, gmail } })
        return { connected: true, ...gmail }
      },
    }),
    ...gmailOAuthRoutes(props),
    route({
      channel: 'personalConnections:gmail-test',
      mode: 'invoke',
      sender: 'window',
      denied: NOT_OPEN,
      handle: async ({ event }) => {
        mainFrameOnly(event)
        const { connections } = await readPersonalConnections({
          root: props.settingsRoot(),
        })
        if (connections.gmail?.mode === 'cli') {
          const { clis } = detectLocalGmailClis()
          const detected = clis.find(
            (item) =>
              connections.gmail?.mode === 'cli' && item.cli === connections.gmail.cli,
          )
          if (!detected && !connections.gmail.binaryPath)
            throw new Error(
              `Could not find local "${connections.gmail.cli}" CLI on this Mac.`,
            )
          return {
            ok: true,
            email: connections.gmail.account ?? detected?.label ?? connections.gmail.cli,
          }
        }
        const { accessToken } = await getValidGmailAccessToken()
        const { email } = await getGmailProfile({ accessToken })
        return { ok: true, email }
      },
    }),
    route({
      channel: 'personalConnections:gmail-disconnect',
      mode: 'invoke',
      sender: 'window',
      denied: NOT_OPEN,
      handle: async ({ event }) => {
        mainFrameOnly(event)
        await deleteGmailTokens()
        const root = props.settingsRoot()
        const { connections } = await readPersonalConnections({ root })
        const { gmail: _removed, ...rest } = connections
        await writePersonalConnections({ root, connections: rest })
        return { connected: false }
      },
    }),
  ]
}

function gmailOAuthRoutes(props: { settingsRoot: () => string }) {
  let activeOAuth: AbortController | null = null
  return [
    route({
      channel: 'personalConnections:gmail-connect',
      mode: 'invoke',
      sender: 'window',
      denied: NOT_OPEN,
      args: [z.unknown()],
      handle: async ({ target: { window }, event, args: [input] }) => {
        mainFrameOnly(event)
        if (process.platform !== 'darwin')
          throw new Error(
            'Gmail connection via Keychain is currently supported on macOS.',
          )
        const parsed = connectInputSchema.parse(input)
        const answer = await dialog.showMessageBox(window, {
          type: 'question',
          message: 'Connect Gmail to Agent Center?',
          detail:
            'Your browser will open to sign in with Google. Tokens are stored in macOS Keychain so you can read, archive, delete, and reply to emails in Agent Center, and search your contacts when writing one.',
          buttons: ['Cancel', 'Open browser'],
          defaultId: 0,
          cancelId: 0,
        })
        if (answer.response !== 1) return { cancelled: true }
        activeOAuth?.abort()
        const controller = new AbortController()
        activeOAuth = controller
        let tokens: Awaited<ReturnType<typeof runGmailOAuth>>['tokens']
        let email: string
        try {
          const result = await runGmailOAuth({
            clientId: parsed.clientId,
            ...(parsed.clientSecret ? { clientSecret: parsed.clientSecret } : {}),
            scope: `${GMAIL_MODIFY_SCOPE} ${GOOGLE_CONTACTS_SCOPE}`,
            openBrowser: (url) => shell.openExternal(url),
            signal: controller.signal,
          })
          tokens = result.tokens
          email = result.email
        } catch (error) {
          if (controller.signal.aborted) return { cancelled: true }
          throw error
        } finally {
          if (activeOAuth === controller) activeOAuth = null
        }
        const accountId =
          email
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .slice(0, 64) || 'default'
        await writeGmailTokens({ tokens, account: accountId })
        await writeGmailTokens({ tokens })
        const root = props.settingsRoot()
        const { connections } = await readPersonalConnections({ root })
        const connectedAt = new Date().toISOString()
        const gmail = {
          email,
          clientId: parsed.clientId,
          connectedAt,
        }
        const stored: EmailStoredAccount = {
          id: accountId,
          label: email,
          email,
          mode: 'oauth',
          clientId: parsed.clientId,
          connectedAt,
        }
        const nextAccounts = [
          ...(connections.emailAccounts ?? []).filter((item) => item.id !== accountId),
          stored,
        ]
        await writePersonalConnections({
          root,
          connections: { ...connections, gmail, emailAccounts: nextAccounts },
        })
        return { connected: true, ...gmail, account: stored }
      },
    }),
    route({
      channel: 'personalConnections:gmail-cancel',
      mode: 'invoke',
      sender: 'window',
      denied: NOT_OPEN,
      handle: async ({ event }) => {
        mainFrameOnly(event)
        activeOAuth?.abort()
        activeOAuth = null
        return { cancelled: true }
      },
    }),
  ]
}
