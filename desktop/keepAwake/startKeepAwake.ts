import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

import { app, powerSaveBlocker } from 'electron'
import { z } from 'zod'

import type { KeepAwakeValidation } from '../../src/schemas/keepAwake.schema'
import { ipcRouteFor } from '../ipcRoutes/ipcRoute'
import { createKeepAwake, findSleepAssertion } from './keepAwake'

const route = ipcRouteFor<unknown>()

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
 * Starts keep-awake with the app, and releases its power assertion when Agent
 * Center quits. Returns the settings and Validate routes the Permissions tab
 * uses.
 */
export function startKeepAwake(props: {
  settingsRoot: () => string
  reportError: (error: unknown) => void
}) {
  const keepAwake = createKeepAwake({
    ...props,
    powerSaveBlocker,
    verify: verifyWithPmset,
  })
  app.on('will-quit', () => keepAwake.stop())
  keepAwake.start()
  return {
    routes: [
      route({
        channel: 'keepAwake:status',
        mode: 'invoke',
        sender: 'window',
        handle: () => keepAwake.status(),
      }),
      route({
        channel: 'keepAwake:save-settings',
        mode: 'invoke',
        sender: 'window',
        args: [z.unknown()],
        handle: ({ args: [input] }) => keepAwake.save(input),
      }),
      route({
        channel: 'keepAwake:validate',
        mode: 'invoke',
        sender: 'window',
        handle: () => keepAwake.validate(),
      }),
    ],
  }
}
