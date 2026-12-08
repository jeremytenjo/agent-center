import { userInfo } from 'node:os'

import { dialog, ipcMain, type BrowserWindow } from 'electron'
import { z } from 'zod'

/**
 * The trusted path for a person's decisions about an initiative. The renderer
 * asks; this process checks the request came from the focused project page,
 * shows a native confirmation for actions that grant or restore authority,
 * and calls the local API with the host token, which agents never hold. There
 * is no fallback: outside the desktop app these actions are unavailable.
 */

type HostTarget = {
  window: BrowserWindow
  serverUrl?: string
  publishingHostToken?: string
  closing?: boolean
}

export const handoffControlInputSchema = z.strictObject({
  action: z.enum(['authorize', 'pause', 'resume', 'revoke', 'cancel']),
  initiativeId: z.string().uuid(),
  /** The scope version the person saw; authorizing any other version fails. */
  expectedScopeVersion: z.number().int().min(1).optional(),
  reason: z.string().trim().max(2_000).optional(),
})

export type HandoffControlInput = z.infer<typeof handoffControlInputSchema>

type Initiative = {
  title: string
  objective: string
  status: string
  currentScopeVersion: number
}

const confirmations: Partial<
  Record<HandoffControlInput['action'], { verb: string; detail: string }>
> = {
  authorize: {
    verb: 'Authorize',
    detail:
      'The Manager may create, dispatch, and review handoffs inside this exact scope version. It cannot merge, deploy, or approve features.',
  },
  resume: {
    verb: 'Resume',
    detail: 'The Manager may continue dispatching handoffs inside the authorized scope.',
  },
  revoke: {
    verb: 'Revoke',
    detail: 'Work stops and the Manager needs a new authorization to continue.',
  },
  cancel: {
    verb: 'Cancel',
    detail:
      'The initiative closes and its open handoffs are cancelled. This cannot be undone.',
  },
}

function personName(): string {
  try {
    return userInfo().username || 'Desktop user'
  } catch {
    return 'Desktop user'
  }
}

export function registerHandoffControl(props: {
  appFrame: (event: Electron.IpcMainInvokeEvent) => HostTarget | undefined
}): void {
  ipcMain.handle('handoffs:control', async (event, raw: unknown) => {
    const target = props.appFrame(event)
    if (
      !target?.publishingHostToken ||
      !target.serverUrl ||
      event.senderFrame !== event.sender.mainFrame ||
      !target.window.isFocused()
    )
      throw new Error('Open and focus Agent Center to change an initiative.')
    const input = handoffControlInputSchema.parse(raw)
    const url = target.serverUrl
    const key = target.publishingHostToken
    const stillSame = () =>
      target.serverUrl === url && target.publishingHostToken === key && !target.closing
    const call = async (args: { method: string; path: string; body?: unknown }) => {
      const response = await fetch(url + args.path, {
        method: args.method,
        headers: {
          'content-type': 'application/json',
          'x-agent-center-host': key,
        },
        ...(args.body === undefined ? {} : { body: JSON.stringify(args.body) }),
        signal: AbortSignal.timeout(15_000),
      })
      const result = await response.json()
      if (!response.ok)
        throw new Error(result.error?.message ?? 'The initiative action failed.')
      return result
    }

    const base = `/api/initiatives/${input.initiativeId}`
    const confirmation = confirmations[input.action]
    if (confirmation) {
      const { initiative } = (await call({ method: 'GET', path: base })) as {
        initiative: Initiative
      }
      if (
        input.action === 'authorize' &&
        input.expectedScopeVersion !== initiative.currentScopeVersion
      )
        throw new Error('The scope changed. Review the new scope before authorizing.')
      if (!stillSame())
        throw new Error('The project changed before the action was confirmed.')
      const answer = await dialog.showMessageBox(target.window, {
        type: 'question',
        message: `${confirmation.verb} “${initiative.title}”?`,
        detail: `${initiative.objective}\n\n${confirmation.detail}`,
        buttons: ['Cancel', confirmation.verb],
        defaultId: 0,
        cancelId: 0,
      })
      if (answer.response !== 1) return { cancelled: true }
      if (!stillSame())
        throw new Error('The project changed before the action was confirmed.')
    }

    const name = personName()
    return input.action === 'authorize'
      ? call({
          method: 'POST',
          path: `${base}/authorize`,
          body: {
            confirmHuman: true,
            authorizedBy: name,
            expectedScopeVersion: input.expectedScopeVersion,
          },
        })
      : call({
          method: 'POST',
          path: `${base}/${input.action}`,
          body: {
            confirmHuman: true,
            actedBy: name,
            ...(input.reason ? { reason: input.reason } : {}),
          },
        })
  })
}
