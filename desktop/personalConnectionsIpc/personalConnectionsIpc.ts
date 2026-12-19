import { BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { z } from 'zod'

import {
  deleteGmailTokens,
  detectLocalGmailClis,
  getGmailProfile,
  getValidGmailAccessToken,
  GMAIL_MODIFY_SCOPE,
  gmailCliKindSchema,
  readPersonalConnections,
  runGmailOAuth,
  writeGmailTokens,
  writePersonalConnections,
  type EmailStoredAccount,
} from '../../src/modules/personalConnections/core'

const connectInputSchema = z.strictObject({
  clientId: z.string().trim().min(6).max(200),
  clientSecret: z.string().trim().min(1).max(200).optional(),
})

const connectCliInputSchema = z.strictObject({
  cli: gmailCliKindSchema,
  binaryPath: z.string().trim().min(1).max(500).optional(),
  account: z.string().trim().min(1).max(200).optional(),
})

/**
 * Desktop IPC for Personal Assistant connections (Gmail OAuth + Keychain).
 * Runs only from a focused Agent Center window; never exposed to the phone
 * gateway or to agents.
 */
export function registerPersonalConnectionsIpc(props: {
  settingsRoot: () => string
  windowOf: (sender: Electron.WebContents) => BrowserWindow | undefined
}): void {
  let activeOAuth: AbortController | null = null

  const requireWindow = (event: Electron.IpcMainInvokeEvent): BrowserWindow => {
    const window = props.windowOf(event.sender)
    if (!window || event.senderFrame !== event.sender.mainFrame)
      throw new Error('Open Agent Center to manage personal connections.')
    return window
  }

  ipcMain.handle('personalConnections:gmail-status', async (event) => {
    requireWindow(event)
    const { connections } = await readPersonalConnections({ root: props.settingsRoot() })
    const { clis } = detectLocalGmailClis()
    return {
      connected: Boolean(connections.gmail),
      detectedClis: clis,
      ...(connections.gmail ?? {}),
    }
  })

  ipcMain.handle(
    'personalConnections:gmail-connect-cli',
    async (event, input: unknown) => {
      requireWindow(event)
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
  )

  ipcMain.handle('personalConnections:gmail-connect', async (event, input: unknown) => {
    const window = requireWindow(event)
    if (process.platform !== 'darwin')
      throw new Error('Gmail connection via Keychain is currently supported on macOS.')
    const parsed = connectInputSchema.parse(input)
    const answer = await dialog.showMessageBox(window, {
      type: 'question',
      message: 'Connect Gmail to Agent Center?',
      detail:
        'Your browser will open to sign in with Google. Tokens are stored in macOS Keychain so you can read, archive, delete, and reply to emails in Agent Center.',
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
        scope: GMAIL_MODIFY_SCOPE,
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
  })

  ipcMain.handle('personalConnections:gmail-cancel', async (event) => {
    requireWindow(event)
    activeOAuth?.abort()
    activeOAuth = null
    return { cancelled: true }
  })

  ipcMain.handle('personalConnections:gmail-test', async (event) => {
    requireWindow(event)
    const { connections } = await readPersonalConnections({ root: props.settingsRoot() })
    if (connections.gmail?.mode === 'cli') {
      const { clis } = detectLocalGmailClis()
      const detected = clis.find(
        (item) => connections.gmail?.mode === 'cli' && item.cli === connections.gmail.cli,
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
  })

  ipcMain.handle('personalConnections:gmail-disconnect', async (event) => {
    requireWindow(event)
    await deleteGmailTokens()
    const root = props.settingsRoot()
    const { connections } = await readPersonalConnections({ root })
    const { gmail: _removed, ...rest } = connections
    await writePersonalConnections({ root, connections: rest })
    return { connected: false }
  })
}
