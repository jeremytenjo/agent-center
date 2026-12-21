import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  keepAwakeSettingsSchema,
  type KeepAwakeSettings,
  type KeepAwakeStatus,
  type KeepAwakeValidation,
} from '../../src/schemas/keepAwake.schema'

/**
 * The setting sits with Agent Center's other app-wide settings in the global
 * settings root (beside `computer-use.json`), so Agent Center and Agent Center
 * Preview share it.
 */
const settingsFile = (props: { root: string }): string =>
  join(props.root, '.agent-center', 'keep-awake.json')

/** Off unless the person turned it on. */
export function readKeepAwakeSettings(props: { root: string }): {
  settings: KeepAwakeSettings
} {
  try {
    const parsed = keepAwakeSettingsSchema.safeParse(
      JSON.parse(readFileSync(settingsFile(props), 'utf8')),
    )
    if (parsed.success) return { settings: parsed.data }
  } catch {
    /* A missing or unreadable file means off. */
  }
  return { settings: { enabled: false } }
}

export function writeKeepAwakeSettings(props: { root: string; settings: unknown }): {
  settings: KeepAwakeSettings
} {
  const settings = keepAwakeSettingsSchema.parse(props.settings)
  mkdirSync(join(props.root, '.agent-center'), { recursive: true, mode: 0o700 })
  const file = settingsFile(props)
  const temporary = `${file}.${process.pid}.tmp`
  writeFileSync(temporary, `${JSON.stringify(settings, null, 2)}\n`, { mode: 0o600 })
  chmodSync(temporary, 0o600)
  renameSync(temporary, file)
  return { settings }
}

/**
 * Reads `pmset -g assertions` output for the assertion Electron's
 * `prevent-display-sleep` creates (`NoDisplaySleepAssertion`, or
 * `PreventUserIdleDisplaySleep` on some macOS versions) owned by `pid`.
 */
export function findSleepAssertion(props: { output: string; pid: number }): {
  validation: KeepAwakeValidation
} {
  const line = props.output
    .split('\n')
    .find(
      (row) =>
        row.trim().startsWith(`pid ${props.pid}(`) &&
        /NoDisplaySleepAssertion|PreventUserIdleDisplaySleep/.test(row),
    )
  return {
    validation: line
      ? { ok: true, message: `macOS lists the assertion: ${line.trim()}` }
      : {
          ok: false,
          message: `pmset -g assertions does not list a sleep assertion for Agent Center (pid ${props.pid}).`,
        },
  }
}

/** The part of Electron's `powerSaveBlocker` this needs. */
export type PowerSaveBlocker = {
  start: (type: 'prevent-display-sleep') => number
  stop: (id: number) => void
}

/**
 * While the setting is on, holds a `prevent-display-sleep` blocker so neither
 * the Mac nor its display falls asleep while Agent Center runs (a display
 * assertion also holds off idle system sleep). The blocker is released when the setting is turned off or Agent Center
 * quits. The setting is re-read on an interval because Agent Center and Agent
 * Center Preview share it, and either one can change it.
 */
export function createKeepAwake(props: {
  settingsRoot: () => string
  powerSaveBlocker: PowerSaveBlocker
  /** Checks that macOS lists the assertion this process holds, e.g. with pmset. */
  verify: () => Promise<{ validation: KeepAwakeValidation }>
  intervalMs?: number
  reportError?: (error: unknown) => void
}) {
  let blocker: number | null = null
  let timer: ReturnType<typeof setInterval> | null = null
  /** While a check holds a temporary assertion, the interval leaves it alone. */
  let checking = false

  const sync = (): void => {
    if (checking) return
    try {
      const want = readKeepAwakeSettings({ root: props.settingsRoot() }).settings.enabled
      if (want && blocker === null)
        blocker = props.powerSaveBlocker.start('prevent-display-sleep')
      else if (!want && blocker !== null) {
        props.powerSaveBlocker.stop(blocker)
        blocker = null
      }
    } catch (error) {
      props.reportError?.(error)
    }
  }

  const check = async (): Promise<{ validation: KeepAwakeValidation }> => {
    try {
      return await props.verify()
    } catch (error) {
      return {
        validation: {
          ok: false,
          message: error instanceof Error ? error.message : String(error),
        },
      }
    }
  }

  const status = (): KeepAwakeStatus => ({
    settings: readKeepAwakeSettings({ root: props.settingsRoot() }).settings,
    active: blocker !== null,
  })

  /**
   * Holds the assertion (briefly, when the setting is off) and checks that
   * macOS lists it.
   */
  const validate = async (): Promise<KeepAwakeStatus> => {
    checking = true
    const temporary = blocker === null
    if (temporary) blocker = props.powerSaveBlocker.start('prevent-display-sleep')
    let validation: KeepAwakeValidation
    try {
      validation = (await check()).validation
    } finally {
      if (temporary && blocker !== null) {
        props.powerSaveBlocker.stop(blocker)
        blocker = null
      }
      checking = false
      sync()
    }
    return { ...status(), validation }
  }

  return {
    start(): void {
      if (timer) return
      sync()
      timer = setInterval(sync, props.intervalMs ?? 15_000)
      timer.unref?.()
    },
    stop(): void {
      if (timer) clearInterval(timer)
      timer = null
      if (blocker !== null) props.powerSaveBlocker.stop(blocker)
      blocker = null
    },
    status,
    validate,
    /** Turning it on saves only after the check passes; a failure leaves it off. */
    async save(input: unknown): Promise<KeepAwakeStatus> {
      const settings = keepAwakeSettingsSchema.parse(input)
      const validated = settings.enabled ? await validate() : null
      if (validated && !validated.validation?.ok) return validated
      writeKeepAwakeSettings({ root: props.settingsRoot(), settings })
      sync()
      return { ...status(), validation: validated?.validation }
    },
  }
}
