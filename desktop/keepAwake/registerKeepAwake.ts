import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

import { app, ipcMain, powerSaveBlocker } from 'electron'

import type { KeepAwakeValidation } from '../../src/schemas/keepAwake.schema'
import { createKeepAwake, findSleepAssertion } from './keepAwake'

/** Runs `pmset -g assertions` and looks for this process's sleep assertion. */
async function verifyWithPmset(): Promise<{ validation: KeepAwakeValidation }> {
  if (process.platform !== 'darwin')
    return { validation: { ok: false, message: 'Keep Mac awake needs macOS.' } }
  try {
    const { stdout } = await promisify(execFile)('/usr/bin/pmset', ['-g', 'assertions'], {
      timeout: 10_000,
    })
    return findSleepAssertion({ output: stdout, pid: process.pid })
  } catch (error) {
    const stderr = (error as { stderr?: string }).stderr?.trim()
    return {
      validation: {
        ok: false,
        message: `pmset -g assertions failed: ${stderr || (error instanceof Error ? error.message : String(error))}`,
      },
    }
  }
}

/**
 * Starts keep-awake with the app: the settings and Validate IPC the
 * Permissions tab uses, and the power assertion released when Agent Center quits.
 */
export function registerKeepAwake(props: {
  settingsRoot: () => string
  /** Whether an IPC sender is an Agent Center window; other senders are refused. */
  isAppWindow: (sender: Electron.WebContents) => boolean
  reportError: (error: unknown) => void
}): void {
  const keepAwake = createKeepAwake({
    ...props,
    powerSaveBlocker,
    verify: verifyWithPmset,
  })
  const fromAppWindow = (sender: Electron.WebContents): void => {
    if (!props.isAppWindow(sender)) throw new Error('Invalid sender')
  }
  ipcMain.handle('keepAwake:status', (event) => {
    fromAppWindow(event.sender)
    return keepAwake.status()
  })
  ipcMain.handle('keepAwake:save-settings', (event, input: unknown) => {
    fromAppWindow(event.sender)
    return keepAwake.save(input)
  })
  ipcMain.handle('keepAwake:validate', (event) => {
    fromAppWindow(event.sender)
    return keepAwake.validate()
  })
  app.on('will-quit', () => keepAwake.stop())
  keepAwake.start()
}
